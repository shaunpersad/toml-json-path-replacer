/**
 * One test per bug found in the review. Each test checks the data the output
 * parses to, and the exact text where the layout matters.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { getStaticTOMLValue, parseTOML } from 'toml-eslint-parser';
import { tomlJSONPathReplacer } from '../src/index.js';

function parse(toml: string): unknown {
  return getStaticTOMLValue(parseTOML(toml));
}

/** Runs a replacement where either a result or a thrown error is acceptable. */
function replaceIgnoringErrors(...args: Parameters<typeof tomlJSONPathReplacer>): void {
  try {
    tomlJSONPathReplacer(...args);
  } catch {
    // the caller only checks side effects
  }
}

describe('regressions', () => {
  describe('key quoting', () => {
    it.each([
      ['a key with a space', 'my key'],
      ['a key with a quote', 'say "hi"'],
      ['an empty key', ''],
      ['a key with a dot', 'a.b'],
      ['a non-ASCII key', 'é'],
    ])('quotes %s', (_, key) => {
      const updated = tomlJSONPathReplacer('a = 1', [key], 2);
      expect(parse(updated)).toEqual({ a: 1, [key]: 2 });
    });

    it('quotes keys in table headers', () => {
      const updated = tomlJSONPathReplacer('', ['my table', 'x'], { y: 1 });
      expect(parse(updated)).toEqual({ 'my table': { x: { y: 1 } } });
    });
  });

  describe('dotted keys', () => {
    it('replaces a value that dotted keys define', () => {
      const updated = tomlJSONPathReplacer('a.b = 1\nc = 2', ['a'], 5);
      expect(parse(updated)).toEqual({ a: 5, c: 2 });
    });

    it('adds a sibling next to a top-level dotted key', () => {
      const updated = tomlJSONPathReplacer('a.b = 1', ['a', 'c'], 2);
      expect(updated).toBe('a.b = 1\na.c = 2');
    });

    it('replaces a value that dotted keys define inside a table', () => {
      const updated = tomlJSONPathReplacer('[t]\na.b = 1\nc = 2', ['t', 'a'], 5);
      expect(parse(updated)).toEqual({ t: { a: 5, c: 2 } });
    });

    it('adds a nested key under a dotted key inside an inline table', () => {
      const updated = tomlJSONPathReplacer('x = { y.z = 1 }', ['x', 'y', 'w'], 2);
      expect(parse(updated)).toEqual({ x: { y: { z: 1, w: 2 } } });
    });
  });

  describe('sub-tables', () => {
    it('removes sub-tables when a table is replaced', () => {
      const updated = tomlJSONPathReplacer('[a]\nx = 1\n\n[a.b]\ny = 2', ['a'], { z: 3 });
      expect(parse(updated)).toEqual({ a: { z: 3 } });
    });

    it('does not define a key twice when the new value holds a sub-table key', () => {
      const updated = tomlJSONPathReplacer('[a]\nx = 1\n\n[a.b]\ny = 2', ['a'], { b: { q: 1 } });
      expect(parse(updated)).toEqual({ a: { b: { q: 1 } } });
    });

    it('removes sub-tables of a table array element when the element is replaced', () => {
      const toml = '[[a]]\nx = 1\n\n[a.sub]\ny = 2\n\n[[a]]\nx = 2';
      const updated = tomlJSONPathReplacer(toml, ['a', 0], { x: 9 });
      expect(parse(updated)).toEqual({ a: [{ x: 9 }, { x: 2 }] });
    });
  });

  describe('table arrays', () => {
    it('deletes every element of a table array', () => {
      const toml = '[[a]]\nx = 1\n\n[[a]]\nx = 2\n\n[[a]]\nx = 3\n\n[b]\ny = 1';
      const updated = tomlJSONPathReplacer(toml, ['a'], undefined);
      expect(parse(updated)).toEqual({ b: { y: 1 } });
    });

    it('rejects a key for an element that is more than one past the end', () => {
      const toml = '[[a]]\nx = 1\n\n[[a]]\nx = 2';
      expect(() => tomlJSONPathReplacer(toml, ['a', 5, 'y'], 3)).toThrow(/skip/i);
    });

    it('adds a new element after the sub-tables of the last element', () => {
      const toml = '[[a]]\nx = 1\n\n[a.sub]\ny = 2';
      const updated = tomlJSONPathReplacer(toml, ['a', 1], { x: 2 });
      expect(parse(updated)).toEqual({ a: [{ x: 1, sub: { y: 2 } }, { x: 2 }] });
    });

    it('keeps an element when its last key is deleted', () => {
      const toml = '[[a]]\nx = 1\n\n[[a]]\nx = 2';
      const updated = tomlJSONPathReplacer(toml, ['a', 0, 'x'], undefined);
      expect(parse(updated)).toEqual({ a: [{}, { x: 2 }] });
    });

    it('turns a table array into an inline array when an element stops being a table', () => {
      const toml = '[[a]]\nx = 1\n\n[[a]]\nx = 2';
      const updated = tomlJSONPathReplacer(toml, ['a', 1], 5);
      expect(parse(updated)).toEqual({ a: [{ x: 1 }, 5] });
    });

    it('turns a table array into an inline array when a non-table is appended', () => {
      const updated = tomlJSONPathReplacer('[[a]]\nx = 1\n', ['a', 1], 5);
      expect(updated).toBe('a = [ { x = 1 }, 5 ]\n');
    });
  });

  describe('array indexes', () => {
    it('creates an array for an index inside a new key in a table', () => {
      const updated = tomlJSONPathReplacer('[t]\nx = 1', ['t', 'arr', 0], 5);
      expect(updated).toBe('[t]\nx = 1\narr = [ 5 ]');
    });

    it('creates an array for an index inside a new top-level key', () => {
      const updated = tomlJSONPathReplacer('', ['arr', 0], 5);
      expect(updated).toBe('arr = [ 5 ]');
    });

    it('treats an empty string as a key, not as index 0', () => {
      const updated = tomlJSONPathReplacer('a = [1]', ['a', ''], 2);
      expect(parse(updated)).toEqual({ a: { '': 2 } });
    });

    it('keeps a digit key as a key when its parent table only held the replaced table', () => {
      const updated = tomlJSONPathReplacer('[""."0"]\na = 0', ['', '0'], 0);
      expect(parse(updated)).toEqual({ '': { 0: 0 } });
    });

    it('treats a number on an existing table as a key', () => {
      const updated = tomlJSONPathReplacer('[t]\nx = 1', ['t', 0], 5);
      expect(parse(updated)).toEqual({ t: { x: 1, 0: 5 } });
    });
  });

  describe('inline tables', () => {
    it('keeps the formatting of sibling values', () => {
      const updated = tomlJSONPathReplacer("x = { h = 0xFF, s = 'lit' }", ['x', 'b'], 1);
      expect(updated).toBe("x = { h = 0xFF, s = 'lit', b = 1 }");
    });

    it('keeps the formatting of sibling values when a key is removed', () => {
      const updated = tomlJSONPathReplacer("x = { h = 0xFF, s = 'lit' }", ['x', 'h'], undefined);
      expect(updated).toBe("x = { s = 'lit' }");
    });

    it('accepts TOML 1.0 mixed-type arrays', () => {
      const updated = tomlJSONPathReplacer('x = { arr = [1, "a"] }', ['x', 'b'], 1);
      expect(parse(updated)).toEqual({ x: { arr: [1, 'a'], b: 1 } });
    });
  });

  describe('values', () => {
    it('writes mixed-type arrays', () => {
      const updated = tomlJSONPathReplacer('', ['a'], [1, 'two', { three: 3 }]);
      expect(parse(updated)).toEqual({ a: [1, 'two', { three: 3 }] });
    });

    it('escapes every control character in a string', () => {
      const value = 'a\u0001b\u0002c\u007f';
      const updated = tomlJSONPathReplacer('', ['a'], value);
      expect(parse(updated)).toEqual({ a: value });
    });

    it('writes integers without digit separators', () => {
      expect(tomlJSONPathReplacer('', ['a'], 30000)).toBe('a = 30000');
    });

    it('skips undefined object properties', () => {
      const updated = tomlJSONPathReplacer('a = 1', ['a'], { b: undefined, c: 1 });
      expect(parse(updated)).toEqual({ a: { c: 1 } });
    });

    it('replaces an integer 0 at the very end of the file', () => {
      expect(tomlJSONPathReplacer('a = 0', ['a'], false)).toBe('a = false');
    });

    it('rejects null with a clear error', () => {
      expect(() => tomlJSONPathReplacer('a = 1', ['a'], null)).toThrow(/null/);
    });
  });

  describe('removals', () => {
    it('keeps comments when the only key is removed', () => {
      const updated = tomlJSONPathReplacer('# important\na = 1', ['a'], undefined);
      expect(updated).toBe('# important');
    });

    it('keeps an empty table when its last key is removed', () => {
      const updated = tomlJSONPathReplacer('[a]\nx = 1\n\n[b]\ny = 2', ['a', 'x'], undefined);
      expect(parse(updated)).toEqual({ a: {}, b: { y: 2 } });
    });

    it('keeps a trailing comment on its own line when a key is added at the end of the file', () => {
      const updated = tomlJSONPathReplacer('[t]\nx = 1 # note', ['t', 'y'], 2);
      expect(updated).toBe('[t]\nx = 1 # note\ny = 2');
    });
  });

  describe('inputs', () => {
    afterEach(() => {
      delete (Object.prototype as Record<string, unknown>).polluted;
    });

    it('does not mutate the path argument', () => {
      const path = ['t', 'k'];
      tomlJSONPathReplacer('', path, 1);
      expect(path).toEqual(['t', 'k']);
    });

    it.each([
      ['__proto__'],
      ['constructor'],
      ['prototype'],
    ])('does not pollute prototypes through %s', (key) => {
      replaceIgnoringErrors('a = { b = 1 }', ['a', key, 'polluted'], 'yes');
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('uses CRLF line endings when the document does', () => {
      const updated = tomlJSONPathReplacer('[t]\r\nx = 1\r\n', ['t', 'y'], 2);
      expect(updated).toBe('[t]\r\nx = 1\r\ny = 2\r\n');
    });
  });
});
