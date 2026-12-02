/**
 * Turns a parsed document into plain data for the cases that rebuild a value.
 *
 * This replaces getStaticTOMLValue from the parser for two reasons. The
 * parser's helper assigns keys onto plain objects, so a `__proto__` key in
 * the TOML would change Object.prototype. And it turns each scalar into a
 * JavaScript value, which loses local dates, the difference between `1.0`
 * and `1`, and integers past 2^53. Here every table is an object with no
 * prototype, and every scalar keeps its source text.
 */
import type {
  TOMLContentNode, TOMLKeyValue, TOMLTable, TOMLTopLevelTable,
} from './ast.js';

/** A scalar written back exactly as the document wrote it. */
export class SourceValue {
  constructor(readonly text: string) {}
}

type Table = Record<string, unknown>;

function createTable(): Table {
  return Object.create(null) as Table;
}

function isTable(value: unknown): value is Table {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof SourceValue);
}

function keyNames(node: TOMLKeyValue | TOMLTable): string[] {
  return node.key.keys.map((key) => (key.type === 'TOMLBare' ? key.name : key.value));
}

/** Follows a key into a child table, through the last element of a table array. */
function child(table: Table, key: string): Table {
  let next = table[key];
  while (Array.isArray(next)) {
    next = next[next.length - 1];
  }
  if (isTable(next)) {
    return next;
  }
  const created = createTable();
  table[key] = created;
  return created;
}

function descend(table: Table, keys: string[]): Table {
  return keys.reduce(child, table);
}

function convertValue(text: string, node: TOMLContentNode): unknown {
  if (node.type === 'TOMLArray') {
    return node.elements.map((element) => convertValue(text, element));
  }
  if (node.type === 'TOMLInlineTable') {
    const table = createTable();
    node.body.forEach((keyValue) => assign(text, table, keyValue));
    return table;
  }
  return new SourceValue(text.slice(...node.range));
}

function assign(text: string, table: Table, keyValue: TOMLKeyValue): void {
  const keys = keyNames(keyValue);
  descend(table, keys.slice(0, -1))[keys[keys.length - 1]!] = convertValue(text, keyValue.value);
}

/** Finds or creates the table that a `[header]` or `[[header]]` names. */
function tableFor(root: Table, table: TOMLTable): Table {
  const keys = keyNames(table);
  const parent = descend(root, keys.slice(0, -1));
  const last = keys[keys.length - 1]!;
  if (table.kind === 'array') {
    const element = createTable();
    const existing = parent[last];
    if (Array.isArray(existing)) {
      existing.push(element);
    } else {
      parent[last] = [element];
    }
    return element;
  }
  return child(parent, last);
}

export function documentData(text: string, root: TOMLTopLevelTable): Table {
  const data = createTable();
  root.body.forEach((node) => {
    if (node.type === 'TOMLKeyValue') {
      assign(text, data, node);
      return;
    }
    const table = tableFor(data, node);
    node.body.forEach((keyValue) => assign(text, table, keyValue));
  });
  return data;
}
