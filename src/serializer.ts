/**
 * Turns JavaScript values into TOML text. It has no dependencies and uses no
 * Node APIs, so it runs in browsers, workerd, and Node.
 *
 * The layout matches the @iarna/toml output this module replaced, so existing
 * output stays stable: spaces inside brackets and braces, and arrays wrap
 * onto several lines once they pass 60 characters. Integers have no digit
 * separators.
 */
import { SourceValue } from './data.js';
import type { JSONPath, JSONPathKey } from './paths.js';
import { isPlainObject } from './utils.js';

const ARRAY_WRAP_LENGTH = 60;

const ESCAPES: Record<string, string> = {
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\f': '\\f',
  '\r': '\\r',
  '"': '\\"',
  '\\': '\\\\',
};

function escapeCharacter(character: string): string {
  return ESCAPES[character] ?? `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`;
}

// eslint-disable-next-line no-control-regex
const NEEDS_ESCAPE = /[\u0000-\u001f\u007f"\\]/g;
// eslint-disable-next-line no-control-regex
const NOT_ALLOWED_IN_LITERAL = /[\u0000-\u0008\u000a-\u001f\u007f']/;

function serializeString(value: string): string {
  // a literal string reads better than escaped quotes, and needs no escapes at all
  if (value.includes('"') && !NOT_ALLOWED_IN_LITERAL.test(value)) {
    return `'${value}'`;
  }
  return `"${value.replace(NEEDS_ESCAPE, escapeCharacter)}"`;
}

function serializeNumber(value: number): string {
  if (Number.isNaN(value)) {
    return 'nan';
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? 'inf' : '-inf';
  }
  if (Object.is(value, -0)) {
    return '-0.0';
  }
  const text = String(value);
  // integers past the safe range lose precision, so they are written as floats
  if (Number.isInteger(value) && !Number.isSafeInteger(value) && !/[.e]/.test(text)) {
    return `${text}.0`;
  }
  return text;
}

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

function serializeBigInt(value: bigint): string {
  if (value < INT64_MIN || value > INT64_MAX) {
    throw new RangeError(`TOML integers must fit in 64 bits: ${value}.`);
  }
  return String(value);
}

function serializeDate(value: Date): string {
  if (Number.isNaN(value.getTime())) {
    throw new RangeError('Cannot write an invalid Date to TOML.');
  }
  const year = value.getUTCFullYear();
  if (year < 0 || year > 9999) {
    throw new RangeError(`TOML dates must have a four-digit year: ${year}.`);
  }
  return value.toISOString();
}

/** The arrays and objects being written, to stop on a value that contains itself. */
const inProgress = new Set<object>();

function serializeOnce(value: object, serialize: () => string): string {
  if (inProgress.has(value)) {
    throw new TypeError('TOML cannot represent a value that contains itself.');
  }
  inProgress.add(value);
  try {
    return serialize();
  } finally {
    inProgress.delete(value);
  }
}

function serializeArray(values: unknown[]): string {
  // Array.from turns holes in a sparse array into undefined, which map would skip
  const items = Array.from(values).map((item) => {
    if (item === undefined) {
      throw new TypeError('TOML arrays cannot hold undefined.');
    }
    return serializeValue(item);
  });
  if (!items.length) {
    return '[ ]';
  }
  const singleLine = items.join(', ');
  if (singleLine.length > ARRAY_WRAP_LENGTH || singleLine.includes('\n')) {
    return `[\n  ${items.join(',\n  ')}\n]`;
  }
  return `[ ${singleLine} ]`;
}

/** Lists an object's entries, leaving out undefined values the way JSON.stringify does. */
export function definedEntries(value: object): Array<[string, unknown]> {
  return Object.entries(value).filter(([, child]) => child !== undefined);
}

function serializeInlineTable(value: object): string {
  const entries = definedEntries(value).map(([key, child]) => serializeKeyValue([key], child));
  return entries.length ? `{ ${entries.join(', ')} }` : '{ }';
}

function describeType(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  return typeof value === 'object' ? (value.constructor?.name ?? 'object') : typeof value;
}

/** Serializes any supported value as it would appear on the right side of `=`. */
export function serializeValue(value: unknown): string {
  switch (typeof value) {
    case 'string':
      return serializeString(value);
    case 'number':
      return serializeNumber(value);
    case 'bigint':
      return serializeBigInt(value);
    case 'boolean':
      return String(value);
    default:
      break;
  }
  if (value instanceof SourceValue) {
    return value.text;
  }
  if (value instanceof Date) {
    return serializeDate(value);
  }
  if (Array.isArray(value)) {
    return serializeOnce(value, () => serializeArray(value));
  }
  if (isPlainObject(value)) {
    return serializeOnce(value, () => serializeInlineTable(value));
  }
  throw new TypeError(`TOML cannot represent a value of type ${describeType(value)}.`);
}

const BARE_KEY = /^[A-Za-z0-9_-]+$/;

export function serializeKey(key: JSONPathKey): string {
  const text = String(key);
  return BARE_KEY.test(text) ? text : `"${text.replace(NEEDS_ESCAPE, escapeCharacter)}"`;
}

export function serializePathToKey(path: JSONPath): string {
  return path.map(serializeKey).join('.');
}

export function serializeKeyValue(path: JSONPath, value: unknown): string {
  return `${serializePathToKey(path)} = ${serializeValue(value)}`;
}

export type TableKind = 'standard' | 'array';

/**
 * Serializes a table with its header. `name` is the header key as TOML text,
 * because a table nested in a table array has a name that a path cannot give.
 */
export function serializeTable(name: string, value: object, kind: TableKind = 'standard'): string {
  const header = kind === 'array' ? `[[${name}]]` : `[${name}]`;
  return [header, ...serializeTableBody(value)].join('\n');
}

/** The key-value lines of a table, without its header. */
export function serializeTableBody(value: object): string[] {
  return definedEntries(value).map(([key, child]) => serializeKeyValue([key], child));
}
