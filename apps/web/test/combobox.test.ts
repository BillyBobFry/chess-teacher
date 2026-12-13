import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ComboBox } from "../src/ui/ComboBox.tsx";

const comboBox = (value: string, errorMessage?: string) =>
  renderToStaticMarkup(
    createElement(ComboBox, {
      label: "Model",
      value,
      onChange: () => {},
      suggestions: ["gpt-5", "gpt-5-mini"],
      description: "Examples only.",
      ...(errorMessage !== undefined ? { errorMessage } : {}),
    }),
  );

describe("ComboBox", () => {
  it("is a combobox named by its label, holding text that is none of its suggestions", () => {
    const html = comboBox("my-own-model");
    expect(html).toMatch(/<input[^>]*role="combobox"[^>]*value="my-own-model"/);
    const id = html.match(/<label[^>]*id="([^"]+)"[^>]*>Model<\/label>/)?.[1];
    expect(id).toBeDefined();
    expect(html).toMatch(new RegExp(`<input[^>]*aria-labelledby="[^"]*${id}`));
    const hint = html.match(/<[^>]*id="([^"]+)"[^>]*slot="description"|slot="description"[^>]*id="([^"]+)"/);
    const hintId = hint?.[1] ?? hint?.[2];
    expect(hintId).toBeDefined();
    expect(html).toMatch(/slot="description"[^>]*>Examples only\.</);
    // The hint is read out with the field.
    expect(html).toMatch(new RegExp(`<input[^>]*aria-describedby="[^"]*${hintId}`));
  });

  it("puts an error in place of its hint, and marks the field invalid", () => {
    const html = comboBox("", "Enter the model's name.");
    expect(html).toContain("Enter the model&#x27;s name.");
    expect(html).not.toContain("Examples only.");
    expect(html).toMatch(/<input[^>]*aria-invalid="true"/);
  });
});
