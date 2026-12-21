import type { GameRecord } from "@chess-teacher/contract";
import { loadOpeningBook, newSession, parsePgn, resign } from "@chess-teacher/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type * as Rac from "react-aria-components";
import { describe, expect, it, vi } from "vitest";
import { contractState, sessionState } from "../src/api/client.ts";
import { deleteGameMutation, queryClient } from "../src/api/queries.ts";
import { DeleteGameDialog, FinishedGameActions, GameActions } from "../src/components/GameActions.tsx";
import { ConfirmDialog } from "../src/ui/Dialog.tsx";
import { answerDeleteConfirm, copyGamePgn, downloadGamePgn } from "../src/lib/game-actions.ts";
import { finishedGameEnd, gamePgn, playedGamePgn, type PgnFile } from "../src/lib/game-pgn.ts";
import { gameDate } from "../src/lib/result.ts";
import { SCHOLARS } from "./scholars.ts";

// The web tests have no DOM: a menu or a dialog renders where it is, open, rather than in an
// overlay, which the server renderer leaves out.
vi.mock("react-aria-components", async (importOriginal) => {
  const rac = await importOriginal<typeof Rac>();
  const Inline = ({ children }: { children?: unknown }) => children;
  return {
    ...rac,
    Popover: Inline,
    ModalOverlay: Inline,
    Modal: Inline,
    MenuTrigger: (props: Parameters<typeof rac.MenuTrigger>[0]) =>
      createElement(rac.MenuTrigger, { ...props, defaultOpen: true }),
  };
});

const ID = "6b1f6f4e-1c5c-4a51-9d55-0a2b8f6b2c11";

const record = (fields: Partial<GameRecord> = {}): GameRecord => ({
  id: ID,
  source: "played",
  externalId: null,
  state: contractState({ ...newSession({ userColour: "w" }), moves: SCHOLARS }),
  stateVersion: 3,
  opponentRating: 1200,
  reveal: null,
  finished: true,
  createdAt: "2026-11-02T18:00:00.000Z",
  updatedAt: "2026-11-02T18:30:00.000Z",
  playedAt: null,
  playedTimeKnown: false,
  opening: "Italian Game",
  ...fields,
});

/** The game as its page has it loaded, which its PGN is made from. */
const loaded = (fields: Partial<GameRecord> = {}) => {
  const r = record(fields);
  return { ...r, state: sessionState(r) };
};

const pgnOf = (fields: Partial<GameRecord> = {}) =>
  Promise.resolve(gamePgn(loaded(fields), "https://chess.example"));

const actions = (props: Partial<Parameters<typeof GameActions>[0]> = {}) =>
  createElement(GameActions, {
    label: "Actions for the game on 2 Nov 2026, 18:30",
    place: "row",
    pgn: () => pgnOf(),
    toast: () => {},
    onRequestDelete: () => {},
    ...props,
  });
const menu = (props: Partial<Parameters<typeof GameActions>[0]> = {}) => renderToStaticMarkup(actions(props));

const items = (html: string) =>
  [...html.matchAll(/role="menuitem"[^>]*>(.*?)<\/div>/g)].map(([, text]) => text?.replace(/<[^>]+>/g, ""));

describe("a game's actions menu", () => {
  it("offers downloading and copying its PGN, then deleting it, last and set apart", () => {
    const html = menu();
    expect(items(html)).toEqual(["Download PGN", "Copy PGN", "Delete game"]);
    expect(html).toMatch(/aria-label="Actions for the game on 2 Nov 2026, 18:30"/);
    expect(html).toMatch(/role="separator"/);
    expect(html).toMatch(/class="[^"]*text-critical[^"]*"[^>]*role="menuitem"[^>]*>Delete game/);
  });

  it("doesn't offer deleting a game still being played", () => {
    expect(items(menu({ onRequestDelete: null }))).toEqual(["Download PGN", "Copy PGN"]);
  });
});

describe("the actions of a game just finished, on the screen it ended on", () => {
  /** 1. e4 e5 2. Bc4 Nc6, and the player, White, resigns. */
  const resigned = () => ({
    id: "g1",
    state: resign({ ...newSession({ userColour: "w" }), moves: SCHOLARS.slice(0, 4) }),
    opponentRating: 1350,
  });

  it("offers downloading and copying its PGN, and not deleting it", () => {
    const html = renderToStaticMarkup(
      createElement(FinishedGameActions, {
        game: resigned(),
        finishedAt: new Date(2026, 11, 21, 23, 10),
        toast: () => {},
      }),
    );
    expect(items(html)).toEqual(["Download PGN", "Copy PGN"]);
    expect(html).toMatch(/aria-label="Actions for this game"/);
    expect(html).not.toMatch(/role="separator"/);
  });

  it("writes its PGN from the game as played here, resigned, without waiting for it to be saved", async () => {
    const book = await loadOpeningBook();
    const file = playedGamePgn(resigned(), book, new Date(2026, 11, 21, 23, 10), "https://chess.example");
    expect(file.name).toBe("chess-teacher-2026-12-21-vs-opponent.pgn");
    expect(file.text).toContain('[Date "2026.12.21"]');
    expect(file.text).toContain('[White "You"]');
    expect(file.text).toContain('[Result "0-1"]');
    expect(file.text).toContain('[BlackElo "1350"]');
    expect(file.text).toMatch(/\[Opening "[^"]+"\]/);
    expect(file.text).toContain("1. e4 e5 2. Bc4 Nc6 0-1");
    const parsed = parsePgn(file.text);
    expect(parsed.kind === "games" && parsed.games[0]).toMatchObject({
      ok: true,
      moves: SCHOLARS.slice(0, 4),
    });
  });

  it("dates its PGN the day it ended, not the day it is downloaded", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 22, 0, 5) });
    try {
      // Ended at 23:10 on 21 December on the player's clock, and downloaded after midnight.
      const file = playedGamePgn(resigned(), null, new Date(2026, 11, 21, 23, 10), "https://chess.example");
      expect(file.name).toBe("chess-teacher-2026-12-21-vs-opponent.pgn");
      expect(file.text).toContain('[Date "2026.12.21"]');
    } finally {
      vi.useRealTimers();
    }
  });

  it("is dated by the server's save that ended it once that is loaded, else by when it ended here", () => {
    const ended = new Date(2026, 11, 21, 23, 10);
    const saved = new Date(2026, 11, 21, 23, 10, 2);
    expect(finishedGameEnd({ finished: true, updatedAt: saved.toISOString() }, ended)).toEqual(saved);
    expect(finishedGameEnd(undefined, ended)).toEqual(ended);
    // Loaded while it was still being played.
    expect(finishedGameEnd({ finished: false, updatedAt: saved.toISOString() }, ended)).toEqual(ended);
    // Loaded when it ended before, and was taken back to a lesson and played on.
    const before = new Date(2026, 11, 21, 22, 40).toISOString();
    expect(finishedGameEnd({ finished: true, updatedAt: before }, ended)).toEqual(ended);
  });

  it("leaves the opening out when the opening book couldn't load", () => {
    const file = playedGamePgn(resigned(), null, new Date(2026, 11, 21), "https://chess.example");
    expect(file.text).not.toContain("[Opening ");
    expect(file.text).toContain('[Result "0-1"]');
  });
});

describe("copying a game's PGN", () => {
  /** A clipboard that keeps what it is given, or refuses it. With no `ClipboardItem` if `item` is false. */
  const deps = ({ refuse = false, item = true } = {}) => {
    const copied: Promise<string>[] = [];
    const take = (text: Promise<string>) => {
      copied.push(text);
      return text.then(() => (refuse ? Promise.reject(new Error("denied")) : undefined));
    };
    class FakeItem {
      readonly text: Promise<string>;
      constructor(items: Record<string, string | Blob | PromiseLike<string | Blob>>) {
        this.text = Promise.resolve(items["text/plain"]).then((b) =>
          typeof b === "string" ? b : (b?.text() ?? ""),
        );
      }
    }
    return {
      copied,
      toast: vi.fn(),
      ClipboardItem: item ? (FakeItem as unknown as typeof ClipboardItem) : null,
      clipboard: {
        write: vi.fn((written: ClipboardItem[]) => {
          const [first] = written as unknown as FakeItem[];
          return take(first?.text ?? Promise.resolve(""));
        }),
        writeText: vi.fn((text: string) => take(Promise.resolve(text))),
      },
    };
  };

  it("writes the clipboard while the press is handled, before the PGN is made, as Safari asks", async () => {
    const d = deps();
    let make: (file: PgnFile) => void = () => {};
    const copying = copyGamePgn(new Promise((resolve) => (make = resolve)), d);
    expect(d.clipboard.write).toHaveBeenCalledOnce();
    make(await pgnOf());
    await copying;
    const text = (await d.copied[0]) ?? "";
    const parsed = parsePgn(text);
    expect(parsed.kind === "games" && parsed.games[0]).toMatchObject({ ok: true, moves: SCHOLARS });
    expect(text).toContain('[Opening "Italian Game"]');
    expect(d.toast).toHaveBeenCalledWith("PGN copied.", "success");
  });

  it("writes it as text where the browser has no ClipboardItem", async () => {
    const d = deps({ item: false });
    await copyGamePgn(pgnOf(), d);
    expect(d.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining("4. Qxf7# 1-0"));
    expect(d.toast).toHaveBeenCalledWith("PGN copied.", "success");
  });

  it("says when the clipboard refuses it", async () => {
    const d = deps({ refuse: true });
    await copyGamePgn(pgnOf(), d);
    expect(d.toast).toHaveBeenCalledExactlyOnceWith(
      "The PGN couldn't be copied. Try again, or download it instead.",
      "critical",
    );
  });

  it("says it couldn't be copied where there is no clipboard (not a secure context), or writing it throws at once", async () => {
    const throwing = deps();
    throwing.clipboard.write.mockImplementation(() => {
      throw new Error("not allowed");
    });
    for (const d of [{ ...deps(), clipboard: undefined }, throwing]) {
      await copyGamePgn(pgnOf(), d);
      expect(d.toast).toHaveBeenCalledExactlyOnceWith(
        "The PGN couldn't be copied. Try again, or download it instead.",
        "critical",
      );
    }
  });

  it("says, once, when the game doesn't load", async () => {
    const d = deps();
    await copyGamePgn(Promise.reject(new Error("offline")), d);
    expect(d.toast).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^The game's PGN couldn't be made/),
      "critical",
    );
  });
});

describe("downloading a game's PGN", () => {
  it("saves it in a file named for its day and opponent", async () => {
    const save = vi.fn();
    const toast = vi.fn();
    await downloadGamePgn(pgnOf(), { toast, save });
    expect(save).toHaveBeenCalledWith({
      name: "chess-teacher-2026-11-02-vs-opponent.pgn",
      text: expect.stringContaining("1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0"),
    });
    expect(toast).not.toHaveBeenCalled();
  });

  it("names an imported game's file for the day it was played", async () => {
    const save = vi.fn();
    const file = pgnOf({ source: "lichess", playedAt: "2025-03-04T00:00:00.000Z" });
    await downloadGamePgn(file, { toast: vi.fn(), save });
    expect(save.mock.calls[0]?.[0].name).toBe("chess-teacher-2025-03-04-vs-opponent.pgn");
  });

  it("says when the game doesn't load, and saves nothing", async () => {
    const save = vi.fn();
    const toast = vi.fn();
    await downloadGamePgn(Promise.reject(new Error("offline")), { toast, save });
    expect(save).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^The game's PGN couldn't be made/), "critical");
  });

  it("dates a game played late in the evening on the player's day, as its row in the list does", () => {
    const zone = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      // 22:30 on 2 November in New York, already the 3rd in UTC.
      const game = loaded({ updatedAt: "2026-11-03T03:30:00.000Z" });
      expect(gameDate(game, "en-GB")).toBe("2 Nov 2026, 22:30");
      const file = gamePgn(game, "https://chess.example");
      expect(file.text).toContain('[Date "2026.11.02"]');
      expect(file.name).toBe("chess-teacher-2026-11-02-vs-opponent.pgn");
    } finally {
      process.env.TZ = zone;
    }
  });
});

describe("confirming a game's deletion", () => {
  const deps = (remove: (id: string) => Promise<unknown>) => ({
    remove: vi.fn(remove),
    toast: vi.fn(),
    onDeleted: vi.fn(),
  });
  const dialog = (error: string | null) =>
    renderToStaticMarkup(
      createElement(ConfirmDialog, {
        open: true,
        title: "Delete the game on 2 Nov 2026, 18:30?",
        body: "Its lessons and practice items are deleted with it.",
        confirmLabel: "Delete game",
        cancelLabel: "Keep game",
        pending: false,
        error,
        onClose: () => {},
      }),
    );

  it("names the game in its question, by the date its row shows", () => {
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(DeleteGameDialog, {
          game: { id: ID, date: "2 Nov 2026, 18:30" },
          toast: () => {},
          onClose: () => {},
          onDeleted: () => {},
        }),
      ),
    );
    expect(html).toMatch(/role="alertdialog"/);
    expect(html).toContain("Delete the game on 2 Nov 2026, 18:30?");
  });

  it("deletes nothing when the player keeps the game", async () => {
    const d = deps(() => Promise.resolve());
    expect(await answerDeleteConfirm(false, ID, d)).toBe("kept");
    expect(d.remove).not.toHaveBeenCalled();
  });

  it("deletes the game when confirmed, leaves it, then says so", async () => {
    const d = deps(() => Promise.resolve());
    expect(await answerDeleteConfirm(true, ID, d)).toBe("deleted");
    expect(d.remove).toHaveBeenCalledWith(ID);
    expect(d.toast).toHaveBeenCalledWith("Game deleted.", "success");
    expect(d.onDeleted).toHaveBeenCalled();
    // Said once its page has gone, so nothing shows the deleted game while the news re-renders.
    expect(d.onDeleted.mock.invocationCallOrder[0]).toBeLessThan(d.toast.mock.invocationCallOrder[0] ?? 0);
  });

  it("says in the question, read out above its buttons, when the game couldn't be deleted, so the player can try again", async () => {
    const d = deps(() => Promise.reject(new Error("offline")));
    const answer = await answerDeleteConfirm(true, ID, d);
    const error = "The game couldn't be deleted. Check your connection and try again.";
    expect(answer).toEqual({ error });
    expect(d.toast).not.toHaveBeenCalled();
    expect(d.onDeleted).not.toHaveBeenCalled();

    const html = dialog(error);
    expect(html).toMatch(
      /role="alert"[^>]*>The game couldn&#x27;t be deleted\. Check your connection and try again\.</,
    );
    expect(html.indexOf('role="alert"')).toBeLessThan(html.indexOf("Keep game"));
    expect(dialog(null)).not.toMatch(/role="alert"/);
  });

  it("takes a deleted game's row out of every list of games at once", () => {
    const invalidate = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    const row = (id: string) => ({ id });
    queryClient.setQueryData(["games", { status: "finished" }], [row(ID), row("other")]);
    queryClient.setQueryData(["games", { status: "finished", outcome: "won" }], [row(ID)]);
    deleteGameMutation.onSuccess(undefined, ID);
    expect(queryClient.getQueryData(["games", { status: "finished" }])).toEqual([row("other")]);
    expect(queryClient.getQueryData(["games", { status: "finished", outcome: "won" }])).toEqual([]);
    queryClient.clear();
    invalidate.mockRestore();
  });

  it("reads again what a deleted game counted towards: the lists of games, the openings, progress, practice and the account", () => {
    const invalidate = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    deleteGameMutation.onSuccess(undefined, ID);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(
      expect.arrayContaining([
        ["games", { status: "finished" }],
        ["games", { status: "active" }],
        ["games", "openings"],
        ["progress"],
        ["practice"],
        ["me"],
      ]),
    );
    invalidate.mockRestore();
  });
});
