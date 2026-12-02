/**
 * Text helpers. Every change is an edit against the original text, and all
 * edits apply in one pass. So no edit sees positions that another edit moved.
 */

export type Edit = { start: number, end: number, text: string };

/** The position where the line holding `position` ends, before any `\r\n` or `\n`. */
export function lineEnd(text: string, position: number): number {
  const newline = text.indexOf('\n', position);
  if (newline === -1) {
    return text.length;
  }
  return newline > position && text[newline - 1] === '\r' ? newline - 1 : newline;
}

/** Moves back from `position` over any whitespace, including line breaks. */
export function trimBack(text: string, position: number): number {
  let start = position;
  while (start > 0 && /\s/.test(text[start - 1]!)) {
    start--;
  }
  return start;
}

/** An edit that deletes a whole line-based item plus the whitespace before it. */
export function removeLines(text: string, start: number, end: number): Edit {
  return { start: trimBack(text, start), end: lineEnd(text, end), text: '' };
}

function overlaps(a: Edit, b: Edit): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Joins deletions that overlap. Two deletions can share whitespace, for
 * example when two adjacent lines are both removed.
 */
function mergeDeletions(edits: Edit[]): Edit[] {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  return sorted.reduce<Edit[]>((merged, edit) => {
    const last = merged[merged.length - 1];
    if (last && !last.text && !edit.text && edit.start <= last.end) {
      last.end = Math.max(last.end, edit.end);
      return merged;
    }
    if (last && overlaps(last, edit)) {
      throw new Error('Internal error: two edits change the same text.');
    }
    merged.push({ ...edit });
    return merged;
  }, []);
}

export function applyEdits(text: string, edits: Edit[]): string {
  return mergeDeletions(edits)
    .reverse()
    .reduce((result, { start, end, text: replacement }) => result.slice(0, start) + replacement + result.slice(end), text);
}

/** Uses `\r\n` in new text when the document already does. */
export function matchLineEndings(document: string, text: string): string {
  return document.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text;
}
