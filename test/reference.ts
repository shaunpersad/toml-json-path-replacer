/**
 * A plain JavaScript model of what tomlJSONPathReplacer should do to the data.
 * The property tests compare the parsed output of the library against this model.
 * It knows nothing about TOML syntax, so it cannot share bugs with the library.
 */

export type Key = string | number;

export class SkipError extends Error {}

export function isIndex(key: Key): boolean {
  if (typeof key === 'number') {
    return Number.isInteger(key) && key >= 0;
  }
  return /^(0|[1-9]\d*)$/.test(key);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
    && !(value instanceof Date);
}

/**
 * Returns a copy of `container` with `value` set at `path`.
 * Missing or mismatched containers are replaced: an index creates an array, any other key creates an object.
 * An index on an existing object is a plain string key.
 */
export function referenceSet(container: unknown, path: Key[], value: unknown): unknown {
  if (!path.length) {
    return structuredClone(value);
  }
  const [key, ...rest] = path as [Key, ...Key[]];
  if (Array.isArray(container) && isIndex(key)) {
    const index = Number(key);
    if (index > container.length) {
      throw new SkipError('skip');
    }
    const copy: unknown[] = [...(container as unknown[])];
    copy[index] = referenceSet(container[index], rest, value);
    return copy;
  }
  if (isObject(container)) {
    return { ...container, [String(key)]: referenceSet(container[String(key)], rest, value) };
  }
  if (isIndex(key)) {
    if (Number(key) !== 0) {
      throw new SkipError('skip');
    }
    return [referenceSet(undefined, rest, value)];
  }
  return { [String(key)]: referenceSet(undefined, rest, value) };
}

/**
 * Returns a copy of `container` with the value at `path` removed.
 * A path that does not exist leaves the container unchanged.
 */
export function referenceDelete(container: unknown, path: Key[]): unknown {
  const [key, ...rest] = path as [Key, ...Key[]];
  if (Array.isArray(container) && isIndex(key) && Number(key) < container.length) {
    const copy: unknown[] = [...(container as unknown[])];
    if (rest.length) {
      copy[Number(key)] = referenceDelete(copy[Number(key)], rest);
    } else {
      copy.splice(Number(key), 1);
    }
    return copy;
  }
  if (isObject(container) && Object.hasOwn(container, String(key))) {
    const copy = { ...container };
    if (rest.length) {
      copy[String(key)] = referenceDelete(copy[String(key)], rest);
    } else {
      delete copy[String(key)];
    }
    return copy;
  }
  return container;
}

/**
 * Removes empty objects and empty arrays held by object keys, at any depth.
 * TOML can drop a table that only existed to hold a removed key, so the tests
 * treat "empty" and "missing" as the same thing.
 */
export function normalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(normalize);
  }
  if (!isObject(value)) {
    return value;
  }
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const normalized = normalize(child);
    const isEmptyObject = isObject(normalized) && !Object.keys(normalized).length;
    const isEmptyArray = Array.isArray(normalized) && !normalized.length;
    if (!isEmptyObject && !isEmptyArray) {
      result[key] = normalized;
    }
  }
  return result;
}
