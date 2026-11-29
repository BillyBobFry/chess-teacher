/**
 * The lesson benchmark scores a teacher's concept by placing it in the annotators'
 * vocabulary, directly or through `bench/concept-map.json`. A concept it can't place is
 * skipped, so the "concept" rate silently measures the next one.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONCEPT_IDS } from "@chess-teacher/core";

const bench = join(import.meta.dirname, "..", "bench");
const readJson = (name: string): unknown => JSON.parse(readFileSync(join(bench, name), "utf8"));

describe("lesson benchmark", () => {
  it("places every concept a lesson can name", () => {
    const vocabulary = readJson("vocabulary.json") as { concepts: { id: string }[] };
    const map = readJson("concept-map.json") as Record<string, string[]>;
    const known = new Set(vocabulary.concepts.map((c) => c.id));
    expect(CONCEPT_IDS.filter((id) => !known.has(id) && !map[id]?.length)).toEqual([]);
  });
});
