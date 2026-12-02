import { isIndex, type JSONPath, type JSONPathKey } from './paths.js';

export const SKIP_ERROR_MESSAGE = 'Cannot skip array elements when inserting.';

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function isArrayOfObjects(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.length > 0 && value.every(isPlainObject);
}

/**
 * Returns a copy of the object with one key set. It builds the copy from entries,
 * so a key such as "__proto__" becomes an own property and never touches a prototype.
 */
function withKey(object: Record<string, unknown>, key: string, value: unknown): Record<string, unknown> {
  const entries = Object.entries(object).filter(([existing]) => existing !== key);
  return Object.fromEntries([...entries, [key, value]]);
}

/**
 * Builds the value that `path` describes when nothing exists there yet.
 * An index creates an array, so only index 0 is valid. Any other key creates an object.
 */
export function buildValue(path: JSONPath, value: unknown): unknown {
  return setIn(undefined, path, value);
}

function setInArray(array: unknown[], key: JSONPathKey, rest: JSONPath, value: unknown): unknown[] {
  const index = Number(key);
  if (index > array.length) {
    throw new Error(SKIP_ERROR_MESSAGE);
  }
  const copy = [...array];
  copy[index] = setIn(array[index], rest, value);
  return copy;
}

/**
 * Returns a copy of `container` with `value` set at `path`. A container of the
 * wrong type is replaced. An index on an existing object is a plain string key.
 */
export function setIn(container: unknown, path: JSONPath, value: unknown): unknown {
  if (!path.length) {
    return value;
  }
  const [key, ...rest] = path as [JSONPathKey, ...JSONPath];
  if (Array.isArray(container) && isIndex(key)) {
    return setInArray(container, key, rest, value);
  }
  if (isPlainObject(container)) {
    return withKey(container, String(key), setIn(container[String(key)], rest, value));
  }
  if (isIndex(key)) {
    return setInArray([], key, rest, value);
  }
  return withKey({}, String(key), setIn(undefined, rest, value));
}

/** Reads the value at `path`, or undefined when the path does not exist. */
export function getIn(container: unknown, path: JSONPath): unknown {
  return path.reduce<unknown>((current, key) => {
    const isContainer = Array.isArray(current) || isPlainObject(current);
    return isContainer && Object.hasOwn(current, String(key))
      ? (current as Record<string, unknown>)[String(key)]
      : undefined;
  }, container);
}
