import { readdirSync, readFileSync } from "node:fs";
import { LESSON_PACKS, type PlayerSettings, type ProgressResponse } from "@chess-teacher/contract";
import { loadPack } from "@chess-teacher/pack";
import type * as ReactQuery from "@tanstack/react-query";
import { QueryClientProvider, type UseMutationResult } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  instanceSettingsQuery,
  playerSettingsQuery,
  progressQuery,
  queryClient,
  runMutation,
  savePlayerSettingsMutation,
} from "../src/api/queries.ts";
import { SETTINGS_AREAS, SettingsPage } from "../src/components/Settings.tsx";
import { lessonsByPack } from "../src/lib/lesson-packs.ts";
import { hrefOf, type SettingsAreaId } from "../src/lib/router.ts";

const OPENING = "chess-teacher/opening";

/**
 * A save as the Lessons area last saw it, when a test sets one: a page rendered here can't run
 * a save itself and still show what came of it.
 */
const lastSave = vi.hoisted(() => ({ current: null as Partial<UseMutationResult> | null }));
vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof ReactQuery>();
  return {
    ...actual,
    useMutation: (...args: Parameters<typeof actual.useMutation>) =>
      lastSave.current ?? actual.useMutation(...args),
  };
});

const progress = (principles: { source: "rule" | "diagnosis"; id: string; lessons: number }[]) =>
  ({
    games: 3,
    lessons: principles.reduce((n, p) => n + p.lessons, 0),
    principles: principles.map((p) => ({
      ...p,
      foundYourself: 0,
      revealed: 0,
      fixed: 0,
      recentGames: 1,
    })),
    trend: { games: [] },
  }) satisfies ProgressResponse;

function page(
  area: SettingsAreaId,
  isAdmin: boolean | null,
  settings?: PlayerSettings,
  { reloadFailed = false } = {},
) {
  queryClient.clear();
  if (settings) queryClient.setQueryData(playerSettingsQuery.queryKey, settings);
  if (reloadFailed) {
    // Read once, then failed to read again: what was read is still shown.
    queryClient.setQueryDefaults(playerSettingsQuery.queryKey, { staleTime: Infinity });
    queryClient
      .getQueryCache()
      .find({ queryKey: playerSettingsQuery.queryKey })
      ?.setState({ status: "error", error: new Error("offline"), fetchStatus: "idle" });
  }
  queryClient.setQueryData(
    progressQuery.queryKey,
    progress([
      { source: "rule", id: "chess-teacher/opening/early_queen", lessons: 2 },
      { source: "rule", id: "chess-teacher/opening/castling_delayed", lessons: 1 },
      { source: "rule", id: "chess-teacher/material/hanging_piece", lessons: 1 },
      { source: "diagnosis", id: "lost_time", lessons: 4 },
    ]),
  );
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(SettingsPage, { area, isAdmin, toast: () => {}, onBack: () => {} }),
    ),
  );
}

/** The settings' nav links, as `[name, href, current]`. */
const navLinks = (html: string) => {
  const nav = /<nav[^>]*aria-label="Settings"[^>]*>(.*?)<\/nav>/s.exec(html)?.[1] ?? "";
  return [...nav.matchAll(/<a([^>]*)>(.*?)<\/a>/gs)].map(([, attrs = "", inner = ""]) => [
    inner.replace(/<[^>]+>/g, ""),
    /href="([^"]*)"/.exec(attrs)?.[1],
    attrs.includes('aria-current="page"'),
  ]);
};

/** Each switch on the page, as `[its label, whether it is on]`. */
const switches = (html: string) =>
  [...html.matchAll(/<label[^>]*>(?:(?!<\/label>).)*?<input([^>]*role="switch"[^>]*)>(.*?)<\/label>/gs)].map(
    ([, input = "", rest = ""]) => [rest.replace(/<[^>]+>/g, "").trim(), /\schecked(=""|\s|$)/.test(input)],
  );

describe("the settings' areas", () => {
  it("are Lessons for every player, then Instance for the admin", () => {
    expect(SETTINGS_AREAS.map((a) => [a.id, a.adminOnly])).toEqual([
      ["lessons", false],
      ["instance", true],
    ]);
  });

  it("list Lessons alone to a player who isn't the admin, marked as the area shown", () => {
    expect(navLinks(page("lessons", false, { disabledPacks: [] }))).toEqual([
      ["Lessons", hrefOf({ page: "settings", area: "lessons" }), true],
    ]);
  });

  it("list Lessons and Instance to the admin, each leading to its own page", () => {
    expect(navLinks(page("lessons", true, { disabledPacks: [] }))).toEqual([
      ["Lessons", "/settings/lessons", true],
      ["Instance", "/settings/instance", false],
    ]);
  });

  it("show the instance's settings to the admin, under their own heading", () => {
    queryClient.setQueryData(instanceSettingsQuery.queryKey, undefined);
    const html = page("instance", true);
    expect(navLinks(html).find(([name]) => name === "Instance")?.[2]).toBe(true);
    expect(html).toMatch(/<h1[^>]*>Instance settings<\/h1>/);
  });

  it("refuse the instance's settings to a player who isn't the admin, as the page always did", () => {
    const html = page("instance", false);
    expect(html).toContain("Only the instance admin can change these settings.");
    expect(navLinks(html).map(([name]) => name)).toEqual(["Lessons"]);
  });
});

describe("the Lessons area", () => {
  it("has a switch for each kind of lesson, on unless turned off", () => {
    const html = page("lessons", false, { disabledPacks: [OPENING] });
    expect(html).toMatch(/<h1[^>]*>Lessons<\/h1>/);
    expect(switches(html)).toEqual([
      ["Material lessons", true],
      ["Piece lessons", true],
      ["Opening lessons", false],
    ]);
  });

  it("says what each kind teaches, and how many lessons of it the recent games had", () => {
    const html = page("lessons", false, { disabledPacks: [] });
    expect(html).toContain("Keeping your pieces defended, and taking pieces left undefended.");
    expect(html).toContain("3 lessons in your recent games");
    expect(html).toContain("1 lesson in your recent games");
    expect(html).toContain("0 lessons in your recent games");
  });

  it("shows no switch until the settings are read, so none can show the wrong state", () => {
    expect(switches(page("lessons", false))).toEqual([]);
  });

  describe("when a change wasn't saved", () => {
    afterEach(() => {
      lastSave.current = null;
      queryClient.setQueryDefaults(playerSettingsQuery.queryKey, {});
    });

    it("says which switch, now back as it was, and not that the settings couldn't be read", () => {
      // Opening was turned off; the save failed, so it shows on again.
      lastSave.current = { isError: true, variables: { disabledPacks: [OPENING] }, mutate: () => {} };
      const html = page("lessons", false, { disabledPacks: [] }, { reloadFailed: true });
      const alerts = [...html.matchAll(/<div[^>]*role="alert"[^>]*>(.*?)<\/div>/gs)].map(([, text = ""]) =>
        text.replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'"),
      );
      expect(alerts).toEqual([
        "Opening lessons: your change wasn't saved, so the switch is back as it was. Check your connection and try again.",
      ]);
      expect(switches(html).find(([name]) => name === "Opening lessons")?.[1]).toBe(true);
    });
  });
});

describe("the kinds of lesson a player can turn off", () => {
  it("are the built-in packs that have rules", () => {
    const dir = new URL("../../../packs/", import.meta.url);
    const withRules = readdirSync(dir)
      .filter((file) => file.endsWith(".yaml"))
      .map((file) => loadPack(readFileSync(new URL(file, dir), "utf8"), { examples: false }))
      .filter((pack) => pack.rules.length > 0)
      .map((pack) => pack.source.pack);
    expect(withRules.sort()).toEqual([...LESSON_PACKS].sort());
  });
});

describe("counting lessons by pack", () => {
  it("adds up each pack's rules, and nothing else", () => {
    expect(
      lessonsByPack(
        progress([
          { source: "rule", id: "chess-teacher/opening/early_queen", lessons: 2 },
          { source: "rule", id: "chess-teacher/opening/same_piece_twice", lessons: 3 },
          { source: "rule", id: "someone-else/opening/early_queen", lessons: 7 },
          { source: "diagnosis", id: "lost_time", lessons: 4 },
        ]),
      ),
    ).toEqual({ "chess-teacher/material": 0, "chess-teacher/pieces": 0, "chess-teacher/opening": 5 });
  });
});

describe("saving the settings", () => {
  let answer: (res: Response) => void;
  const sent: unknown[] = [];

  beforeEach(() => {
    queryClient.clear();
    sent.length = 0;
    vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
      if (init.method === "PUT") sent.push(JSON.parse(String(init.body)));
      return url === "/api/me/settings" && init.method === "PUT"
        ? new Promise<Response>((resolve) => (answer = resolve))
        : Promise.resolve(Response.json({ disabledPacks: [] }));
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const shown = () => queryClient.getQueryData(playerSettingsQuery.queryKey);

  it("shows the change at once, and keeps it once saved", async () => {
    queryClient.setQueryData(playerSettingsQuery.queryKey, { disabledPacks: [] });
    const saving = runMutation(savePlayerSettingsMutation, { disabledPacks: [OPENING] });
    await vi.waitFor(() => expect(sent).toEqual([{ disabledPacks: [OPENING] }]));
    expect(shown()).toEqual({ disabledPacks: [OPENING] });
    answer(Response.json({ disabledPacks: [OPENING] }));
    await saving;
    expect(shown()).toEqual({ disabledPacks: [OPENING] });
  });

  it("puts it back as it was when the save fails", async () => {
    queryClient.setQueryData(playerSettingsQuery.queryKey, { disabledPacks: [] });
    const saving = runMutation(savePlayerSettingsMutation, { disabledPacks: [OPENING] });
    await vi.waitFor(() => expect(shown()).toEqual({ disabledPacks: [OPENING] }));
    answer(Response.json({ error: "internal" }, { status: 500 }));
    await expect(saving).rejects.toThrow();
    expect(shown()).toEqual({ disabledPacks: [] });
  });
});
