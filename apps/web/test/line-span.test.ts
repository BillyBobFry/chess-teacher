import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type * as BoardModule from "../src/components/Board.tsx";
import type { Board } from "../src/components/Board.tsx";
import { LineSpan } from "../src/components/MoveButton.tsx";
import { stepOf } from "../src/game/useStepKeys.ts";
import { lineMoves } from "../src/lib/moves.ts";
import type * as PopoverModule from "../src/ui/Popover.tsx";

type BoardProps = Parameters<typeof Board>[0];

const seen = vi.hoisted(() => ({ open: false, boards: [] as BoardProps[] }));

vi.mock("../src/components/Board.tsx", async (importOriginal) => ({
  ...(await importOriginal<typeof BoardModule>()),
  Board: (props: BoardProps) => {
    seen.boards.push(props);
    return null;
  },
}));

// Shut, as on the page; open, its content rendered in place, to read what it shows.
vi.mock("../src/ui/Popover.tsx", async (importOriginal) => ({
  ...(await importOriginal<typeof PopoverModule>()),
  Popover: ({ children }: { children: unknown }) => (seen.open ? children : null),
}));

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
// 1. e4 e5 2. Nf3 Nc6 3. Bb5: the Ruy Lopez.
const RUY = lineMoves(START, ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5"]);
const WORDS = "White puts the bishop on b5, where it attacks the knight on c6";

function render(open: boolean) {
  const [first, ...rest] = RUY;
  if (!first) throw new Error("no moves");
  seen.open = open;
  seen.boards = [];
  return renderToStaticMarkup(
    createElement(
      "p",
      null,
      "First, ",
      createElement(LineSpan, { moves: [first, ...rest], orientation: "white", children: WORDS }),
      ". Then castle.",
    ),
  );
}

/** Text as a screen reader reads it: moves in letters, not the figurines shown. */
const spoken = (html: string) =>
  html
    .replace(/<span aria-hidden="true">[^<]*<\/span>/g, "")
    .replace(/<[^>]*>/g, "")
    .replaceAll("&#x27;", "'");

/** The class list of the element with `attribute`. */
const classesOf = (html: string, attribute: string) =>
  (new RegExp(`<\\w+ [^>]*${attribute}[^>]*>`).exec(html)?.[0].match(/class="([^"]*)"/)?.[1] ?? "").split(
    /\s+/,
  );

describe("words in a page bound to a line of moves", () => {
  const html = render(false);
  const [, tag = "", attributes = "", content = ""] =
    /^<p>First, <(\w+)([^>]*)>(.*)<\/\1>\. Then castle\.<\/p>$/.exec(html) ?? [];

  it("is one inline button, in the tab order, holding the words and the board icon", () => {
    expect(tag).toBe("span");
    expect(html.match(/role="button"/g)).toHaveLength(1);
    expect(attributes).toContain('tabindex="0"');
    expect(attributes).toContain('aria-expanded="false"');
    expect(html).not.toMatch(/<(button|a|input)\b/);
    // The icon is inside the button, after the words, and hidden from screen readers.
    const icon = /<svg [^>]*data-cue="board"[^>]*>/.exec(content)?.[0] ?? "";
    expect(icon).toContain('aria-hidden="true"');
    expect(spoken(content.slice(0, content.indexOf("<svg")))).toBe(WORDS);
  });

  it("is named by its words, then that they show the board", () => {
    expect(spoken(content)).toBe(`${WORDS} (show on the board)`);
  });

  it("keeps its last word with the icon, so the icon never wraps onto a line alone", () => {
    expect(content).toMatch(/<span class="whitespace-nowrap">c6<span /);
  });

  it("changes only its background on hover, press or while open, and hover only where the device has it", () => {
    const states = classesOf(html, 'role="button"').filter((c) =>
      /(^|:)(hover|data-hovered|data-pressed|aria-expanded|active)/.test(c),
    );
    expect(states).toContain("[@media(hover:hover)]:data-hovered:bg-fg/10");
    for (const c of states) expect(c).toMatch(/:bg-[\w/-]+$/);
    // Hovering is never a state on its own, outside the media query.
    for (const c of states.filter((c) => /hover/.test(c))) expect(c).toMatch(/^\[@media\(hover:hover\)\]:/);
    // Nothing on it that would move the words: no padding, margin, border or weight.
    expect(
      classesOf(html, 'role="button"').filter((c) => /^-?(p|px|py|m|mx|my|border|font)-/.test(c)),
    ).toEqual([]);
  });

  it("gives the icon a 44px target on a touch screen without stretching the line", () => {
    const holder = classesOf(content, 'class="relative');
    expect(holder).toContain("pointer-coarse:after:size-11");
    expect(holder).toContain("pointer-coarse:after:absolute");
    expect(holder.some((c) => /min-h|h-11|leading/.test(c))).toBe(false);
  });
});

describe("its popover", () => {
  const html = render(true);

  it("opens on the board where the line ends, the position the words describe", () => {
    expect(seen.boards.map((b) => ({ fen: b.fen, lastMove: b.lastMove?.san }))).toEqual([
      { fen: RUY.at(-1)?.after, lastMove: "Bb5" },
    ]);
    expect(seen.boards[0]?.label).toBe("Board after 3. Bb5");
  });

  it("lists both sides' moves under the board, with their numbers", () => {
    const list = html.slice(html.indexOf('aria-label="Moves"'));
    expect(spoken(list).replace(/\s+\(\w+'s move \d+: [^)]*\)/g, " ")).toMatch(
      /1\.\s*e4\s+e5\s+2\.\s*Nf3\s+Nc6\s+3\.\s*Bb5/,
    );
  });

  it("steps with the arrow keys, Home and End, as the review's replay does", () => {
    const key = (k: string, mods = {}) => ({
      key: k,
      defaultPrevented: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      ...mods,
    });
    expect(stepOf(key("ArrowLeft"), 5, 5)).toBe(4);
    expect(stepOf(key("ArrowRight"), 5, 5)).toBe(5);
    expect(stepOf(key("Home"), 5, 5)).toBe(0);
    expect(stepOf(key("End"), 2, 5)).toBe(5);
    expect(stepOf(key("ArrowLeft"), 0, 5)).toBe(0);
    expect(stepOf(key("Escape"), 3, 5)).toBeNull();
    expect(stepOf(key("ArrowLeft", { shiftKey: true }), 3, 5)).toBeNull();
  });
});
