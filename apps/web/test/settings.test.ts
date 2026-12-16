import { readdirSync, readFileSync } from "node:fs";
import { LESSON_RULES, type PlayerSettings, type ProgressResponse } from "@chess-teacher/contract";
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
import { LESSON_COPY, LESSON_GROUPS, lessonsByRule } from "../src/lib/lesson-rules.ts";
import { hrefOf, type SettingsAreaId } from "../src/lib/router.ts";

const QUEEN = "chess-teacher/opening/early_queen";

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
    expect(navLinks(page("lessons", false, { disabledRules: [] }))).toEqual([
      ["Lessons", hrefOf({ page: "settings", area: "lessons" }), true],
    ]);
  });

  it("list Lessons and Instance to the admin, each leading to its own page", () => {
    expect(navLinks(page("lessons", true, { disabledRules: [] }))).toEqual([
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
  it("has a switch for each lesson, under a heading for its kind, on unless turned off", () => {
    const html = page("lessons", false, { disabledRules: [QUEEN] });
    expect(html).toMatch(/<h1[^>]*>Lessons<\/h1>/);
    expect([...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map(([, text]) => text)).toEqual([
      "Material",
      "Pieces",
      "Opening",
    ]);
    expect(switches(html)).toEqual([
      ["Keep your pieces defended", true],
      ["Take what&#x27;s free", true],
      ["Keep the bishop pair", true],
      ["Develop before you bring the queen out", false],
      ["Move each piece once in the opening", true],
      ["Castle early", true],
    ]);
  });

  it("says what each lesson is about, and how many times the recent games had it", () => {
    const html = page("lessons", false, { disabledRules: [] });
    expect(html).toContain("When your queen comes out before your knights and bishops.");
    expect(html.match(/2 lessons in your recent games/g)).toHaveLength(1);
    expect(html.match(/1 lesson in your recent games/g)).toHaveLength(2);
    expect(html.match(/0 lessons in your recent games/g)).toHaveLength(3);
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
      // The early queen was turned off; the save failed, so it shows on again.
      lastSave.current = { isError: true, variables: { disabledRules: [QUEEN] }, mutate: () => {} };
      const html = page("lessons", false, { disabledRules: [] }, { reloadFailed: true });
      const alerts = [...html.matchAll(/<div[^>]*role="alert"[^>]*>(.*?)<\/div>/gs)].map(([, text = ""]) =>
        text.replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'"),
      );
      expect(alerts).toEqual([
        "Develop before you bring the queen out: your change wasn't saved, so the switch is back as it was. Check your connection and try again.",
      ]);
      expect(switches(html).find(([name]) => name === "Develop before you bring the queen out")?.[1]).toBe(
        true,
      );
    });
  });
});

describe("the lessons a player can turn off", () => {
  const dir = new URL("../../../packs/", import.meta.url);
  const packs = readdirSync(dir)
    .filter((file) => file.endsWith(".yaml"))
    .map((file) => loadPack(readFileSync(new URL(file, dir), "utf8"), { examples: false }));

  it("are the rules of the built-in packs", () => {
    const rules = packs.flatMap((pack) => pack.rules.map((rule) => `${pack.source.pack}/${rule.id}`));
    expect(rules.sort()).toEqual([...LESSON_RULES].sort());
  });

  it("are each listed under exactly one kind", () => {
    expect(LESSON_GROUPS.flatMap((group) => group.rules).sort()).toEqual([...LESSON_RULES].sort());
  });

  it("are each called by the title its lessons have", () => {
    for (const rule of LESSON_RULES) {
      const pack = packs.find((p) => rule.startsWith(`${p.source.pack}/`));
      const source = pack?.rules.find((r) => `${pack.source.pack}/${r.id}` === rule)?.source;
      expect(LESSON_COPY[rule].label()).toBe(source?.text["en-GB"]?.title);
    }
  });
});

describe("counting lessons by rule", () => {
  it("counts each of the app's rules, and nothing else", () => {
    expect(
      lessonsByRule(
        progress([
          { source: "rule", id: "chess-teacher/opening/early_queen", lessons: 2 },
          { source: "rule", id: "chess-teacher/opening/same_piece_twice", lessons: 3 },
          { source: "rule", id: "someone-else/opening/early_queen", lessons: 7 },
          { source: "diagnosis", id: "lost_time", lessons: 4 },
        ]),
      ),
    ).toEqual({
      "chess-teacher/material/hanging_piece": 0,
      "chess-teacher/material/missed_free_piece": 0,
      "chess-teacher/pieces/bishop_pair_given_up": 0,
      "chess-teacher/opening/early_queen": 2,
      "chess-teacher/opening/same_piece_twice": 3,
      "chess-teacher/opening/castling_delayed": 0,
    });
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
        : Promise.resolve(Response.json({ disabledRules: [] }));
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const shown = () => queryClient.getQueryData(playerSettingsQuery.queryKey);

  it("shows the change at once, and keeps it once saved", async () => {
    queryClient.setQueryData(playerSettingsQuery.queryKey, { disabledRules: [] });
    const saving = runMutation(savePlayerSettingsMutation, { disabledRules: [QUEEN] });
    await vi.waitFor(() => expect(sent).toEqual([{ disabledRules: [QUEEN] }]));
    expect(shown()).toEqual({ disabledRules: [QUEEN] });
    answer(Response.json({ disabledRules: [QUEEN] }));
    await saving;
    expect(shown()).toEqual({ disabledRules: [QUEEN] });
  });

  it("puts it back as it was when the save fails", async () => {
    queryClient.setQueryData(playerSettingsQuery.queryKey, { disabledRules: [] });
    const saving = runMutation(savePlayerSettingsMutation, { disabledRules: [QUEEN] });
    await vi.waitFor(() => expect(shown()).toEqual({ disabledRules: [QUEEN] }));
    answer(Response.json({ error: "internal" }, { status: 500 }));
    await expect(saving).rejects.toThrow();
    expect(shown()).toEqual({ disabledRules: [] });
  });
});
