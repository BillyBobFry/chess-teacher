import type { MeResponse } from "@chess-teacher/contract";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type * as Rac from "react-aria-components";
import { describe, expect, it, vi } from "vitest";
import { AccountMenu } from "../src/components/AccountMenu.tsx";

/** Each menu item as rendered, so a test can choose one as a press would. */
const rendered: Parameters<typeof Rac.MenuItem>[0][] = [];

// The web tests have no DOM: the menu renders where it is, open, rather than in an overlay,
// which the server renderer leaves out.
vi.mock("react-aria-components", async (importOriginal) => {
  const rac = await importOriginal<typeof Rac>();
  const Inline = ({ children }: { children?: unknown }) => children;
  return {
    ...rac,
    Popover: Inline,
    MenuTrigger: (props: Parameters<typeof rac.MenuTrigger>[0]) =>
      createElement(rac.MenuTrigger, { ...props, defaultOpen: true }),
    MenuItem: (props: Parameters<typeof rac.MenuItem>[0]) => {
      rendered.push(props);
      return createElement(rac.MenuItem, props);
    },
  };
});

const me = (fields: Partial<MeResponse> = {}): MeResponse => ({
  user: { id: "u1", name: "Ada", email: "ada@example.com" },
  coachedGames: { enabled: true, used: 2, limit: 10, remaining: 8 },
  isAdmin: false,
  canDebug: false,
  hasLessons: false,
  ...fields,
});

/** `onBackToGame: null` is no game in progress. */
const render = (
  fields: Partial<MeResponse> = {},
  onBackToGame: (() => void) | null = null,
  onNewGame: () => void = () => {},
) => {
  rendered.length = 0;
  return renderToStaticMarkup(
    createElement(AccountMenu, {
      userName: "Ada",
      me: me(fields),
      onNewGame,
      onBackToGame,
      onDebug: null,
    }),
  );
};

const text = (html: string) => html.replace(/<[^>]+>/g, "");

/** The menu's links, as `[name, href]`. */
const links = (html: string) =>
  [...html.matchAll(/<a([^>]*role="menuitem"[^>]*)>(.*?)<\/a>/gs)].map(([, attrs = "", inner = ""]) => [
    text(inner),
    /href="([^"]*)"/.exec(attrs)?.[1],
  ]);

/** Each section's heading and items, in order, and what lies between sections. */
const sections = (html: string) =>
  [...html.matchAll(/<section[^>]*>(.*?)<\/section>|role="separator"/g)].map(([whole, body]) => {
    if (body === undefined) return "separator";
    const [, heading = ""] = /<header[^>]*>(.*?)<\/header>/.exec(body) ?? [];
    const items = [...body.matchAll(/role="menuitem(?:radio)?"[^>]*>(.*?)<\/(?:div|a)>/g)].map(([, t]) =>
      text(t ?? ""),
    );
    return { heading: text(heading), items, whole };
  });

describe("the account menu", () => {
  it("offers a new game first under Play, even with nothing to practise yet", () => {
    const [play] = sections(render({ hasLessons: false }));
    expect(play).toMatchObject({ heading: "Play", items: ["New game"] });
  });

  it("offers to resume the game in progress in place of a new game", () => {
    const [play] = sections(render({ hasLessons: false }, () => {}));
    expect(play).toMatchObject({ heading: "Play", items: ["Resume game"] });
  });

  it("offers practice after a new game once there are lessons", () => {
    const [play] = sections(render({ hasLessons: true }));
    expect(play).toMatchObject({ heading: "Play", items: ["New game", "Practice"] });
  });

  it("offers practice after resuming the game in progress once there are lessons", () => {
    const [play] = sections(render({ hasLessons: true }, () => {}));
    expect(play).toMatchObject({ heading: "Play", items: ["Resume game", "Practice"] });
  });

  it("opens the new game form rather than linking to one", () => {
    const onNewGame = vi.fn();
    const html = render({}, null, onNewGame);
    expect(html).not.toMatch(/<a[^>]*role="menuitem"[^>]*>New game/);
    const item = rendered.find((p) => p.children === "New game");
    item?.onAction?.();
    expect(onNewGame).toHaveBeenCalledOnce();
  });

  it("goes back to the game in progress, not to a new one, when resuming", () => {
    const onBackToGame = vi.fn();
    const onNewGame = vi.fn();
    render({}, onBackToGame, onNewGame);
    const item = rendered.find((p) => p.children === "Resume game");
    item?.onAction?.();
    expect(onBackToGame).toHaveBeenCalledOnce();
    expect(onNewGame).not.toHaveBeenCalled();
  });

  it("sets its sections apart with a rule between each, none before the first or after the last", () => {
    const parts = sections(render({ hasLessons: true }));
    expect(parts.map((p) => (typeof p === "string" ? p : p.heading))).toEqual([
      "Play",
      "separator",
      "Theme",
      "separator",
      "Ada8 of 10 coached games left this month",
    ]);
  });

  it.each([false, true])("leads to the settings' first area, admin or not (admin: %s)", (isAdmin) => {
    const html = render({ isAdmin });
    expect(links(html)).toContainEqual(["Settings", "/settings/lessons"]);
    expect(html).not.toContain("Instance settings");
  });
});

const debugMenu = (canDebug: boolean, onDebug: (() => void) | null = () => {}) =>
  renderToStaticMarkup(
    createElement(AccountMenu, {
      userName: "Ada",
      me: me({ isAdmin: true, canDebug }),
      onNewGame: () => {},
      onBackToGame: null,
      onDebug,
    }),
  );

describe("the account menu's Debug item", () => {
  it("is offered to an operator on DEBUG_USER_IDS, with a game on screen", () => {
    expect(debugMenu(true)).toContain(">Debug<");
  });

  it("isn't there at all for anyone else, the admin included", () => {
    expect(debugMenu(false)).toContain(">Licences<");
    expect(debugMenu(false)).not.toContain(">Debug<");
  });

  it("isn't there without a game on screen", () => {
    expect(debugMenu(true, null)).not.toContain(">Debug<");
  });
});
