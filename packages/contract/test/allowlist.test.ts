/** What an allowlist entry may be (D22): the server and the settings page read the admin's text the same way. */

import { describe, expect, it } from "vitest";
import { allowlistEntriesOf, allowlistEntryOf } from "../src/index.ts";

describe("an allowlist entry", () => {
  it("is an address or a whole domain, trimmed and lower-cased", () => {
    expect(allowlistEntryOf("  Friend@Example.COM ")).toEqual({ entry: "friend@example.com", kind: "email" });
    expect(allowlistEntryOf("@Club.org")).toEqual({ entry: "@club.org", kind: "domain" });
    expect(allowlistEntryOf("first.last+chess@mail.club-a.co.uk")).toEqual({
      entry: "first.last+chess@mail.club-a.co.uk",
      kind: "email",
    });
  });

  it("is nothing else: no wildcards, no bare names, no half addresses", () => {
    for (const text of [
      "",
      "club.org",
      "friend",
      "@",
      "a@",
      "@club",
      "a@@club.org",
      "*@club.org",
      "@*.club.org",
      "a@-club.org",
      "a@club_org.com",
      ".a@club.org",
      "a..b@club.org",
      `${"a".repeat(65)}@club.org`,
    ])
      expect([text, allowlistEntryOf(text)]).toEqual([text, null]);
  });

  it("comes several at once, separated by commas, semicolons, spaces or new lines", () => {
    expect(allowlistEntriesOf(" a@x.org,b@x.org;\n@y.org\t c@z.org ,, ")).toEqual([
      "a@x.org",
      "b@x.org",
      "@y.org",
      "c@z.org",
    ]);
    expect(allowlistEntriesOf(" \n ")).toEqual([]);
  });
});
