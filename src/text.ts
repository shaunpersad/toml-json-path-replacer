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

/**
 * An edit that deletes a whole line-based item plus the whitespace before it.
 * At the top of the document there is nothing before it, so the line break
 * after it goes instead, unless nothing follows and it is the final newline.
 */
export function removeLines(text: string, start: number, end: number): Edit {
  const from = trimBack(text, start);
  const to = lineEnd(text, end);
  const atTop = from === 0 && text.slice(to).trim() !== '';
  return { start: from, end: atTop ? afterLineBreak(text, to) : to, text: '' };
}

function afterLineBreak(text: string, position: number): number {
  const match = /^\r?\n/.exec(text.slice(position));
  return position + (match?.[0].length ?? 0);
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

/** Applies the edits in one pass, so many edits cost no more than one. */
export function applyEdits(text: string, edits: Edit[]): string {
  const parts: string[] = [];
  const end = mergeDeletions(edits).reduce((position, edit) => {
    parts.push(text.slice(position, edit.start), edit.text);
    return edit.end;
  }, 0);
  parts.push(text.slice(end));
  return parts.join('');
}

/** The line break most lines of the document use. A tie goes to `\r\n`, which rarely appears by accident. */
export function lineBreakOf(document: string): string {
  const crlf = document.split('\r\n').length - 1;
  const lf = document.split('\n').length - 1 - crlf;
  return crlf > 0 && crlf >= lf ? '\r\n' : '\n';
}

/** Gives new text the line break the document uses. */
export function withLineBreak(text: string, lineBreak: string): string {
  return text.replace(/\r?\n/g, lineBreak);
}

/** The position where the line holding `position` starts. */
export function lineStart(text: string, position: number): number {
  return text.lastIndexOf('\n', position - 1) + 1;
}

/** Replaces each comment with spaces, so a search for commas skips comment text. */
export function blankComments(text: string): string {
  return text.replace(/#[^\n]*/g, (comment) => ' '.repeat(comment.length));
}
