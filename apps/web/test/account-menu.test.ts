import type { MeResponse } from "@chess-teacher/contract";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type * as Rac from "react-aria-components";
import { describe, expect, it, vi } from "vitest";
import { AccountMenu } from "../src/components/AccountMenu.tsx";

// The web tests have no DOM: the menu renders where it is, open, rather than in an overlay.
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

const me = (canDebug: boolean): MeResponse => ({
  user: { id: "u1", name: "Ada", email: "ada@example.com" },
  coachedGames: { enabled: true, used: 0, limit: 30, remaining: 30 },
  isAdmin: true,
  canDebug,
  hasLessons: false,
});

const menu = (canDebug: boolean, onDebug: (() => void) | null = () => {}) =>
  renderToStaticMarkup(createElement(AccountMenu, { userName: "Ada", me: me(canDebug), onDebug }));

describe("the account menu's Debug item", () => {
  it("is offered to an operator on DEBUG_USER_IDS, with a game on screen", () => {
    expect(menu(true)).toContain(">Debug<");
  });

  it("isn't there at all for anyone else, the admin included", () => {
    expect(menu(false)).toContain(">Licences<");
    expect(menu(false)).not.toContain(">Debug<");
  });

  it("isn't there without a game on screen", () => {
    expect(menu(true, null)).not.toContain(">Debug<");
  });
});
