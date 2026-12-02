import { TOMLDocument } from './document.js';
import {
  isIndex, pathId, type JSONPath, type JSONPathKey,
} from './paths.js';
import { removePath, setPath } from './set.js';

const BOM = '\uFEFF';

/**
 * Checks the result with the parser, so a bug here surfaces as a clear error
 * instead of as invalid TOML in the caller's file.
 */
function assertValid(toml: string, path: JSONPath): void {
  try {
    void new TOMLDocument(toml);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Internal error: the update at ${pathId(path)} produced invalid TOML. ${reason}`, { cause: error });
  }
}

/**
 * Replaces the value in the TOML found at the given path, keeping comments
 * and layout elsewhere. Pass `undefined` as the value to remove the path.
 */
function tomlJSONPathReplacer(
  toml: string,
  jsonPath: readonly JSONPathKey[],
  value: unknown,
): string {
  if (!jsonPath.length) {
    throw new Error('JSON paths cannot be empty.');
  }
  const badIndex = jsonPath.find((key) => typeof key === 'number' && !isIndex(key));
  if (badIndex !== undefined) {
    throw new RangeError(`A number in a path must be an array index (a non-negative integer): ${badIndex}.`);
  }
  const path = [...jsonPath];
  // the parser rejects a byte order mark, so it comes off here and goes back on at the end
  const bom = toml.startsWith(BOM) ? BOM : '';
  const text = toml.slice(bom.length);
  const document = new TOMLDocument(text);
  const result = value === undefined
    ? removePath(document, path)
    : setPath(document, path, value);
  if (result !== text) {
    assertValid(result, path);
  }
  return bom + result;
}

export { tomlJSONPathReplacer };
export type { JSONPath, JSONPathKey };
