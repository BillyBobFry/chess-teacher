import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Select } from "../src/ui/Select.tsx";

const select = (description: Parameters<typeof Select>[0]["description"]) =>
  renderToStaticMarkup(
    createElement(Select, {
      label: "Opening",
      value: "a",
      onChange: () => {},
      options: [{ value: "a", label: "A" }],
      description,
    }),
  );

describe("Select", () => {
  it("says what the choice means under the control, in text or with a link in it", () => {
    expect(select("Start from the first move.")).toMatch(
      /slot="description"[^>]*>Start from the first move\.</,
    );
    expect(
      select(createElement("span", null, "An idea. ", createElement("a", { href: "/more" }, "Read more"))),
    ).toMatch(/slot="description"[^>]*><span>An idea\. <a href="\/more">Read more<\/a><\/span>/);
  });
});
