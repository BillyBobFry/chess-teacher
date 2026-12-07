import { describe, expect, it } from "vitest";
import { filterCount, filtersOf, searchOf } from "../src/lib/filters.ts";

describe("a list's filters in its URL", () => {
  it("reads back the filters it wrote", () => {
    const filters = { source: "imported", outcome: "lost", colour: "b" } as const;
    expect(filtersOf(`?${searchOf(filters)}`)).toEqual(filters);
  });

  it("counts the filters that are on", () => {
    expect(filterCount({ source: "imported", outcome: undefined, colour: "b" })).toBe(2);
    expect(filterCount({})).toBe(0);
  });

  it("names the same filters in the same order, whichever was set first", () => {
    expect(searchOf({ colour: "w", outcome: "won", source: "played" }).toString()).toBe(
      "source=played&outcome=won&colour=w",
    );
  });

  it("writes nothing for a filter that's off", () => {
    expect(searchOf({ source: undefined, outcome: "won" }).toString()).toBe("outcome=won");
    expect(searchOf({}).toString()).toBe("");
  });

  it("leaves out a value it doesn't know, from a hand-edited URL", () => {
    expect(filtersOf("?source=lichess&outcome=ended&colour=white&page=2")).toEqual({});
  });
});
