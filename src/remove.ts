/**
 * Plans the edits that remove a path and everything below it.
 */
import type { TOMLArray, TOMLContentNode, TOMLInlineTable } from './ast.js';
import type { TOMLDocument, Unit } from './document.js';
import type { JSONPath } from './paths.js';
import {
  blankComments, lineEnd, removeLines, type Edit,
} from './text.js';

/** An element of an array, or a key-value pair of an inline table. */
type Item = { range: [number, number] };

/**
 * Removes one item and its comma. An item on its own line goes with that
 * whole line, its comment included. Comments on other lines stay.
 */
function removeItem(text: string, items: Item[], item: Item, close: number): Edit {
  const index = items.indexOf(item);
  const [start, end] = item.range;
  const next = items[index + 1];
  const stop = next ? next.range[0] : close;
  const comma = blankComments(text.slice(end, stop)).indexOf(',');
  const itemEnd = comma === -1 ? end : end + comma + 1;
  if (text.slice(itemEnd, stop).includes('\n')) {
    return removeLines(text, start, itemEnd);
  }
  if (next) { // the next item is on the same line
    return { start, end: stop, text: '' };
  }
  // the closing bracket is on the same line, so the comma before the item goes instead
  const previous = items[index - 1];
  return comma === -1 && previous
    ? { start: previous.range[1], end, text: '' }
    : { start, end: itemEnd, text: '' };
}

/** Removes some elements of one array. Removing all of them leaves `[]`. */
function removeArrayElements(text: string, array: TOMLArray, removed: TOMLContentNode[]): Edit[] {
  if (removed.length === array.elements.length) {
    return [{ start: array.range[0], end: array.range[1], text: '[]' }];
  }
  return removed.map((element) => removeItem(text, array.elements, element, array.range[1] - 1));
}

/**
 * Removes some keys of one inline table. A one-line inline table holds no
 * comments, so the kept pairs are joined again with their source text. A
 * multi-line one (TOML 1.1) loses each removed pair the way an array loses an element.
 */
function removeInlineKeys(text: string, table: TOMLInlineTable, removed: Set<unknown>): Edit[] {
  const kept = table.body.filter((keyValue) => !removed.has(keyValue));
  if (!kept.length) {
    return [{ start: table.range[0], end: table.range[1], text: '{ }' }];
  }
  if (text.slice(...table.range).includes('\n')) {
    const close = table.range[1] - 1;
    return table.body
      .filter((keyValue) => removed.has(keyValue))
      .map((keyValue) => removeItem(text, table.body, keyValue, close));
  }
  const first = table.body[0]!;
  const last = table.body[table.body.length - 1]!;
  return [{
    start: first.range[0],
    end: last.range[1],
    text: kept.map((keyValue) => text.slice(...keyValue.range)).join(', '),
  }];
}

/** Groups items by the node that holds them, keeping first-seen order. */
function groupBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  items.forEach((item) => {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) {
      group.push(item);
    } else {
      groups.set(key, [item]);
    }
  });
  return groups;
}

type InlineKeyUnit = Extract<Unit, { kind: 'keyValue' }> & { container: { type: 'inline' } };
type ArrayElementUnit = Extract<Unit, { kind: 'arrayElement' }>;

function isInlineKey(unit: Unit): unit is InlineKeyUnit {
  return unit.kind === 'keyValue' && unit.container.type === 'inline';
}

function isArrayElement(unit: Unit): unit is ArrayElementUnit {
  return unit.kind === 'arrayElement';
}

// sticky, so each match starts at lastIndex without copying the rest of the text
const COMMENT_LINES = /(?:\r?\n[ \t]*#[^\r\n]*)*/y;
const BLANK_LINE_OR_END = /(?:\r?\n[ \t]*(?:\r?\n|$)|\s*$)/y;

function matchesAt(pattern: RegExp, text: string, position: number): RegExpExecArray | null {
  pattern.lastIndex = position;
  return pattern.exec(text);
}

/**
 * Where a table really ends. Comment lines right after its last line belong
 * to it, unless they run straight into the next line of content, which they
 * then describe.
 */
function tableEnd(text: string, end: number): number {
  const last = lineEnd(text, end);
  const commentsEnd = last + matchesAt(COMMENT_LINES, text, last)![0].length;
  return matchesAt(BLANK_LINE_OR_END, text, commentsEnd) ? commentsEnd : last;
}

function removeUnitLines(text: string, unit: Unit): Edit {
  const [start, end] = unit.node.range;
  return removeLines(text, start, unit.kind === 'table' ? tableEnd(text, end) : end);
}

/** Plans the edits that remove the given units. */
export function removalEdits(document: TOMLDocument, units: Unit[]): Edit[] {
  const { text } = document;

  const lineEdits = units
    .filter((unit) => !isInlineKey(unit) && !isArrayElement(unit))
    .map((unit) => removeUnitLines(text, unit));

  const inlineEdits = [...groupBy(units.filter(isInlineKey), (unit) => unit.container.node)]
    .flatMap(([table, group]) => removeInlineKeys(text, table, new Set(group.map((unit) => unit.node))));

  const arrayEdits = [...groupBy(units.filter(isArrayElement), (unit) => unit.array)]
    .flatMap(([array, group]) => removeArrayElements(text, array, group.map((unit) => unit.node)));

  return [...lineEdits, ...inlineEdits, ...arrayEdits];
}

export function planRemoval(document: TOMLDocument, path: JSONPath): Edit[] {
  return removalEdits(document, document.unitsWithin(path));
}
