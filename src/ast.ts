/**
 * The parser's node types, under short names. They come from the parser's
 * public `AST` export, because its package exports block deep imports.
 */
import type { AST } from 'toml-eslint-parser';

export type TOMLArray = AST.TOMLArray;
export type TOMLContentNode = AST.TOMLContentNode;
export type TOMLInlineTable = AST.TOMLInlineTable;
export type TOMLKeyValue = AST.TOMLKeyValue;
export type TOMLTable = AST.TOMLTable;
export type TOMLTopLevelTable = AST.TOMLTopLevelTable;
