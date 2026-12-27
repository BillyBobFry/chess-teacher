import { describe, expect, it } from "vitest";
import { hrefOf, routeOf, type Route } from "../src/lib/router.ts";

describe("routes", () => {
  const routes: Route[] = [
    { page: "home" },
    { page: "new" },
    { page: "play" },
    { page: "games" },
    { page: "pastGame", id: "3f2c9a10-7d4e-4b8a-9c1e-2a6f5b8d0e47" },
    { page: "pastGame", id: "a/b c" },
    { page: "pastGame", id: "3f2c9a10-7d4e-4b8a-9c1e-2a6f5b8d0e47", lesson: 12 },
    { page: "progress" },
    { page: "practice" },
    { page: "practice", lesson: { source: "features", id: "hanging" } },
    { page: "practice", lesson: { source: "diagnosis", id: "lost_time" } },
    { page: "practice", lesson: { source: "rule", id: "chess-teacher/opening/early_queen" } },
    { page: "import" },
    { page: "principle", source: "features", id: "hanging" },
    { page: "principle", source: "diagnosis", id: "lost_time" },
    { page: "principle", source: "rule", id: "chess-teacher/opening/early_queen" },
    { page: "licences" },
    { page: "settings", area: "lessons" },
    { page: "settings", area: "instance" },
    { page: "opening", id: "italian" },
    { page: "opening", id: "queens-gambit" },
  ];

  it.each(routes)("a link to $page leads back to the same page", (route) => {
    expect(routeOf(hrefOf(route))).toEqual(route);
  });

  it("has Home at the app's own address, the new game form and the board each at theirs", () => {
    const home = hrefOf({ page: "home" });
    expect(routeOf(home)).toEqual({ page: "home" });
    expect(routeOf(`${home}new`)).toEqual({ page: "new" });
    expect(routeOf(`${home}new/`)).toEqual({ page: "new" });
    expect(routeOf(`${home}play`)).toEqual({ page: "play" });
    expect(routeOf(`${home}new/x`)).toBeNull();
  });

  it("leads the settings to their first area", () => {
    expect(routeOf(hrefOf({ page: "home" }) + "settings")).toEqual({ page: "settings", area: "lessons" });
  });

  it("ignores a trailing slash", () => {
    expect(routeOf(`${hrefOf({ page: "games" })}/`)).toEqual({ page: "games" });
  });

  it.each([
    "/nowhere",
    "/games/1/2",
    "/games/1/lessons/x",
    "/progress/x",
    "/practice/x",
    "/practice/concept",
    "/practice/concept/hanging",
    "/practice/nowhere/lost_time",
    "/practice/concept/lost_time/x",
    "/import/x",
    "/settings/x",
    "/settings/lessons/x",
    "/progress/principle/not-a-principle",
    "/progress/concept/hanging",
    "/progress/rule/hanging",
    "/games/%E0%A4%A",
    "/openings",
    "/openings/nowhere",
    "/openings/italian/x",
  ])("%s is not a page", (path) => {
    expect(routeOf(path)).toBeNull();
  });
});
