/**
 * Builds an index of every path a TOML document defines, from one parse.
 *
 * TOML can define the same data in several ways: table headers, table arrays,
 * dotted keys, inline tables, and parent tables implied by a longer header.
 * The index records which way each path is defined, because that decides
 * where new text can go without producing invalid TOML.
 */
import { parseTOML } from 'toml-eslint-parser';
import type {
  TOMLArray, TOMLContentNode, TOMLInlineTable, TOMLKeyValue, TOMLTable, TOMLTopLevelTable,
} from './ast.js';
import { documentData } from './data.js';
import { pathId, startsWith, type JSONPath } from './paths.js';
import { lineBreakOf } from './text.js';

/** A node whose body is a list of key-value pairs. */
export type Container =
  | { type: 'root', node: TOMLTopLevelTable }
  | { type: 'table', node: TOMLTable }
  | { type: 'inline', node: TOMLInlineTable };

export type Entry =
  /** A value on the right side of `=`, or an element of an inline array. */
  | { kind: 'value', node: TOMLContentNode }
  /** A `[standard]` table header. */
  | { kind: 'table', node: TOMLTable }
  /** One `[[array]]` table, at a path that ends in its index. */
  | { kind: 'element', node: TOMLTable }
  /** The whole table array. */
  | { kind: 'tableArray', elements: TOMLTable[] }
  /** A table that dotted keys such as `a.b = 1` define. */
  | { kind: 'dotted', container: Container, base: JSONPath, keyValues: TOMLKeyValue[] }
  /** A parent table that only exists because a longer header names it. */
  | { kind: 'super' };

/** A piece of text that removing a path can delete as a whole. */
export type Unit =
  | { kind: 'keyValue', path: JSONPath, node: TOMLKeyValue, container: Container }
  | { kind: 'table', path: JSONPath, node: TOMLTable }
  | { kind: 'arrayElement', path: JSONPath, node: TOMLContentNode, array: TOMLArray };

/** When one path is defined in two ways, the higher rank wins. */
const RANK: Record<Entry['kind'], number> = {
  super: 0,
  dotted: 1,
  tableArray: 2,
  value: 3,
  table: 3,
  element: 3,
};

function keyNames(keyValue: TOMLKeyValue): string[] {
  return keyValue.key.keys.map((key) => (key.type === 'TOMLBare' ? key.name : key.value));
}

export class TOMLDocument {
  readonly text: string;

  readonly root: TOMLTopLevelTable;

  readonly units: Unit[] = [];

  private readonly entries = new Map<string, Entry>();

  /** The line break for new text. A document built from an edit keeps the one of the original. */
  readonly lineBreak: string;

  constructor(text: string, lineBreak = lineBreakOf(text)) {
    this.text = text;
    this.lineBreak = lineBreak;
    // toml-eslint-parser (through 1.0.3) gives an integer 0 at the very end of
    // the input an empty range. A trailing newline avoids that, and it moves no
    // position inside the text.
    const [root] = parseTOML(`${text}\n`).body;
    this.root = root;
    this.indexContainer({ type: 'root', node: root }, []);
    root.body
      .filter((node): node is TOMLTable => node.type === 'TOMLTable')
      .forEach((table) => this.indexTable(table));
  }

  get(path: JSONPath): Entry | undefined {
    return this.entries.get(pathId(path));
  }

  /** The units at `path` or below it, without units nested inside another selected unit. */
  unitsWithin(path: JSONPath): Unit[] {
    const selected = this.units
      .filter((unit) => startsWith(unit.path, path))
      .sort((a, b) => a.node.range[0] - b.node.range[0] || b.node.range[1] - a.node.range[1]);
    // sorted by start, a unit is nested when an earlier unit reaches at least as far
    let reach = -1;
    return selected.filter((unit) => {
      const nested = unit.node.range[1] <= reach;
      reach = Math.max(reach, unit.node.range[1]);
      return !nested;
    });
  }

  /** The data the document holds, for the cases that rebuild a value. */
  data(): unknown {
    return documentData(this.text, this.root);
  }

  private define(path: JSONPath, entry: Entry): void {
    const existing = this.get(path);
    if (!existing || RANK[entry.kind] > RANK[existing.kind]) {
      this.entries.set(pathId(path), entry);
    }
  }

  private indexTable(table: TOMLTable): void {
    const path = table.resolvedKey;
    path.slice(0, -1).forEach((_, index) => this.define(path.slice(0, index + 1), { kind: 'super' }));
    if (table.kind === 'array') {
      this.indexTableArrayElement(table);
    } else {
      this.define(path, { kind: 'table', node: table });
    }
    this.units.push({ kind: 'table', path, node: table });
    this.indexContainer({ type: 'table', node: table }, path);
  }

  private indexTableArrayElement(table: TOMLTable): void {
    const arrayPath = table.resolvedKey.slice(0, -1);
    const existing = this.get(arrayPath);
    if (existing?.kind === 'tableArray') {
      existing.elements.push(table);
    } else {
      this.entries.set(pathId(arrayPath), { kind: 'tableArray', elements: [table] });
    }
    this.define(table.resolvedKey, { kind: 'element', node: table });
  }

  private indexContainer(container: Container, base: JSONPath): void {
    const body: Array<TOMLKeyValue | TOMLTable> = container.node.body;
    body
      .filter((node): node is TOMLKeyValue => node.type === 'TOMLKeyValue')
      .forEach((keyValue) => this.indexKeyValue(keyValue, container, base));
  }

  private indexKeyValue(keyValue: TOMLKeyValue, container: Container, base: JSONPath): void {
    const keys = keyNames(keyValue);
    keys.slice(0, -1).forEach((_, index) => this.defineDotted([...base, ...keys.slice(0, index + 1)], keyValue, container, base));
    const path = [...base, ...keys];
    this.units.push({
      kind: 'keyValue', path, node: keyValue, container,
    });
    this.indexValue(keyValue.value, path);
  }

  private defineDotted(path: JSONPath, keyValue: TOMLKeyValue, container: Container, base: JSONPath): void {
    const existing = this.get(path);
    if (existing?.kind === 'dotted') {
      existing.keyValues.push(keyValue);
      return;
    }
    this.define(path, {
      kind: 'dotted', container, base, keyValues: [keyValue],
    });
  }

  private indexValue(node: TOMLContentNode, path: JSONPath): void {
    this.define(path, { kind: 'value', node });
    if (node.type === 'TOMLInlineTable') {
      this.indexContainer({ type: 'inline', node }, path);
    }
    if (node.type === 'TOMLArray') {
      this.indexArrayElements(node, path);
    }
  }

  private indexArrayElements(array: TOMLArray, path: JSONPath): void {
    array.elements.forEach((element, index) => {
      const elementPath = [...path, index];
      this.units.push({
        kind: 'arrayElement', path: elementPath, node: element, array,
      });
      this.indexValue(element, elementPath);
    });
  }
}
