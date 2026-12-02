/**
 * The function promises never to return invalid TOML. No real input reaches
 * that guard, so this test makes the editor return broken text.
 */
import { describe, expect, it, vi } from 'vitest';
import { tomlJSONPathReplacer } from '../src/index.js';

vi.mock('../src/set.js', () => ({
  setPath: () => 'a = = 1',
  removePath: () => 'a = = 1',
}));

function captureError(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('Expected the call to throw.');
}

describe('invalid output', () => {
  it.each([
    ['an update', 2],
    ['a removal', undefined],
  ])('throws instead of returning invalid TOML from %s', (_, value) => {
    const error = captureError(() => tomlJSONPathReplacer('a = 1', ['a'], value));
    expect(error.message).toMatch(/^Internal error: the update at .* produced invalid TOML\. /);
    expect(error.cause).toBeInstanceOf(Error);
  });
});
