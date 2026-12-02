import { TOMLDocument } from './document.js';
import { pathId, type JSONPath, type JSONPathKey } from './paths.js';
import { removePath, setPath } from './set.js';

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
  jsonPath: JSONPath,
  value: unknown,
): string {
  if (!jsonPath.length) {
    throw new Error('JSON paths cannot be empty.');
  }
  const path = [...jsonPath];
  const document = new TOMLDocument(toml);
  const result = value === undefined
    ? removePath(document, path)
    : setPath(document, path, value);
  if (result !== toml) {
    assertValid(result, path);
  }
  return result;
}

export { tomlJSONPathReplacer };
export type { JSONPath, JSONPathKey };
