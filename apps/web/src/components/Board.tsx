import { Chess, type Color, type Move, type Piece, type Square } from "chess.js";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { Chessboard } from "react-chessboard";
import { pieceName, spokenMove } from "../lib/moves.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";

export type Orientation = "white" | "black";

/** The board as the player sees it: their own pieces at the bottom. */
export const orientationOf = (colour: Color): Orientation => (colour === "w" ? "white" : "black");

/**
 * What an arrow shows: the player's move and where it led, the better move, or a move shown on
 * its own. Its colour comes from the board's theme (`--arrow-*` in theme.css).
 */
export type ArrowKind = "yours" | "better" | "move";

export interface BoardArrow {
  from: string;
  to: string;
  kind: ArrowKind;
}

const ARROW_VARIABLE: Record<ArrowKind, string> = {
  yours: "--arrow-yours",
  better: "--arrow-better",
  move: "--arrow-move",
};

/**
 * The theme's arrow colours, resolved from `el`. react-chessboard draws arrows with SVG colour
 * attributes, where a CSS variable isn't resolved in every browser, so it gets the colour itself.
 * Read before the first paint, and again when the device's colour scheme, the player's theme
 * (`data-theme` on the root) or the board's theme (`data-board`) changes. The variables already
 * resolve the theme in effect, so the computed style is the answer whichever decided it.
 */
function useArrowColours(el: RefObject<HTMLElement | null>): Record<ArrowKind, string> | null {
  const [colours, setColours] = useState<Record<ArrowKind, string> | null>(null);
  useLayoutEffect(() => {
    const root = el.current;
    if (!root) return;
    const read = () => {
      const style = getComputedStyle(root);
      const colour = (kind: ArrowKind) => style.getPropertyValue(ARROW_VARIABLE[kind]).trim();
      setColours({ yours: colour("yours"), better: colour("better"), move: colour("move") });
    };
    read();
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", read);
    const theme = new MutationObserver(read);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-board"],
    });
    return () => {
      scheme.removeEventListener("change", read);
      theme.disconnect();
    };
  }, [el]);
  return colours;
}

interface Props {
  id: string;
  /** The board's accessible name, e.g. "Game board" or the caption beside it. */
  label: string;
  fen: string;
  orientation: Orientation;
  /**
   * Whether the board is in the tab order. Only the board of the game being played is: the
   * others (popovers, lessons, past games) are pictures, and a tab stop there is a detour.
   */
  focusable: boolean;
  /** When set, the user can move pieces of the side to move (click, drag or keyboard). */
  onMove?: (uci: string) => boolean;
  /**
   * The player's move held before it plays: made in `fen` and marked, but not played, so another
   * can still be made in its place. `lastMove` is then the move before it.
   */
  heldMove?: Move | null;
  /** The last move played, read out to screen readers, and marked when no move is held. */
  lastMove?: Move | null;
  arrows?: BoardArrow[];
  showNotation?: boolean;
  /** Pieces slide to a new position. Off for a jump of several moves, which reads as noise. */
  animate?: boolean;
}

type Mark = "last" | "held" | "selected" | "target" | "capture";

const MARK_TEXT: Partial<Record<Mark, () => string>> = {
  last: m.board_mark_last_move,
  held: m.board_mark_held_move,
  target: m.board_mark_target,
  capture: m.board_mark_capture,
};

/**
 * Each mark's look. A held move isn't played yet, so it has a look of its own: a dashed edge
 * inside its squares, not a played move's corners. The rest are drawn in styles.css.
 */
const MARK_CLASS: Record<Mark, string> = {
  last: "sq-last",
  held: "bg-(--sq-last) outline-2 -outline-offset-4 outline-(--sq-last-edge) outline-dashed",
  selected: "sq-selected",
  target: "sq-target",
  capture: "sq-capture",
};

/**
 * A held piece, where it's drawn, pulses like content on its way: it may yet be taken back. A
 * pending state, so it may loop (UX-25); under reduced motion it's still, and faded (UX-26).
 */
const HELD_PIECE =
  "data-held:motion-safe:animate-[pulse_1.6s_ease-in-out_infinite] data-held:motion-reduce:opacity-70";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"];

/** Squares as the player sees them, top row first. */
const rowsFor = (orientation: Props["orientation"]): string[][] => {
  const files = orientation === "white" ? FILES : [...FILES].reverse();
  const ranks = orientation === "white" ? RANKS : [...RANKS].reverse();
  return ranks.map((rank) => files.map((file) => file + rank));
};

/** What the player can move on a board, by the squares as drawn. */
interface Movable {
  /** The player's piece drawn on `square`, when it can be picked up there. */
  pieceAt(square: string): Piece | undefined;
  /** The moves of the piece drawn on `square`, from where it stands in the game. */
  movesFrom(square: string): Move[];
}

/** The rook that castled with `king`, from where it stood to where it is drawn. */
function castledRook(king: Move): { from: string; to: string } | null {
  const rank = king.from[1] ?? "";
  if (king.isKingsideCastle()) return { from: `h${rank}`, to: `f${rank}` };
  if (king.isQueensideCastle()) return { from: `a${rank}`, to: `d${rank}` };
  return null;
}

/**
 * What the player can move on `drawn`. A held move is drawn made, but its pieces (a castling king's
 * rook too) still move from the squares they left: picked up where they are drawn, and the squares
 * they left read as empty. Which moves are legal is the game's to say, so a held piece's drawn
 * square is a target for another piece; only a piece's own drawn square is not, as moving there is
 * the held move or, for the castling rook, a move to make after Cancel move.
 */
export function movable(drawn: Chess, held: Move | null): Movable {
  const mover = held ? new Chess(held.before) : drawn;
  const own = mover.turn();
  const rook = held && castledRook(held);
  /** Where the piece drawn on `square` stands in the game, if it is the player's. */
  const origin = (square: string): Square | undefined => {
    if (held && (square === held.from || square === rook?.from)) return undefined;
    const from = (
      held && square === held.to ? held.from : rook && square === rook.to ? rook.from : square
    ) as Square;
    return mover.get(from)?.color === own ? from : undefined;
  };
  return {
    // As drawn: a held promotion is the piece it became.
    pieceAt: (square) => (origin(square) ? drawn.get(square as Square) : undefined),
    movesFrom: (square) => {
      const from = origin(square);
      if (!from) return [];
      return mover.moves({ square: from, verbose: true }).filter((mv) => mv.to !== square);
    },
  };
}

/** Keyboard step for each key: [row, column], in the board's on-screen layout. */
const STEPS: Partial<Record<string, [number, number]>> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/**
 * A chessboard. react-chessboard draws it and handles the pointer (click and drag); over it
 * sits an invisible ARIA grid of the 64 squares, which is what the keyboard and screen readers
 * use (UX-100). Marks differ by shape as well as colour (UX-101).
 */
export function Board({
  id,
  label,
  fen,
  orientation,
  focusable,
  onMove,
  heldMove = null,
  lastMove,
  arrows,
  showNotation = true,
  animate = true,
}: Props) {
  const chess = useMemo(() => new Chess(fen), [fen]);
  const moves = useMemo(() => movable(chess, heldMove), [chess, heldMove]);
  const interactive = !!onMove;
  // Selection and announcements belong to one position; a new position clears them.
  const [selection, setSelection] = useState<{ fen: string; square: string } | null>(null);
  const [said, setSaid] = useState<{ fen: string; text: string } | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const selected = selection?.fen === fen ? selection.square : null;
  const announcement = said?.fen === fen ? said.text : "";
  const say = (text: string) => setSaid({ fen, text });

  const visual = useRef<HTMLDivElement>(null);
  const arrowColours = useArrowColours(visual);
  const cells = useRef(new Map<string, HTMLDivElement>());
  const describedBy = useId();
  const rows = useMemo(() => rowsFor(orientation), [orientation]);
  const lists = useMemo(
    () => ({
      facts: new Intl.ListFormat(getLocale(), { type: "unit", style: "short" }),
      or: new Intl.ListFormat(getLocale(), { type: "disjunction" }),
    }),
    [],
  );

  const targets = useMemo(() => (selected ? moves.movesFrom(selected) : []), [moves, selected]);

  // react-chessboard makes every piece a focusable "draggable" button with its own English
  // keyboard drag. The grid replaces that, so take the pieces out of the tab order; the
  // visual board is aria-hidden and must hold nothing focusable.
  useEffect(() => {
    const root = visual.current;
    if (!root) return;
    const strip = () => {
      for (const el of root.querySelectorAll("[tabindex]")) {
        el.removeAttribute("tabindex");
        el.removeAttribute("role");
        el.removeAttribute("aria-roledescription");
        el.removeAttribute("aria-describedby");
      }
    };
    strip();
    const observer = new MutationObserver(strip);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["tabindex"],
    });
    return () => observer.disconnect();
  }, []);

  const tryMove = (from: string, to: string): boolean => {
    setSelection(null);
    const candidates = moves.movesFrom(from).filter((mv) => mv.to === to);
    const move = candidates.find((mv) => !mv.promotion || mv.promotion === "q"); // promotions: always a queen for now
    if (!move || !onMove) return false;
    return onMove(move.lan);
  };

  const activate = (square: string) => {
    if (!interactive) return;
    if (selected && targets.some((mv) => mv.to === square)) {
      tryMove(selected, square);
      return;
    }
    const piece = moves.pieceAt(square);
    if (!piece || square === selected) {
      setSelection(null);
      say(selected ? m.board_put_down() : m.board_pick_own());
      return;
    }
    setSelection({ fen, square });
    const to = moves.movesFrom(square).map((mv) => mv.to);
    const name = pieceName(piece);
    say(
      to.length
        ? m.board_selected({ piece: name, square, targets: lists.or.format([...new Set(to)]) })
        : m.board_selected_stuck({ piece: name, square }),
    );
  };

  const marks = new Map<string, Mark[]>();
  const mark = (square: string, kind: Mark) => marks.set(square, [...(marks.get(square) ?? []), kind]);
  // One move is marked: the held one, drawn as made, else the last played.
  const shownMove = heldMove ?? lastMove;
  if (shownMove) for (const s of [shownMove.from, shownMove.to]) mark(s, heldMove ? "held" : "last");
  // The squares the held move's pieces are drawn on: not the ones they left, which are empty.
  const heldPieces = heldMove ? [heldMove.to, castledRook(heldMove)?.to] : [];
  if (selected) mark(selected, "selected");
  // A promotion is four moves to the same square: mark it once.
  for (const to of new Set(targets.map((mv) => mv.to))) {
    mark(to, targets.some((mv) => mv.to === to && mv.captured) ? "capture" : "target");
  }
  const describe = (square: string) => {
    const piece = chess.get(square as Square);
    const facts = [square, piece ? pieceName(piece) : m.board_empty()];
    for (const kind of marks.get(square) ?? []) {
      const text = MARK_TEXT[kind];
      if (text) facts.push(text());
    }
    return lists.facts.format(facts);
  };

  const lastMoveText = lastMove
    ? (lastMove.color === "w" ? m.board_last_move_white : m.board_last_move_black)({
        move: spokenMove(lastMove),
      })
    : m.moves_empty();

  // The one cell in the tab order: where the player last was, else where the action is.
  const active = focused ?? selected ?? shownMove?.to ?? (orientation === "white" ? "a1" : "h8");

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.altKey || e.metaKey) return;
    const square = e.target instanceof HTMLElement ? e.target.dataset.square : undefined;
    if (!square) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!e.repeat) activate(square);
      return;
    }
    if (e.key === "Escape" && selected) {
      e.preventDefault();
      setSelection(null);
      say(m.board_put_down());
      return;
    }
    const row = rows.findIndex((r) => r.includes(square));
    const col = rows[row]?.indexOf(square) ?? -1;
    const step = STEPS[e.key];
    let next: string | undefined;
    if (e.key === "Home") next = rows[e.ctrlKey ? 0 : row]?.[0];
    else if (e.key === "End") next = rows[e.ctrlKey ? 7 : row]?.[7];
    else if (step && !e.ctrlKey) next = rows[row + step[0]]?.[col + step[1]];
    // At the edge there's nowhere to go: leave the key to the browser (it may scroll).
    if (!next || next === square) return;
    e.preventDefault();
    setFocused(next);
    cells.current.get(next)?.focus();
  };

  return (
    <div className="board" data-board-id={id}>
      <div ref={visual} className="board-visual" aria-hidden="true">
        <Chessboard
          options={{
            id,
            position: fen,
            boardOrientation: orientation,
            allowDragging: interactive,
            allowDrawingArrows: false,
            showNotation,
            animationDurationInMs: 180,
            showAnimations: animate && !matchMedia("(prefers-reduced-motion: reduce)").matches, // UX-26
            arrows: arrowColours
              ? (arrows ?? []).map((a) => ({
                  startSquare: a.from,
                  endSquare: a.to,
                  color: arrowColours[a.kind],
                }))
              : [],
            darkSquareStyle: { backgroundColor: "var(--sq-dark)" },
            lightSquareStyle: { backgroundColor: "var(--sq-light)" },
            // Each coordinate in the other square colour, as on a printed diagram.
            darkSquareNotationStyle: { color: "var(--sq-light)" },
            lightSquareNotationStyle: { color: "var(--sq-dark)" },
            // A printed diagram's square corners.
            boardStyle: { borderRadius: "2px", overflow: "hidden" },
            squareRenderer: ({ square, children }) => (
              <div className="sq">
                {(marks.get(square) ?? []).map((kind) => (
                  <span key={kind} className={`sq-mark ${MARK_CLASS[kind]}`} />
                ))}
                <div
                  className={`sq-piece ${HELD_PIECE}`}
                  data-held={heldPieces.includes(square) || undefined}
                >
                  {children}
                </div>
              </div>
            ),
            canDragPiece: ({ square }) => interactive && !!square && !!moves.pieceAt(square),
            onPieceDrop: ({ sourceSquare, targetSquare }) =>
              !!targetSquare && interactive && tryMove(sourceSquare, targetSquare),
            // Fires for clicks on pieces too (they bubble up to the square), so don't also
            // handle onPieceClick: that would select and immediately deselect.
            onSquareClick: ({ square }) => activate(square),
          }}
        />
      </div>
      <div
        className="board-grid"
        role="grid"
        aria-label={label}
        aria-describedby={describedBy}
        aria-readonly={interactive ? undefined : true}
        onKeyDown={onKeyDown}
      >
        {rows.map((row) => (
          <div key={row[0]} className="board-row" role="row">
            {row.map((square) => (
              <div
                key={square}
                ref={(el) => {
                  if (el) cells.current.set(square, el);
                  else cells.current.delete(square);
                }}
                className="board-cell"
                role="gridcell"
                data-square={square}
                tabIndex={focusable ? (square === active ? 0 : -1) : undefined}
                aria-selected={square === selected ? true : undefined}
                onFocus={() => setFocused(square)}
              >
                <span className="sr-only">{describe(square)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p id={describedBy} className="sr-only" aria-live="polite">
        {lastMoveText}
      </p>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
