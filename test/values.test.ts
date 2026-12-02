/**
 * Covers how each kind of JavaScript value is written to TOML, the inputs the
 * function rejects, and the document's final newline.
 */
import { describe, expect, it } from 'vitest';
import { getStaticTOMLValue, parseTOML } from 'toml-eslint-parser';
import { tomlJSONPathReplacer } from '../src/index.js';

function parse(toml: string): unknown {
  return getStaticTOMLValue(parseTOML(toml));
}

function write(value: unknown): string {
  return tomlJSONPathReplacer('a = 1\n', ['a'], value);
}

describe('values', () => {
  describe('numbers', () => {
    it.each([
      ['NaN', Number.NaN, 'a = nan\n'],
      ['Infinity', Infinity, 'a = inf\n'],
      ['-Infinity', -Infinity, 'a = -inf\n'],
      ['-0', -0, 'a = -0.0\n'],
      ['a float', 1.5, 'a = 1.5\n'],
      ['a float with an exponent', 1e21, 'a = 1e+21\n'],
      ['an unsafe integer', 2 ** 53, 'a = 9007199254740992.0\n'],
    ])('writes %s', (_, value, expected) => {
      expect(write(value)).toBe(expected);
    });

    it('reads back the special floats with the same values', () => {
      expect(parse(write(Number.NaN))).toEqual({ a: Number.NaN });
      expect(parse(write(-Infinity))).toEqual({ a: -Infinity });
      expect(Object.is((parse(write(-0)) as { a: number }).a, -0)).toBe(true);
    });
  });

  describe('bigints', () => {
    it.each([
      ['a small bigint', 5n, 'a = 5\n'],
      ['the smallest 64-bit integer', -(2n ** 63n), 'a = -9223372036854775808\n'],
      ['the largest 64-bit integer', 2n ** 63n - 1n, 'a = 9223372036854775807\n'],
    ])('writes %s as an integer', (_, value, expected) => {
      expect(write(value)).toBe(expected);
    });

    it.each([
      ['above', 2n ** 63n],
      ['below', -(2n ** 63n) - 1n],
    ])('rejects a bigint %s the 64-bit range', (_, value) => {
      expect(() => write(value)).toThrow(new RangeError(`TOML integers must fit in 64 bits: ${value}.`));
    });
  });

  describe('dates', () => {
    it('writes a Date as an offset date-time', () => {
      const date = new Date(Date.UTC(2024, 0, 2, 3, 4, 5, 6));
      const updated = write(date);
      expect(updated).toBe('a = 2024-01-02T03:04:05.006Z\n');
      expect(parse(updated)).toEqual({ a: date });
    });

    it('rejects an invalid Date', () => {
      expect(() => write(new Date('not a date'))).toThrow(new RangeError('Cannot write an invalid Date to TOML.'));
    });
  });

  describe('strings', () => {
    it('writes a literal string when the value holds a double quote', () => {
      expect(write('say "hi"')).toBe('a = \'say "hi"\'\n');
    });

    it.each([
      ['a single quote', 'it\'s "q"', String.raw`a = "it's \"q\""` + '\n'],
      ['a newline', 'a"\nb', String.raw`a = "a\"\nb"` + '\n'],
    ])('escapes the double quote when the value also holds %s', (_, value, expected) => {
      const updated = write(value);
      expect(updated).toBe(expected);
      expect(parse(updated)).toEqual({ a: value });
    });
  });

  describe('arrays', () => {
    it('writes an empty array', () => {
      expect(write([])).toBe('a = [ ]\n');
    });

    it('writes nested arrays on one line', () => {
      expect(write([[1, 2], [3]])).toBe('a = [ [ 1, 2 ], [ 3 ] ]\n');
    });

    it('wraps an array longer than 60 characters', () => {
      const long = 'x'.repeat(70);
      expect(write([long, 'y'])).toBe(`a = [\n  "${long}",\n  "y"\n]\n`);
    });

    it('rejects undefined inside an array', () => {
      expect(() => write([1, undefined])).toThrow(new TypeError('TOML arrays cannot hold undefined.'));
    });
  });

  describe('objects', () => {
    it('writes an empty object as an empty inline table', () => {
      expect(write({})).toBe('a = { }\n');
    });

    it('accepts an object with a null prototype', () => {
      const value = Object.assign(Object.create(null) as object, { b: 1 });
      expect(write(value)).toBe('a = { b = 1 }\n');
    });
  });

  describe('unsupported values', () => {
    it.each([
      ['a symbol', Symbol('s'), 'symbol'],
      ['a function', () => 1, 'function'],
      ['a Map', new Map(), 'Map'],
      ['a class instance', new (class Point { x = 1; })(), 'Point'],
    ])('rejects %s and names its type', (_, value, type) => {
      expect(() => write(value)).toThrow(new TypeError(`TOML cannot represent a value of type ${type}.`));
    });
  });
});

describe('inputs', () => {
  it('rejects an empty path', () => {
    expect(() => tomlJSONPathReplacer('a = 1', [], 2)).toThrow('JSON paths cannot be empty.');
  });

  it('rejects skipped indexes inside a new value under an inline array', () => {
    expect(() => tomlJSONPathReplacer('a = [{ x = 1 }]\n', ['a', 0, 'b', 3], 1))
      .toThrow('Cannot skip array elements when inserting.');
  });
});

describe('final newline', () => {
  it.each([
    ['a new table at the end', '[t]\nx = 1\n', ['u'], { a: 1 }, '[t]\nx = 1\n\n[u]\na = 1\n'],
    ['a new top-level value at the top', '[t]\nx = 1\n', ['u'], 1, 'u = 1\n\n[t]\nx = 1\n'],
    ['a table array turned into a table', '[[t]]\nx = 1\n', ['t', 'k'], 1, '[t]\nk = 1\n'],
  ])('keeps the final newline after %s', (_, toml, path, value, expected) => {
    expect(tomlJSONPathReplacer(toml, path, value)).toBe(expected);
  });

  it('does not add a final newline the document did not have', () => {
    expect(tomlJSONPathReplacer('[t]\nx = 1', ['u'], 1)).toBe('u = 1\n\n[t]\nx = 1');
  });

  it('keeps a CRLF final newline', () => {
    expect(tomlJSONPathReplacer('[t]\r\nx = 1\r\n', ['u'], { a: 1 })).toBe('[t]\r\nx = 1\r\n\r\n[u]\r\na = 1\r\n');
  });
});
