import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Checkbox } from "../src/ui/Checkbox.tsx";

const checkbox = (isSelected: boolean) =>
  renderToStaticMarkup(createElement(Checkbox, { isSelected, onChange: () => {}, children: "Easy mode" }));

describe("Checkbox", () => {
  it("is a native checkbox named by its label, checked only when selected", () => {
    expect(checkbox(true)).toMatch(
      /^<label[^>]*>.*<input[^>]*type="checkbox"[^>]*checked.*Easy mode<\/label>$/,
    );
    expect(checkbox(false)).toMatch(/^<label[^>]*>.*<input[^>]*type="checkbox".*Easy mode<\/label>$/);
    expect(checkbox(false)).not.toMatch(/<input[^>]*checked/);
  });

  it("marks its label as selected only when it is", () => {
    expect(checkbox(true)).toMatch(/^<label[^>]*\sdata-selected="true"/);
    expect(checkbox(false)).not.toMatch(/^<label[^>]*\sdata-selected/);
  });
});
