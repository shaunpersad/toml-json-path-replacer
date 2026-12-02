import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { getStaticTOMLValue, parseTOML } from 'toml-eslint-parser';
import { tomlJSONPathReplacer } from '../src/index.js';
import {
  isObject, normalize, referenceDelete, referenceSet, SkipError, type Key,
} from './reference.js';
import { renderDocument, seededRandom, type Random } from './render.js';

const KEYS = ['a', 'b', 'name', 'with space', 'dot.ted', '0', 'é', ''];

const keyArbitrary = fc.constantFrom(...KEYS);

const scalarArbitrary = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 6 }),
  fc.integer({ min: -1_000_000, max: 1_000_000 }),
  fc.boolean(),
  fc.double({
    noNaN: true, noDefaultInfinity: true, min: -1e6, max: 1e6,
  }).filter((n) => !Object.is(n, -0)),
  fc.date({ min: new Date(0), max: new Date('2100-01-01'), noInvalidDate: true }),
);

const { value: valueArbitrary } = fc.letrec<{ value: unknown }>((tie) => ({
  value: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    scalarArbitrary,
    fc.array(tie('value'), { maxLength: 3 }),
    fc.dictionary(keyArbitrary, tie('value'), { maxKeys: 3 }),
  ),
}));

const documentArbitrary = fc.dictionary(keyArbitrary, valueArbitrary, { maxKeys: 4 });

const operationsArbitrary = fc.array(
  fc.record({
    pathSeed: fc.integer(),
    value: fc.option(valueArbitrary, { nil: undefined, freq: 3 }),
  }),
  { minLength: 1, maxLength: 3 },
);

function pick<T>(items: T[], random: Random): T {
  return items[Math.floor(random() * items.length)]!;
}

/** Index segments come as numbers or digit strings, since the library accepts both. */
function indexKey(index: number, random: Random): Key {
  return random() < 0.5 ? index : String(index);
}

function pickArrayIndex(length: number, random: Random): number {
  const roll = random();
  if (length && roll < 0.8) {
    return Math.floor(random() * length);
  }
  return roll < 0.95 ? length : length + 1;
}

/**
 * Walks the data to build a path. Most paths hit existing values. Some add a
 * new key, append to an array, or skip an array index.
 */
function pickPath(data: unknown, random: Random): Key[] {
  const path: Key[] = [];
  let current = data;
  while (path.length < 6 && !(path.length && random() < 0.35)) {
    if (Array.isArray(current)) {
      const index = pickArrayIndex(current.length, random);
      path.push(indexKey(index, random));
      current = current[index];
    } else if (isObject(current)) {
      const keys = Object.keys(current);
      const key = keys.length && random() < 0.75 ? pick(keys, random) : pick(KEYS, random);
      path.push(key);
      current = current[key];
    } else {
      path.push(random() < 0.7 ? pick(KEYS, random) : 0);
      current = undefined;
    }
  }
  return path;
}

function parse(toml: string): unknown {
  return getStaticTOMLValue(parseTOML(toml));
}

function applyReference(data: unknown, path: Key[], value: unknown): { result: unknown } | { skip: true } {
  try {
    return { result: value === undefined ? referenceDelete(data, path) : referenceSet(data, path, value) };
  } catch (error) {
    if (error instanceof SkipError) {
      return { skip: true };
    }
    throw error;
  }
}

type Operation = { pathSeed: number, value: unknown };
type State = { toml: string, data: unknown };

/**
 * Applies one operation to both the library and the reference model and checks
 * they agree. The next operation starts from the parsed output, so a gap the
 * normalization hides cannot carry into later steps.
 */
function checkOperation({ toml, data }: State, { pathSeed, value }: Operation): State {
  const path = pickPath(data, seededRandom(pathSeed));
  const expected = applyReference(data, path, value);
  if ('skip' in expected) {
    expect(() => tomlJSONPathReplacer(toml, path, value)).toThrow(/skip/i);
    return { toml, data };
  }
  const updated = tomlJSONPathReplacer(toml, path, value);
  const actual = parse(updated);
  expect(normalize(actual)).toEqual(normalize(expected.result));
  return { toml: updated, data: actual };
}

describe('tomlJSONPathReplacer properties', () => {
  it('renders documents the parser reads back unchanged', () => {
    fc.assert(fc.property(documentArbitrary, fc.integer(), (data, styleSeed) => {
      const toml = renderDocument(data, seededRandom(styleSeed));
      expect(normalize(parse(toml))).toEqual(normalize(data));
    }), { numRuns: 300 });
  });

  it('produces valid TOML whose data matches the reference model', () => {
    fc.assert(fc.property(documentArbitrary, fc.integer(), operationsArbitrary, (data, styleSeed, operations) => {
      const toml = renderDocument(data, seededRandom(styleSeed));
      operations.reduce(checkOperation, { toml, data: parse(toml) });
    }), { numRuns: Number(process.env.PROPERTY_RUNS ?? 1000) });
  });

  it('leaves the document unchanged when deleting a path that does not exist', () => {
    fc.assert(fc.property(documentArbitrary, fc.integer(), fc.integer(), (data, styleSeed, pathSeed) => {
      const toml = renderDocument(data, seededRandom(styleSeed));
      const current = parse(toml);
      const path = pickPath(current, seededRandom(pathSeed));
      fc.pre(JSON.stringify(referenceDelete(current, path)) === JSON.stringify(current));
      expect(tomlJSONPathReplacer(toml, path, undefined)).toBe(toml);
    }), { numRuns: 300 });
  });
});
