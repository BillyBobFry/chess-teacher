/**
 * The markup that binds an opening page's text to a line of moves (docs/spec/openings.md,
 * Text bound to a line): `{the words|line}` or `{the words|line@ply}`, with `{{` and `}}` for a
 * literal brace. Only the loader reads it, so a host is given the text already in segments.
 */

/** A run of plain text, or words bound to the board after `ply` moves of the line `line`. */
export type OpeningSegment = { text: string } | { span: string; line: string; ply: number };

/** A span as written, before its line is looked up: `ply` is null for the whole line. */
type Parsed = { text: string } | { span: string; line: string; ply: number | null };

const LINE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** What is wrong with a string's markup, in a phrase the loader puts after where it is. */
export class MarkupError extends Error {}

/** A span's words and target (`line` or `line@ply`), split at the last `|`. */
function span(body: string): Parsed {
  const bar = body.lastIndexOf("|");
  const words = bar === -1 ? body : body.slice(0, bar);
  const named = `span "${words}"`;
  if (bar === -1) throw new MarkupError(`${named}: no line, as in {words|line}`);
  if (!/\S/.test(words)) throw new MarkupError(`${named}: no words`);
  // Its background shows on hover, so a space at either end would show as a gap.
  if (words.trim() !== words) throw new MarkupError(`${named}: spaces at its start or end`);
  const [line = "", ply, ...rest] = body.slice(bar + 1).split("@");
  if (!LINE_NAME.test(line) || rest.length > 0)
    throw new MarkupError(`${named}: "${body.slice(bar + 1)}" is not a line, or a line@ply`);
  if (ply === undefined) return { span: words, line, ply: null };
  if (!/^(0|[1-9]\d*)$/.test(ply)) throw new MarkupError(`${named}: "${ply}" is not a number of moves`);
  return { span: words, line, ply: Number(ply) };
}

/** A string's segments, plain text and spans in order, refusing markup that doesn't read. */
export function parseMarkup(source: string): Parsed[] {
  const out: Parsed[] = [];
  let text = "";
  let open: number | null = null;
  for (let i = 0; i < source.length; i++) {
    const c = source.charAt(i);
    if (open === null) {
      if ((c === "{" || c === "}") && source.charAt(i + 1) === c) {
        text += c;
        i++;
      } else if (c === "{") {
        if (text) out.push({ text });
        text = "";
        open = i;
      } else if (c === "}") {
        throw new MarkupError(`a } with no { before it; write }} for a brace`);
      } else text += c;
    } else if (c === "{") {
      throw new MarkupError(`span "${source.slice(open + 1, i)}…": a span can't be inside another`);
    } else if (c === "}") {
      out.push(span(source.slice(open + 1, i)));
      open = null;
    }
  }
  if (open !== null) throw new MarkupError(`a { with no } after it; write {{ for a brace`);
  if (text) out.push({ text });
  return out;
}

/** The text a reader sees: the words of each span, without the markup. */
export const plainText = (segments: readonly (OpeningSegment | Parsed)[]): string =>
  segments.map((s) => ("span" in s ? s.span : s.text)).join("");
