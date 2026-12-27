import { readdirSync, readFileSync } from "node:fs";
import {
  LESSON_CONCEPTS,
  LESSON_IDS,
  LESSON_RULES,
  type PlayerSettings,
  type ProgressResponse,
} from "@chess-teacher/contract";
import { CONCEPT_FAMILIES } from "@chess-teacher/core";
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
import { LESSON_GROUPS, lessonCount } from "../src/lib/lesson-list.ts";
import { principleCopy } from "../src/lib/principles.ts";
import type * as SwitchModule from "../src/ui/Switch.tsx";
import { hrefOf, type SettingsAreaId } from "../src/lib/router.ts";

const QUEEN = "chess-teacher/opening/early_queen";
const HANGING = "chess-teacher/material/hanging_piece";

/**
 * A save as the Lessons area last saw it, when a test sets one: a page rendered here can't run
 * a save itself and still show what came of it.
 */
const lastSave = vi.hoisted(() => ({ current: null as Partial<UseMutationResult> | null }));
/** Each switch the last page rendered, by its label: pressing it as a player would, to on or off. */
const pressed = vi.hoisted(() => new Map<string, (on: boolean) => void>());
vi.mock("../src/ui/Switch.tsx", async (importOriginal) => {
  const actual = await importOriginal<typeof SwitchModule>();
  return {
    ...actual,
    Switch: (props: Parameters<typeof actual.Switch>[0]) => {
      if (typeof props.children === "string") pressed.set(props.children, props.onChange);
      return createElement(actual.Switch, props);
    },
  };
});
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
    progressQuery().queryKey,
    progress([
      { source: "rule", id: "chess-teacher/opening/early_queen", lessons: 2 },
      { source: "rule", id: "chess-teacher/opening/castling_delayed", lessons: 1 },
      { source: "rule", id: "chess-teacher/material/hanging_piece", lessons: 1 },
      { source: "diagnosis", id: "hanging_piece", lessons: 2 },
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
    expect(navLinks(page("lessons", false, { disabledLessons: [] }))).toEqual([
      ["Lessons", hrefOf({ page: "settings", area: "lessons" }), true],
    ]);
  });

  it("list Lessons and Instance to the admin, each leading to its own page", () => {
    expect(navLinks(page("lessons", true, { disabledLessons: [] }))).toEqual([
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
    const html = page("lessons", false, { disabledLessons: [QUEEN, "fork", "pin"] });
    expect(html).toMatch(/<h1[^>]*>Lessons<\/h1>/);
    expect([...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map(([, text]) => text)).toEqual([
      "Material",
      "Tactics",
      "Threats",
      "King safety",
      "Time",
      "Opening",
      "Pawns",
      "Pieces",
      "Trades and endgames",
    ]);
    const shown = switches(html);
    expect(shown).toHaveLength(41);
    expect(shown.filter(([, on]) => !on)).toEqual([
      ["Watch for forks", false],
      ["Use and avoid pins", false],
      ["Develop before you bring the queen out", false],
    ]);
    expect(shown.slice(0, 4)).toEqual([
      ["Keep your pieces defended", true],
      ["Count attackers and defenders", true],
      ["Take what&#x27;s left undefended", true],
      ["Take what&#x27;s free", true],
    ]);
  });

  it("has one switch for a lesson diagnosis and a rule both teach under one title, on only while both are", () => {
    const named = (html: string) => switches(html).filter(([name]) => name === "Keep your pieces defended");
    expect(named(page("lessons", false, { disabledLessons: [] }))).toEqual([
      ["Keep your pieces defended", true],
    ]);
    // Either one off, and the switch shows what the player chose: that lesson off.
    const offs: PlayerSettings["disabledLessons"][] = [
      [HANGING],
      ["hanging_piece"],
      [HANGING, "hanging_piece"],
    ];
    for (const disabledLessons of offs)
      expect(named(page("lessons", false, { disabledLessons })), String(disabledLessons)).toEqual([
        ["Keep your pieces defended", false],
      ]);
  });

  describe("when a switch is pressed", () => {
    afterEach(() => {
      lastSave.current = null;
      pressed.clear();
    });

    /** What pressing the switch named `name` to `on` saves, from `disabledLessons`. */
    function saved(name: string, on: boolean, disabledLessons: PlayerSettings["disabledLessons"]) {
      const mutate = vi.fn();
      lastSave.current = { isError: false, mutate };
      page("lessons", false, { disabledLessons });
      const press = pressed.get(name);
      if (!press) throw new Error(`no switch named ${name}`);
      press(on);
      return mutate.mock.calls.map(([variables]: unknown[]) => variables);
    }

    it("turns off both lessons of a shared switch, and nothing else", () => {
      expect(saved("Keep your pieces defended", false, [QUEEN])).toEqual([
        { disabledLessons: [QUEEN, "hanging_piece", HANGING] },
      ]);
    });

    it("turns a shared switch on with both its lessons, though only one was off, and nothing else", () => {
      expect(saved("Keep your pieces defended", true, [QUEEN, HANGING, "fork"])).toEqual([
        { disabledLessons: [QUEEN, "fork"] },
      ]);
    });
  });

  it("says what each lesson is about, and how many times the recent games had it", () => {
    const html = page("lessons", false, { disabledLessons: [] });
    expect(html).toContain("When your queen comes out before your knights and bishops.");
    expect(html).toContain("When a piece gets chased away or moves twice, and you lose time.");
    expect(html.match(/4 lessons in your recent games/g)).toHaveLength(1);
    expect(html.match(/2 lessons in your recent games/g)).toHaveLength(1);
    // Diagnosis's lessons and the rule's of the one title count together.
    expect(html.match(/1 lesson in your recent games/g)).toHaveLength(1);
    expect(html.match(/3 lessons in your recent games/g)).toHaveLength(1);
    expect(html.match(/0 lessons in your recent games/g)).toHaveLength(37);
  });

  it("shows no switch until the settings are read, so none can show the wrong state", () => {
    expect(switches(page("lessons", false))).toEqual([]);
  });

  describe("when a change wasn't saved", () => {
    afterEach(() => {
      lastSave.current = null;
      queryClient.setQueryDefaults(playerSettingsQuery.queryKey, {});
    });

    const alerts = (html: string) =>
      [...html.matchAll(/<div[^>]*role="alert"[^>]*>(.*?)<\/div>/gs)].map(([, text = ""]) =>
        text.replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'"),
      );

    it("says which switch, now back as it was, and not that the settings couldn't be read", () => {
      // The early queen was turned off; the save failed, so it shows on again.
      lastSave.current = { isError: true, variables: { disabledLessons: [QUEEN] }, mutate: () => {} };
      const html = page("lessons", false, { disabledLessons: [] }, { reloadFailed: true });
      expect(alerts(html)).toEqual([
        "Develop before you bring the queen out: your change wasn't saved, so the switch is back as it was. Check your connection and try again.",
      ]);
      expect(switches(html).find(([name]) => name === "Develop before you bring the queen out")?.[1]).toBe(
        true,
      );
    });

    it("says so for a diagnosed lesson too", () => {
      lastSave.current = { isError: true, variables: { disabledLessons: ["fork"] }, mutate: () => {} };
      const html = page("lessons", false, { disabledLessons: [] }, { reloadFailed: true });
      expect(alerts(html)).toEqual([
        "Watch for forks: your change wasn't saved, so the switch is back as it was. Check your connection and try again.",
      ]);
      expect(switches(html).find(([name]) => name === "Watch for forks")?.[1]).toBe(true);
    });
  });
});

describe("the lessons a player can turn off", () => {
  const dir = new URL("../../../packs/", import.meta.url);
  const packs = readdirSync(dir)
    .filter((file) => file.endsWith(".yaml"))
    .map((file) => loadPack(readFileSync(new URL(file, dir), "utf8"), { examples: false }));
  const rows = LESSON_GROUPS.flatMap((group) => group.rows);

  it("are the rules of the built-in packs, and every concept diagnosis can teach", () => {
    const rules = packs.flatMap((pack) => pack.rules.map((rule) => `${pack.source.pack}/${rule.id}`));
    expect(rules.sort()).toEqual([...LESSON_RULES].sort());
    expect([...LESSON_CONCEPTS].sort()).toEqual(Object.values(CONCEPT_FAMILIES).flat().sort());
  });

  it("are each listed under exactly one heading, with a name and a line on when it comes up", () => {
    expect(rows.flatMap((row) => row.lessons).sort()).toEqual([...LESSON_IDS].sort());
    for (const row of rows) {
      expect(row.label()).not.toBe("");
      expect(row.description()).toMatch(/^When .+\.$/);
    }
    expect(new Set(rows.map((row) => row.label())).size).toBe(rows.length);
  });

  it("list diagnosis's lessons by family, in its order", () => {
    const concepts = (group: (typeof LESSON_GROUPS)[number]) =>
      group.rows.flatMap((row) => row.lessons).filter((id) => !id.includes("/"));
    expect(LESSON_GROUPS.map(concepts).filter((ids) => ids.length > 0)).toEqual(
      Object.values(CONCEPT_FAMILIES),
    );
  });

  it("are each called by the title its lessons have", () => {
    for (const row of rows) {
      const [id = ""] = row.lessons;
      const pack = packs.find((p) => id.startsWith(`${p.source.pack}/`));
      const title = pack
        ? pack.rules.find((r) => `${pack.source.pack}/${r.id}` === id)?.source.text["en-GB"]?.title
        : principleCopy({ source: "diagnosis", id }, "en-GB")?.title;
      expect(row.label()).toBe(title);
    }
  });

  it("share a switch only with a lesson of the same title", () => {
    const shared = rows.filter((row) => row.lessons.length > 1).map((row) => row.lessons);
    expect(shared).toEqual([
      ["hanging_piece", HANGING],
      ["count_attackers", "chess-teacher/material/lost_in_exchanges"],
    ]);
    const material = packs.find((p) => p.source.pack === "chess-teacher/material");
    for (const [concept, rule] of [
      ["hanging_piece", "hanging_piece"],
      ["count_attackers", "lost_in_exchanges"],
    ] as const) {
      expect(material?.rules.find((r) => r.id === rule)?.source.text["en-GB"]?.title).toBe(
        principleCopy({ source: "diagnosis", id: concept }, "en-GB")?.title,
      );
    }
  });
});

describe("counting lessons by switch", () => {
  it("counts each switch's lessons, of diagnosis and the app's rules, and nothing else", () => {
    const counted = progress([
      { source: "rule", id: "chess-teacher/opening/early_queen", lessons: 2 },
      { source: "rule", id: "someone-else/opening/early_queen", lessons: 7 },
      { source: "rule", id: HANGING, lessons: 1 },
      { source: "diagnosis", id: "hanging_piece", lessons: 3 },
      { source: "diagnosis", id: "lost_time", lessons: 4 },
    ]);
    const count = (label: string) => {
      const row = LESSON_GROUPS.flatMap((group) => group.rows).find((r) => r.label() === label);
      return row ? lessonCount(row, counted) : null;
    };
    expect(count("Develop before you bring the queen out")).toBe(2);
    expect(count("Keep your pieces defended")).toBe(4);
    expect(count("Don't waste moves")).toBe(4);
    expect(count("Watch for forks")).toBe(0);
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
        : Promise.resolve(Response.json({ disabledLessons: [] }));
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const shown = () => queryClient.getQueryData(playerSettingsQuery.queryKey);

  it("shows the change at once, and keeps it once saved", async () => {
    queryClient.setQueryData(playerSettingsQuery.queryKey, { disabledLessons: [] });
    const saving = runMutation(savePlayerSettingsMutation, { disabledLessons: [QUEEN] });
    await vi.waitFor(() => expect(sent).toEqual([{ disabledLessons: [QUEEN] }]));
    expect(shown()).toEqual({ disabledLessons: [QUEEN] });
    answer(Response.json({ disabledLessons: [QUEEN] }));
    await saving;
    expect(shown()).toEqual({ disabledLessons: [QUEEN] });
  });

  it("puts it back as it was when the save fails", async () => {
    queryClient.setQueryData(playerSettingsQuery.queryKey, { disabledLessons: [] });
    const saving = runMutation(savePlayerSettingsMutation, { disabledLessons: [QUEEN] });
    await vi.waitFor(() => expect(shown()).toEqual({ disabledLessons: [QUEEN] }));
    answer(Response.json({ error: "internal" }, { status: 500 }));
    await expect(saving).rejects.toThrow();
    expect(shown()).toEqual({ disabledLessons: [] });
  });
});
