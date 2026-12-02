export type JSONPathKey = string | number;

export type JSONPath = Array<JSONPathKey>;

const INDEX = /^(0|[1-9]\d*)$/;

/**
 * An index is a non-negative integer, as a number or as a canonical digit string.
 * Strings such as "", "1e3", or "01" are keys.
 */
export function isIndex(key: JSONPathKey | undefined): boolean {
  if (typeof key === 'number') {
    return Number.isInteger(key) && key >= 0;
  }
  return key !== undefined && INDEX.test(key);
}

/** A string that is equal for two paths when they name the same location. */
export function pathId(path: JSONPath): string {
  return JSON.stringify(path.map(String));
}

export function startsWith(path: JSONPath, prefix: JSONPath): boolean {
  return prefix.length <= path.length && prefix.every((key, index) => String(key) === String(path[index]));
}

/** Returns every proper prefix of the path, longest first. */
export function ancestorsOf(path: JSONPath): JSONPath[] {
  return path.slice(0, -1).map((_, index) => path.slice(0, path.length - 1 - index));
}
