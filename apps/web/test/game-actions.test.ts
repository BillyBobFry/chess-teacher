import type { GameRecord } from "@chess-teacher/contract";
import { newSession, parsePgn } from "@chess-teacher/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type * as Rac from "react-aria-components";
import { describe, expect, it, vi } from "vitest";
import { contractState } from "../src/api/client.ts";
import { deleteGameMutation, queryClient } from "../src/api/queries.ts";
import { GameActions } from "../src/components/GameActions.tsx";
import { ActionList, ActionListItem } from "../src/ui/ActionList.tsx";
import { answerDeleteConfirm, copyGamePgn, downloadGamePgn } from "../src/lib/game-actions.ts";
import { SCHOLARS } from "./scholars.ts";

// The web tests have no DOM: a menu renders where it is, open, rather than in an overlay,
// which the server renderer leaves out.
vi.mock("react-aria-components", async (importOriginal) => {
  const rac = await importOriginal<typeof Rac>();
  const Inline = ({ children }: { children?: unknown }) => children;
  return {
    ...rac,
    Popover: Inline,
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

const actions = (props: Partial<Parameters<typeof GameActions>[0]> = {}) =>
  createElement(
    QueryClientProvider,
    { client: queryClient },
    createElement(GameActions, {
      gameId: ID,
      finished: true,
      label: "Actions for the game on 2 Nov 2026, 18:30",
      toast: () => {},
      onDeleted: () => {},
      ...props,
    }),
  );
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
    expect(items(menu({ finished: false }))).toEqual(["Download PGN", "Copy PGN"]);
  });

  it("sits at the end of a list's row, hidden by opacity where there is hover until the row is hovered or focused or the menu is open, and always shown on touch", () => {
    const html = renderToStaticMarkup(
      createElement(ActionList, {
        label: "Finished games",
        children: createElement(ActionListItem, {
          id: ID,
          href: `/games/${ID}`,
          textValue: "2 Nov 2026",
          actions: actions(),
          children: "2 Nov 2026",
        }),
      }),
    );
    const wrapper = html.match(/<div class="(flex shrink-0[^"]*)"/)?.[1];
    const fine = "[@media(hover:hover)_and_(pointer:fine)]";
    expect(wrapper?.split(" ")).toEqual(
      expect.arrayContaining([
        `${fine}:opacity-0`,
        `${fine}:group-data-hovered:opacity-100`,
        `${fine}:group-focus-within:opacity-100`,
        `${fine}:has-aria-expanded:opacity-100`,
      ]),
    );
    // Never taken out of the page: keyboard focus and screen readers reach it.
    expect(wrapper).not.toMatch(/hidden|invisible|display/);
  });
});

describe("copying a game's PGN", () => {
  const deps = (writeText: (text: string) => Promise<void>, load = () => Promise.resolve(record())) => ({
    load: vi.fn(load),
    site: "https://chess.example",
    toast: vi.fn(),
    clipboard: { writeText: vi.fn(writeText) },
  });

  it("copies the game, as PGN that reads back as its moves, and says so", async () => {
    const d = deps(() => Promise.resolve());
    await copyGamePgn(ID, d);
    expect(d.load).toHaveBeenCalledWith(ID);
    const [text] = d.clipboard.writeText.mock.calls[0] ?? [];
    const parsed = parsePgn(text ?? "");
    expect(parsed.kind === "games" && parsed.games[0]).toMatchObject({ ok: true, moves: SCHOLARS });
    expect(text).toContain('[Opening "Italian Game"]');
    expect(d.toast).toHaveBeenCalledWith("PGN copied.", "success");
  });

  it("says when the clipboard refuses it", async () => {
    const d = deps(() => Promise.reject(new Error("denied")));
    await copyGamePgn(ID, d);
    expect(d.toast).toHaveBeenCalledWith(
      "The PGN couldn't be copied. Try again, or download it instead.",
      "critical",
    );
  });

  it("says when the game doesn't load, and copies nothing", async () => {
    const d = deps(
      () => Promise.resolve(),
      () => Promise.reject(new Error("offline")),
    );
    await copyGamePgn(ID, d);
    expect(d.clipboard.writeText).not.toHaveBeenCalled();
    expect(d.toast).toHaveBeenCalledWith(
      expect.stringMatching(/^The game's PGN couldn't be made/),
      "critical",
    );
  });
});

describe("downloading a game's PGN", () => {
  it("saves it in a file named for its day and opponent", async () => {
    const save = vi.fn();
    const toast = vi.fn();
    await downloadGamePgn(ID, {
      load: () => Promise.resolve(record()),
      site: "https://chess.example",
      toast,
      save,
    });
    expect(save).toHaveBeenCalledWith({
      name: "chess-teacher-2026-11-02-vs-opponent.pgn",
      text: expect.stringContaining("1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0"),
    });
    expect(toast).not.toHaveBeenCalled();
  });

  it("names an imported game's file for the day it was played", async () => {
    const save = vi.fn();
    const load = () => Promise.resolve(record({ source: "lichess", playedAt: "2025-03-04T00:00:00.000Z" }));
    await downloadGamePgn(ID, { load, site: "https://chess.example", toast: vi.fn(), save });
    expect(save.mock.calls[0]?.[0].name).toBe("chess-teacher-2025-03-04-vs-opponent.pgn");
  });
});

describe("confirming a game's deletion", () => {
  const deps = (remove: (id: string) => Promise<unknown>) => ({
    remove: vi.fn(remove),
    toast: vi.fn(),
    onDeleted: vi.fn(),
  });

  it("deletes nothing when the player keeps the game", async () => {
    const d = deps(() => Promise.resolve());
    expect(await answerDeleteConfirm(false, ID, d)).toBe("kept");
    expect(d.remove).not.toHaveBeenCalled();
  });

  it("deletes the game when confirmed, says so, and leaves it", async () => {
    const d = deps(() => Promise.resolve());
    expect(await answerDeleteConfirm(true, ID, d)).toBe("deleted");
    expect(d.remove).toHaveBeenCalledWith(ID);
    expect(d.toast).toHaveBeenCalledWith("Game deleted.", "success");
    expect(d.onDeleted).toHaveBeenCalled();
  });

  it("says when the game couldn't be deleted, and stays, so the player can try again", async () => {
    const d = deps(() => Promise.reject(new Error("offline")));
    expect(await answerDeleteConfirm(true, ID, d)).toBe("failed");
    expect(d.toast).toHaveBeenCalledWith(
      "The game couldn't be deleted. Check your connection and try again.",
      "critical",
    );
    expect(d.onDeleted).not.toHaveBeenCalled();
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
