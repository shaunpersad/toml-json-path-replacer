/**
 * One test per defect from the adversarial review that followed the 1.0.0
 * release. Each input is the smallest one that showed the defect.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { tomlJSONPathReplacer } from '../src/index.js';

function polluted(): unknown {
  return ({} as Record<string, unknown>).polluted;
}

describe('review', () => {
  describe('prototype pollution through the document', () => {
    afterEach(() => {
      delete (Object.prototype as Record<string, unknown>).polluted;
    });

    it.each([
      ['a [__proto__] table', '[__proto__]\npolluted = "yes"\n\n[[a]]\nx = 1\n', ['a', 0], 5],
      ['a top-level dotted key', '__proto__.polluted = "yes"\n[t]\nx = 1\n', ['t'], 5],
      ['a nested dotted key', 'a.__proto__.polluted = 1\n[[b]]\n', ['b', 'k'], 5],
    ])('does not pollute Object.prototype from %s', (_, toml, path, value) => {
      tomlJSONPathReplacer(toml, path, value);
      expect(polluted()).toBeUndefined();
    });

    it('keeps a __proto__ key when a value is rebuilt', () => {
      const toml = '[[a]]\n__proto__ = 1\nq = 2\n\n[[a]]\nz = 1\n';
      expect(tomlJSONPathReplacer(toml, ['a', 1], 5)).toBe('a = [ { __proto__ = 1, q = 2 }, 5 ]\n');
    });
  });

  describe('super tables inside table array elements', () => {
    const toml = '[[a]]\n[a.b.c]\nx = 1\n\n[[a]]\nk = 1\n';

    it('adds a key to the element that holds the super table', () => {
      expect(tomlJSONPathReplacer(toml, ['a', 0, 'b', 'y'], 1))
        .toBe('[[a]]\n[a.b.c]\nx = 1\n\n[a.b]\ny = 1\n\n[[a]]\nk = 1\n');
    });

    it('adds a table to the element that holds the super table', () => {
      expect(tomlJSONPathReplacer(toml, ['a', 0, 'b', 'd'], { y: 1 }))
        .toBe('[[a]]\n[a.b.c]\nx = 1\n\n[a.b.d]\ny = 1\n\n[[a]]\nk = 1\n');
    });

    it('changes the type of a table inside the element', () => {
      expect(tomlJSONPathReplacer(toml, ['a', 0, 'b', 'c'], 5)).toBe('[[a]]\nb.c = 5\n\n[[a]]\nk = 1\n');
    });

    it('adds a key when the element is the only one', () => {
      expect(tomlJSONPathReplacer('[[a]]\n[a.b.c]\nx = 1\n', ['a', 0, 'b', 'y'], 1))
        .toBe('[[a]]\n[a.b.c]\nx = 1\n\n[a.b]\ny = 1\n');
    });
  });

  describe('rebuilt values', () => {
    it('keeps every other value exactly as written', () => {
      const element = 'd = 1979-05-27\nlt = 07:32:00\nldt = 1979-05-27T07:32:00\nf = 1.0\nbig = 9007199254740993\nh = 0xFF';
      const toml = `[[a]]\n${element}\n\n[[a]]\nx = 1\n`;
      expect(tomlJSONPathReplacer(toml, ['a', 1], 5)).toBe([
        'a = [',
        '  { d = 1979-05-27, lt = 07:32:00, ldt = 1979-05-27T07:32:00, f = 1.0, big = 9007199254740993, h = 0xFF },',
        '  5',
        ']',
        '',
      ].join('\n'));
    });
  });

  describe('performance', () => {
    const elements = 8000;
    const toml = Array.from({ length: elements }, (_, index) => `[[a]]\nx = ${index}\ny = ${index}\n`).join('\n');

    it.each([
      ['appends an element', ['a', elements], { x: 1 }],
      ['removes a table array', ['a'], undefined],
      ['replaces a table array', ['a'], [{ x: 1 }]],
    ])('%s of 8,000 elements in linear time', (_, path, value) => {
      const started = performance.now();
      tomlJSONPathReplacer(toml, path, value);
      // the quadratic version took over 5 seconds here
      expect(performance.now() - started).toBeLessThan(2000);
    });
  });

  describe('array comments', () => {
    it('keeps comments after the last element when appending', () => {
      expect(tomlJSONPathReplacer('a = [\n  1, # one\n  # c1\n  # c2\n]\n', ['a', 1], 2))
        .toBe('a = [\n  1, # one\n  # c1\n  # c2\n  2,\n]\n');
    });

    it('keeps a comment after a last element that has no comma', () => {
      expect(tomlJSONPathReplacer('a = [\n  1\n  # end of list\n]\n', ['a', 1], 2))
        .toBe('a = [\n  1,\n  # end of list\n  2\n]\n');
    });

    it('does not change the text of a comment that holds a comma', () => {
      expect(tomlJSONPathReplacer('a = [\n  1, # one\n  2 # two, really\n]\n', ['a', 2], 3))
        .toBe('a = [\n  1, # one\n  2, # two, really\n  3\n]\n');
    });

    it('appends to a multi-line array that closes on the last line', () => {
      expect(tomlJSONPathReplacer('a = [\n  1,\n  2 ]\n', ['a', 2], 3)).toBe('a = [\n  1,\n  2,\n  3 ]\n');
    });

    it('keeps a trailing comma on a one-line array', () => {
      expect(tomlJSONPathReplacer('a = [1, 2, ]\n', ['a', 2], 3)).toBe('a = [1, 2, 3, ]\n');
    });

    it('keeps the comment of the next element when removing an element', () => {
      expect(tomlJSONPathReplacer('a = [\n  1,\n  # about two\n  2\n]\n', ['a', 0], undefined))
        .toBe('a = [\n  # about two\n  2\n]\n');
    });

    it('removes the comment on the line of the removed element', () => {
      expect(tomlJSONPathReplacer('a = [\n  1, # one\n  2, # two\n]\n', ['a', 0], undefined))
        .toBe('a = [\n  2, # two\n]\n');
    });

    it('does not leave a comma when removing the last element of a one-line array', () => {
      expect(tomlJSONPathReplacer('a = [1, 2]\n', ['a', 1], undefined)).toBe('a = [1]\n');
    });
  });

  describe('multi-line inline tables', () => {
    it('removes a middle key with its own comment only', () => {
      const toml = 't = {\n  a = 1, # one\n  b = 2, # two\n  c = 3, # three\n}\n';
      expect(tomlJSONPathReplacer(toml, ['t', 'b'], undefined)).toBe('t = {\n  a = 1, # one\n  c = 3, # three\n}\n');
    });

    it('removes the last key with its own comment', () => {
      const toml = 't = {\n  a = 1, # one\n  b = 2, # two\n}\n';
      expect(tomlJSONPathReplacer(toml, ['t', 'b'], undefined)).toBe('t = {\n  a = 1, # one\n}\n');
    });
  });

  describe('byte order mark', () => {
    it('keeps a byte order mark at the start', () => {
      expect(tomlJSONPathReplacer('﻿a = 1\n', ['a'], 2)).toBe('﻿a = 2\n');
    });

    it('keeps a byte order mark when a value goes to the top', () => {
      expect(tomlJSONPathReplacer('﻿[t]\nx = 1\n', ['b'], 2)).toBe('﻿b = 2\n\n[t]\nx = 1\n');
    });
  });

  describe('line endings', () => {
    it('does not change line breaks inside an untouched multi-line string', () => {
      const toml = 'a = 1\r\ns = """\nx\ny"""\r\n';
      expect(tomlJSONPathReplacer(toml, ['t', 'x'], 2)).toBe(`${toml}\r\n[t]\r\nx = 2\r\n`);
    });

    it('keeps CRLF when a type change first removes every line break', () => {
      expect(tomlJSONPathReplacer('[0]\r\n\r\n[""]', [''], false)).toBe('"" = false\r\n\r\n[0]');
    });

    it('uses the line break that most lines use', () => {
      const toml = 's = """a\r\nb"""\n[t]\nx = 1\n';
      expect(tomlJSONPathReplacer(toml, ['t', 'y'], 2)).toBe('s = """a\r\nb"""\n[t]\nx = 1\ny = 2\n');
    });
  });

  describe('unsupported values', () => {
    it('rejects a sparse array', () => {
      // eslint-disable-next-line no-sparse-arrays
      expect(() => tomlJSONPathReplacer('a = 1\n', ['a'], [1, , 3])).toThrow(new TypeError('TOML arrays cannot hold undefined.'));
    });

    it('rejects a date with a five-digit year', () => {
      expect(() => tomlJSONPathReplacer('a = 1\n', ['a'], new Date(Date.UTC(10000, 0, 1))))
        .toThrow(new RangeError('TOML dates must have a four-digit year: 10000.'));
    });

    it.each([
      ['an object', (): unknown => {
        const value: Record<string, unknown> = {};
        value.self = value;
        return value;
      }],
      ['an array', (): unknown => {
        const value: unknown[] = [];
        value.push(value);
        return value;
      }],
    ])('rejects %s that contains itself', (_, make) => {
      expect(() => tomlJSONPathReplacer('a = 1\n', ['a'], make()))
        .toThrow(new TypeError('TOML cannot represent a value that contains itself.'));
    });

    it.each([[-1], [1.5], [Number.NaN]])('rejects the number %s in a path', (key) => {
      expect(() => tomlJSONPathReplacer('a = [1]\n', ['a', key], 2)).toThrow(RangeError);
    });

    it('accepts a readonly path', () => {
      const path = ['a', 0] as const;
      expect(tomlJSONPathReplacer('a = [1]\n', path, 2)).toBe('a = [2]\n');
    });
  });

  describe('layout', () => {
    it('does not leave a blank line when the first key is removed', () => {
      expect(tomlJSONPathReplacer('a = 1\nb = 2\n', ['a'], undefined)).toBe('b = 2\n');
    });

    it('keeps leading blank lines and trailing blank lines when a table is added', () => {
      expect(tomlJSONPathReplacer('\n\n# top\na = 1\n\n', ['t', 'x'], 2)).toBe('\n\n# top\na = 1\n\n[t]\nx = 2\n\n');
    });

    it('keeps #: directive lines first when a value goes to the top', () => {
      expect(tomlJSONPathReplacer('#:schema ./schema.json\nname = "w"\n', ['main'], 'index.js'))
        .toBe('#:schema ./schema.json\nmain = "index.js"\n\nname = "w"\n');
    });

    it('removes the comment lines that end a removed table', () => {
      const toml = '[z]\nq = 1\n\n[a]\nx = 1\n# y = 2 (disabled)\n\n[b]\n';
      expect(tomlJSONPathReplacer(toml, ['a'], undefined)).toBe('[z]\nq = 1\n\n[b]\n');
    });

    it('keeps a comment that leads into the next table', () => {
      const toml = '[a]\nx = 1\n# about b\n[b]\n';
      expect(tomlJSONPathReplacer(toml, ['a'], undefined)).toBe('# about b\n[b]\n');
    });

    it('keeps the header line, comment and spacing included, when a table is replaced', () => {
      const toml = '[ a . "b" ] # hdr\n# about x\nx = 1 # tail\ny = 2 # tail2\n';
      expect(tomlJSONPathReplacer(toml, ['a', 'b'], { z: 1 })).toBe('[ a . "b" ] # hdr\nz = 1\n');
    });
  });
});
