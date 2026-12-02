/**
 * Plans the edits that remove a path and everything below it.
 */
import type { TOMLArray, TOMLContentNode, TOMLInlineTable } from './ast.js';
import type { TOMLDocument, Unit } from './document.js';
import type { JSONPath } from './paths.js';
import { removeLines, type Edit } from './text.js';

function removeArrayElement(text: string, element: TOMLContentNode, array: TOMLArray): Edit {
  const index = array.elements.indexOf(element);
  const [start, end] = element.range;
  const next = array.elements[index + 1];
  if (next) { // cut up to the next element, which takes this element's comma with it
    return { start, end: next.range[0], text: '' };
  }
  if (element.loc.end.line === array.loc.end.line) { // the last element shares a line with "]"
    const comma = text.slice(end, array.range[1]).indexOf(',');
    return { start, end: end + comma + 1, text: '' };
  }
  return removeLines(text, start, end);
}

/** Removes some elements of one array. Removing all of them leaves `[]`. */
function removeArrayElements(text: string, array: TOMLArray, removed: TOMLContentNode[]): Edit[] {
  if (removed.length === array.elements.length) {
    return [{ start: array.range[0], end: array.range[1], text: '[]' }];
  }
  return removed.map((element) => removeArrayElement(text, element, array));
}

/**
 * Removes some keys of one inline table. Inline tables cannot hold comments or
 * line breaks, so the kept pairs can be joined again with their source text.
 */
function removeInlineKeys(text: string, table: TOMLInlineTable, removed: Set<unknown>): Edit {
  const kept = table.body.filter((keyValue) => !removed.has(keyValue));
  if (!kept.length) {
    return { start: table.range[0], end: table.range[1], text: '{ }' };
  }
  const first = table.body[0]!;
  const last = table.body[table.body.length - 1]!;
  return {
    start: first.range[0],
    end: last.range[1],
    text: kept.map((keyValue) => text.slice(...keyValue.range)).join(', '),
  };
}

/** Groups items by the node that holds them, keeping first-seen order. */
function groupBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T[]> {
  return items.reduce((groups, item) => {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
    return groups;
  }, new Map<K, T[]>());
}

type InlineKeyUnit = Extract<Unit, { kind: 'keyValue' }> & { container: { type: 'inline' } };
type ArrayElementUnit = Extract<Unit, { kind: 'arrayElement' }>;

function isInlineKey(unit: Unit): unit is InlineKeyUnit {
  return unit.kind === 'keyValue' && unit.container.type === 'inline';
}

function isArrayElement(unit: Unit): unit is ArrayElementUnit {
  return unit.kind === 'arrayElement';
}

/** Plans the edits that remove the given units. */
export function removalEdits(document: TOMLDocument, units: Unit[]): Edit[] {
  const { text } = document;

  const lineEdits = units
    .filter((unit) => !isInlineKey(unit) && !isArrayElement(unit))
    .map((unit) => removeLines(text, ...unit.node.range));

  const inlineEdits = [...groupBy(units.filter(isInlineKey), (unit) => unit.container.node)]
    .map(([table, group]) => removeInlineKeys(text, table, new Set(group.map((unit) => unit.node))));

  const arrayEdits = [...groupBy(units.filter(isArrayElement), (unit) => unit.array)]
    .flatMap(([array, group]) => removeArrayElements(text, array, group.map((unit) => unit.node)));

  return [...lineEdits, ...inlineEdits, ...arrayEdits];
}

export function planRemoval(document: TOMLDocument, path: JSONPath): Edit[] {
  return removalEdits(document, document.unitsWithin(path));
}
