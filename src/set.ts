/**
 * Sets a value at a path. An existing value is replaced where it stands. A
 * missing value goes into the closest existing ancestor, in the form that
 * ancestor allows.
 */
import type {
  TOMLArray, TOMLContentNode, TOMLInlineTable, TOMLTable,
} from './ast.js';
import { TOMLDocument, type Entry } from './document.js';
import {
  ancestorsOf, isIndex, type JSONPath,
} from './paths.js';
import { planRemoval, removalEdits } from './remove.js';
import {
  definedEntries, serializeKeyValue, serializePathToKey, serializeTable, serializeTableBody, serializeValue,
} from './serializer.js';
import {
  applyEdits, blankComments, lineEnd, lineStart, trimBack, withLineBreak, type Edit,
} from './text.js';
import {
  buildValue, getIn, isArrayOfObjects, isPlainObject, setIn, SKIP_ERROR_MESSAGE,
} from './utils.js';

type DottedEntry = Extract<Entry, { kind: 'dotted' }>;

function commit(document: TOMLDocument, edits: Edit[]): string {
  const { text, lineBreak } = document;
  return applyEdits(text, edits.map((edit) => ({ ...edit, text: withLineBreak(edit.text, lineBreak) })));
}

function replaceNode(document: TOMLDocument, node: TOMLContentNode, value: unknown): string {
  return commit(document, [{ start: node.range[0], end: node.range[1], text: serializeValue(value) }]);
}

/** Inserts a new line after the line that holds `position`. */
function insertLineAfter(document: TOMLDocument, position: number, line: string): string {
  const at = lineEnd(document.text, position);
  return commit(document, [{ start: at, end: at, text: `\n${line}` }]);
}

/** Adds a block after the last line that has content. Whitespace after that stays after the block. */
function appendBlock(document: TOMLDocument, block: string): string {
  const { text } = document;
  const contentEnd = trimBack(text, text.length);
  if (!contentEnd) {
    return commit(document, [{ start: 0, end: 0, text: block }]);
  }
  const at = lineEnd(text, contentEnd);
  return commit(document, [{ start: at, end: at, text: `\n\n${block}` }]);
}

/** Lines such as `#:schema ./schema.json` tell editors about the file, and must stay first. */
const DIRECTIVES = /^(?:[ \t]*#:[^\r\n]*\r?\n)*/;

/** Adds a block before the first line that has content, after any leading blank lines and directives. */
function prependBlock(document: TOMLDocument, block: string): string {
  const { text } = document;
  const from = DIRECTIVES.exec(text)![0].length;
  const rest = text.slice(from);
  if (!rest.trim()) {
    return appendBlock(document, block);
  }
  const at = lineStart(text, from + rest.length - rest.trimStart().length);
  return commit(document, [{ start: at, end: at, text: `${block}\n\n` }]);
}

/** The header key exactly as the document writes it. */
function headerName(document: TOMLDocument, table: TOMLTable): string {
  return document.text.slice(...table.key.range);
}

/**
 * Splits a path at its first index after `from`. Keys before the index form a
 * key path. The rest builds a new array value, since a key path cannot name an index.
 */
function splitAtIndex(path: JSONPath, from: number): [JSONPath, JSONPath] {
  const position = path.findIndex((key, index) => index >= from && isIndex(key));
  return position === -1 ? [path, []] : [path.slice(0, position), path.slice(position)];
}

/** True when the value can be written as `[table]` or `[[table array]]` sections. */
function isTableLike(value: unknown): boolean {
  return (isPlainObject(value) && definedEntries(value).length > 0) || isArrayOfObjects(value);
}

function serializeTables(name: string, value: unknown): string {
  return Array.isArray(value)
    ? value.map((element: object) => serializeTable(name, element, 'array')).join('\n\n')
    : serializeTable(name, value as object);
}

function removePath(document: TOMLDocument, path: JSONPath): string {
  return commit(document, planRemoval(document, path));
}

/**
 * Changes the type of a value: remove it, then insert the new value.
 *
 * Removing a path can also remove parents that only existed to hold it. The
 * insert then starts at the first missing key and builds that whole value
 * from the original data. Otherwise a key such as "0" in a vanished parent
 * could come back as an array index.
 */
function removeThenInsert(document: TOMLDocument, path: JSONPath, value: unknown): string {
  const before = document.data();
  const after = new TOMLDocument(removePath(document, path), document.lineBreak);
  const survivor = ancestorsOf(path).find((candidate) => after.get(candidate)) ?? [];
  if (!path.slice(survivor.length).some(isIndex)) { // no key can be mistaken for an index
    return insertMissing(after, path, value);
  }
  const firstMissing = path.slice(0, survivor.length + 1);
  const rebuilt = setIn(getIn(before, firstMissing), path.slice(firstMissing.length), value);
  return insertMissing(after, firstMissing, rebuilt);
}

/**
 * Rewrites the whole value at `path` from its data. This is for changes the
 * current form cannot express, such as a table array element that stops being a table.
 */
function rebuild(document: TOMLDocument, path: JSONPath, rest: JSONPath, value: unknown): string {
  const current = getIn(document.data(), path);
  return removeThenInsert(document, path, setIn(current, rest, value));
}

/**
 * Replaces the body of a table and removes its sub-tables, which live
 * elsewhere in the text. The header line stays as written, comment included.
 * The old body goes with its comments, since they describe the old keys.
 */
function replaceTable(document: TOMLDocument, path: JSONPath, table: TOMLTable, value: object): string {
  const { text } = document;
  const headerEnd = lineEnd(text, table.key.range[1]);
  const last = table.body[table.body.length - 1];
  const replacement = {
    start: headerEnd,
    end: last ? lineEnd(text, last.range[1]) : headerEnd,
    text: serializeTableBody(value).map((line) => `\n${line}`).join(''),
  };
  const subTables = document.unitsWithin(path).filter((unit) => unit.node !== table);
  return commit(document, [replacement, ...removalEdits(document, subTables)]);
}

function replaceTableArray(document: TOMLDocument, path: JSONPath, elements: TOMLTable[], value: object[]): string {
  const [first] = elements as [TOMLTable];
  const replacement = {
    start: first.range[0],
    end: first.range[1],
    text: serializeTables(headerName(document, first), value),
  };
  const others = document.unitsWithin(path).filter((unit) => unit.node !== first);
  return commit(document, [replacement, ...removalEdits(document, others)]);
}

function replaceExisting(document: TOMLDocument, path: JSONPath, entry: Entry, value: unknown): string {
  switch (entry.kind) {
    case 'value':
      return replaceNode(document, entry.node, value);
    case 'table':
      return isPlainObject(value)
        ? replaceTable(document, path, entry.node, value)
        : removeThenInsert(document, path, value);
    case 'element':
      return isPlainObject(value)
        ? replaceTable(document, path, entry.node, value)
        : rebuild(document, path.slice(0, -1), path.slice(-1), value);
    case 'tableArray':
      return isArrayOfObjects(value)
        ? replaceTableArray(document, path, entry.elements, value)
        : removeThenInsert(document, path, value);
    case 'dotted':
    case 'super':
      return removeThenInsert(document, path, value);
    default:
      return entry satisfies never;
  }
}

/**
 * Adds a key to an inline table. `base` is the path of the inline table and
 * `ancestor` is the deepest existing path, which can be a dotted key inside it.
 */
function insertIntoInlineTable(
  document: TOMLDocument,
  table: TOMLInlineTable,
  base: JSONPath,
  ancestor: JSONPath,
  path: JSONPath,
  value: unknown,
): string {
  const keyValue = serializeKeyValue(
    path.slice(base.length, ancestor.length + 1),
    buildValue(path.slice(ancestor.length + 1), value),
  );
  const last = table.body[table.body.length - 1];
  if (!last) {
    return commit(document, [{ start: table.range[0], end: table.range[1], text: `{ ${keyValue} }` }]);
  }
  return commit(document, [{ start: last.range[1], end: last.range[1], text: `, ${keyValue}` }]);
}

/**
 * Builds the edits that append an element after the last one, matching the
 * array's layout. In a multi-line array the element goes on its own line after
 * any comments, with the indent of the last element.
 */
function appendArrayElement(text: string, array: TOMLArray, value: unknown): Edit[] {
  const last = array.elements[array.elements.length - 1]!;
  const lastEnd = last.range[1];
  const close = array.range[1] - 1;
  const comma = blankComments(text.slice(lastEnd, close)).indexOf(',');
  const element = serializeValue(value);
  if (!text.slice(array.range[0], close).includes('\n')) {
    return comma === -1
      ? [{ start: lastEnd, end: lastEnd, text: `, ${element}` }]
      : [{ start: lastEnd + comma + 1, end: lastEnd + comma + 1, text: ` ${element},` }];
  }
  const indent = /^[ \t]*/.exec(text.slice(lineStart(text, last.range[0]), last.range[0]))![0];
  const line = `\n${indent}${element}${comma === -1 ? '' : ','}`;
  const at = trimBack(text, close);
  if (comma !== -1) {
    return [{ start: at, end: at, text: line }];
  }
  if (at === lastEnd) {
    return [{ start: at, end: at, text: `,${line}` }];
  }
  return [{ start: lastEnd, end: lastEnd, text: ',' }, { start: at, end: at, text: line }];
}

function insertIntoArray(document: TOMLDocument, array: TOMLArray, rest: JSONPath, value: unknown): string {
  if (!isIndex(rest[0])) { // a key on an array turns the array into a table
    return replaceNode(document, array, buildValue(rest, value));
  }
  if (Number(rest[0]) > array.elements.length) {
    throw new Error(SKIP_ERROR_MESSAGE);
  }
  const element = buildValue(rest.slice(1), value);
  if (!array.elements.length) {
    return replaceNode(document, array, [element]);
  }
  return commit(document, appendArrayElement(document.text, array, element));
}

function insertIntoValue(document: TOMLDocument, node: TOMLContentNode, ancestor: JSONPath, path: JSONPath, value: unknown): string {
  const rest = path.slice(ancestor.length);
  if (node.type === 'TOMLInlineTable') {
    return insertIntoInlineTable(document, node, ancestor, ancestor, path, value);
  }
  if (node.type === 'TOMLArray') {
    return insertIntoArray(document, node, rest, value);
  }
  return replaceNode(document, node, buildValue(rest, value));
}

/** Adds a key-value line at the end of a `[table]` or `[[table array]]` element. */
function insertIntoTable(document: TOMLDocument, table: TOMLTable, ancestor: JSONPath, path: JSONPath, value: unknown): string {
  const [keyPath, tail] = splitAtIndex(path, ancestor.length + 1);
  const line = serializeKeyValue(keyPath.slice(ancestor.length), buildValue(tail, value));
  return insertLineAfter(document, table.range[1], line);
}

function insertIntoTableArray(
  document: TOMLDocument,
  elements: TOMLTable[],
  ancestor: JSONPath,
  path: JSONPath,
  value: unknown,
): string {
  const rest = path.slice(ancestor.length);
  if (!isIndex(rest[0])) { // a key on a table array turns it into a table
    return rebuild(document, ancestor, rest, value);
  }
  if (Number(rest[0]) > elements.length) {
    throw new Error(SKIP_ERROR_MESSAGE);
  }
  const body = buildValue(rest.slice(1), value);
  if (!isPlainObject(body)) { // a table array can only hold tables
    return rebuild(document, ancestor, rest, value);
  }
  const block = serializeTable(headerName(document, elements[0]!), body, 'array');
  return insertBlockAfter(document, ancestor, block);
}

/** Adds a block of tables after everything at `path`, sub-tables included, since those belong to it. */
function insertBlockAfter(document: TOMLDocument, path: JSONPath, block: string): string {
  const end = document.unitsWithin(path).reduce((furthest, unit) => Math.max(furthest, unit.node.range[1]), 0);
  const at = lineEnd(document.text, end);
  return commit(document, [{ start: at, end: at, text: `\n\n${block}` }]);
}

function isElement(document: TOMLDocument, path: JSONPath): boolean {
  return document.get(path)?.kind === 'element';
}

/** The deepest table array element that holds `path`, if any. */
function enclosingElement(document: TOMLDocument, path: JSONPath): JSONPath | undefined {
  return [path, ...ancestorsOf(path)].find((candidate) => isElement(document, candidate));
}

/** The header key for a path. A header names table array elements without their indexes. */
function headerKey(document: TOMLDocument, path: JSONPath): string {
  return serializePathToKey(path.filter((_, index) => !isElement(document, path.slice(0, index + 1))));
}

/**
 * Adds tables for a path. Inside a table array element they go after that
 * element's own sub-tables, so they belong to it. Elsewhere they go to the end of the file.
 */
function addTables(document: TOMLDocument, ancestor: JSONPath, block: string): string {
  const element = enclosingElement(document, ancestor);
  return element ? insertBlockAfter(document, element, block) : appendBlock(document, block);
}

/**
 * Adds a key to a table that only exists as a parent of other tables, or to
 * the top level. Tables go to the end of the file. Plain values need a table
 * to hold them, or go to the top of the file, where no header can claim them.
 */
function insertAtRoot(document: TOMLDocument, ancestor: JSONPath, path: JSONPath, value: unknown): string {
  const [keyPath, tail] = splitAtIndex(path, ancestor.length + 1);
  const keyValue = buildValue(tail, value);
  if (isTableLike(keyValue)) {
    return addTables(document, ancestor, serializeTables(headerKey(document, keyPath), keyValue));
  }
  if (keyPath.length >= 2) {
    const name = headerKey(document, keyPath.slice(0, -1));
    const table = Object.fromEntries([[String(keyPath[keyPath.length - 1]), keyValue]]);
    return addTables(document, ancestor, serializeTable(name, table));
  }
  return prependBlock(document, serializeKeyValue(keyPath, keyValue));
}

/** Adds a key next to the dotted keys that define its parent, such as `a.c` next to `a.b`. */
function insertIntoDotted(document: TOMLDocument, entry: DottedEntry, ancestor: JSONPath, path: JSONPath, value: unknown): string {
  const { container, base, keyValues } = entry;
  if (container.type === 'inline') {
    return insertIntoInlineTable(document, container.node, base, ancestor, path, value);
  }
  const [keyPath, tail] = splitAtIndex(path, ancestor.length + 1);
  const keyValue = buildValue(tail, value);
  // at the top level, tables keep going to the end of the file
  if (container.type === 'root' && isTableLike(keyValue)) {
    return insertAtRoot(document, ancestor, path, value);
  }
  const last = keyValues[keyValues.length - 1]!;
  return insertLineAfter(document, last.range[1], serializeKeyValue(keyPath.slice(base.length), keyValue));
}

function insertMissing(document: TOMLDocument, path: JSONPath, value: unknown): string {
  const ancestor = ancestorsOf(path).find((candidate) => document.get(candidate)) ?? [];
  const entry = document.get(ancestor);
  switch (entry?.kind) {
    case undefined:
    case 'super':
      return insertAtRoot(document, ancestor, path, value);
    case 'value':
      return insertIntoValue(document, entry.node, ancestor, path, value);
    case 'table':
    case 'element':
      return insertIntoTable(document, entry.node, ancestor, path, value);
    case 'tableArray':
      return insertIntoTableArray(document, entry.elements, ancestor, path, value);
    case 'dotted':
      return insertIntoDotted(document, entry, ancestor, path, value);
    default:
      return entry satisfies never;
  }
}

export function setPath(document: TOMLDocument, path: JSONPath, value: unknown): string {
  const entry = document.get(path);
  return entry
    ? replaceExisting(document, path, entry, value)
    : insertMissing(document, path, value);
}

export { removePath };
