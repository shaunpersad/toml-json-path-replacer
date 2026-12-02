/**
 * Renders plain data as TOML in randomly chosen styles: headers, table arrays,
 * dotted keys, inline tables, single-line and multi-line arrays, and comments.
 * The test suite owns this renderer so the property tests do not depend on the
 * library's own serializer.
 */
import { isObject, type Key } from './reference.js';

export type Random = () => number;

/** mulberry32: a small seeded PRNG, so fast-check can replay a failing seed. */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function renderString(value: string): string {
  return JSON.stringify(value).replace(/\u007f/g, '\\u007f');
}

function renderKey(key: Key): string {
  return /^[A-Za-z0-9_-]+$/.test(String(key)) ? String(key) : renderString(String(key));
}

function renderKeyPath(path: Key[]): string {
  return path.map(renderKey).join('.');
}

function comment(random: Random): string {
  return random() < 0.3 ? ' # note' : '';
}

function isArrayOfObjects(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.length > 0 && value.every(isObject);
}

function renderArray(values: unknown[], random: Random): string {
  if (!values.length) {
    return '[]';
  }
  const items = values.map((item) => renderInline(item, random));
  if (random() < 0.5) {
    return `[${items.join(', ')}]`;
  }
  const lines = items.map((item, index) => {
    const comma = index < items.length - 1 || random() < 0.5 ? ',' : '';
    return `  ${item}${comma}${comment(random)}`;
  });
  return `[${comment(random)}\n${lines.join('\n')}\n]`;
}

export function renderInline(value: unknown, random: Random): string {
  if (typeof value === 'string') {
    return renderString(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return renderArray(value, random);
  }
  if (isObject(value)) {
    const entries = Object.entries(value).map(([key, child]) => `${renderKey(key)} = ${renderInline(child, random)}`);
    return entries.length ? `{ ${entries.join(', ')} }` : '{}';
  }
  return String(value);
}

function renderDotted(prefix: Key[], value: Record<string, unknown>, random: Random, out: string[]): void {
  for (const [key, child] of Object.entries(value)) {
    const path = [...prefix, key];
    if (isObject(child) && Object.keys(child).length && random() < 0.5) {
      renderDotted(path, child, random, out);
    } else {
      out.push(`${renderKeyPath(path)} = ${renderInline(child, random)}${comment(random)}`);
    }
  }
}

type Style = 'table' | 'tableArray' | 'dotted' | 'inline';

function chooseStyle(value: unknown, random: Random): Style {
  if (isObject(value) && random() < 0.4) {
    return 'table';
  }
  if (isArrayOfObjects(value) && random() < 0.5) {
    return 'tableArray';
  }
  if (isObject(value) && Object.keys(value).length && random() < 0.5) {
    return 'dotted';
  }
  return 'inline';
}

function renderKeyValue(key: string, value: unknown, random: Random, out: string[]): void {
  if (random() < 0.2) {
    out.push('# about the next key');
  }
  out.push(`${renderKey(key)} = ${renderInline(value, random)}${comment(random)}`);
}

/**
 * Key-value lines come first and sub-tables after them. A header ends the
 * body of the table above it, so this order keeps every key in its table.
 */
function renderBody(value: Record<string, unknown>, path: Key[], random: Random, out: string[]): void {
  const entries = Object.entries(value).map(([key, child]) => ({ key, child, style: chooseStyle(child, random) }));
  const isSubTable = (style: Style) => style === 'table' || style === 'tableArray';

  entries
    .filter(({ style }) => !isSubTable(style))
    .forEach(({ key, child, style }) => (style === 'dotted'
      ? renderDotted([key], child as Record<string, unknown>, random, out)
      : renderKeyValue(key, child, random, out)));

  entries
    .filter(({ style }) => isSubTable(style))
    .forEach(({ key, child, style }) => (style === 'table'
      ? renderTable(child as Record<string, unknown>, [...path, key], random, out)
      : renderTableArray(child as Record<string, unknown>[], [...path, key], random, out)));
}

function renderTableArray(elements: Record<string, unknown>[], path: Key[], random: Random, out: string[]): void {
  elements.forEach((element) => renderTable(element, path, random, out, 'array'));
}

function renderTable(
  value: Record<string, unknown>,
  path: Key[],
  random: Random,
  out: string[],
  kind: 'standard' | 'array' = 'standard',
): void {
  const header = kind === 'array' ? `[[${renderKeyPath(path)}]]` : `[${renderKeyPath(path)}]`;
  out.push('', `${header}${comment(random)}`);
  renderBody(value, path, random, out);
}

export function renderDocument(value: Record<string, unknown>, random: Random): string {
  const out: string[] = [];
  renderBody(value, [], random, out);
  return out.join('\n').trim();
}
