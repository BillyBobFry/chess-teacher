import { describe, expect, it } from "vitest";
import { filterCount, filtersOf, searchOf } from "../src/lib/filters.ts";

describe("a list's filters in its URL", () => {
  it("reads back the filters it wrote", () => {
    const filters = { source: "imported", outcome: "lost", colour: "b", opening: "King's Gambit" } as const;
    expect(filtersOf(`?${searchOf(filters)}`)).toEqual(filters);
  });

  it("reads back test games only, or none, and names them after where the games came from", () => {
    for (const mode of ["test", "standard"] as const)
      expect(filtersOf(`?${searchOf({ mode })}`)).toEqual({ mode });
    expect(searchOf({ outcome: "won", mode: "test", source: "played" }).toString()).toBe(
      "source=played&mode=test&outcome=won",
    );
    expect(filtersOf("?mode=casual")).toEqual({});
  });

  it("counts the filters that are on", () => {
    expect(filterCount({ source: "imported", outcome: undefined, colour: "b" })).toBe(2);
    expect(filterCount({ opening: "Sicilian Defense" })).toBe(1);
    expect(filterCount({})).toBe(0);
  });

  it("names the same filters in the same order, whichever was set first", () => {
    expect(
      searchOf({ opening: "Sicilian Defense", colour: "w", outcome: "won", source: "played" }).toString(),
    ).toBe("source=played&outcome=won&colour=w&opening=Sicilian+Defense");
  });

  it("writes nothing for a filter that's off", () => {
    expect(searchOf({ source: undefined, outcome: "won" }).toString()).toBe("outcome=won");
    expect(searchOf({}).toString()).toBe("");
  });

  it("leaves out a value it doesn't know, from a hand-edited URL", () => {
    expect(filtersOf("?source=lichess&outcome=ended&colour=white&page=2")).toEqual({});
    expect(filtersOf(`?opening=&colour=w`)).toEqual({ colour: "w" });
    expect(filtersOf(`?opening=${"x".repeat(201)}`)).toEqual({});
  });

  it("keeps an opening family it has no games of, so the list can say none match and the filter be cleared", () => {
    expect(filtersOf("?opening=Grob+Opening")).toEqual({ opening: "Grob Opening" });
  });
});
