import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyTheme, loadTheme, saveTheme, THEME_KEY } from "../src/lib/theme.ts";

/** An in-memory stand-in for localStorage. */
function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

const throwing = {
  getItem: (): string | null => {
    throw new Error("SecurityError");
  },
  setItem: (): void => {
    throw new Error("QuotaExceededError");
  },
  removeItem: (): void => {
    throw new Error("SecurityError");
  },
};

/** A stand-in for `<html>`, holding its attributes. */
function root(initial: Record<string, string> = {}) {
  const attributes = new Map(Object.entries(initial));
  return {
    attributes,
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
    removeAttribute: (name: string) => void attributes.delete(name),
  };
}

describe("theme", () => {
  it("follows the system when nothing is stored", () => {
    expect(loadTheme(memoryStorage())).toBe("system");
  });

  it("comes back as it was chosen", () => {
    const storage = memoryStorage();
    for (const theme of ["light", "dark", "system"] as const) {
      saveTheme(storage, theme);
      expect(loadTheme(storage)).toBe(theme);
    }
  });

  it("keeps nothing for the system theme, so the device decides again", () => {
    const storage = memoryStorage({ [THEME_KEY]: "dark" });
    saveTheme(storage, "system");
    expect(storage.items.has(THEME_KEY)).toBe(false);
  });

  it("follows the system when the stored value is not a theme", () => {
    for (const raw of ["", "Dark", "sepia", '"dark"', "null"]) {
      expect(loadTheme(memoryStorage({ [THEME_KEY]: raw }))).toBe("system");
    }
  });

  it("follows the system, without throwing, where storage is unavailable", () => {
    expect(loadTheme(null)).toBe("system");
    expect(loadTheme(throwing)).toBe("system");
    expect(() => saveTheme(null, "dark")).not.toThrow();
    expect(() => saveTheme(throwing, "dark")).not.toThrow();
    expect(() => saveTheme(throwing, "system")).not.toThrow();
  });

  it("marks the page with a chosen theme, and clears the mark for the system theme", () => {
    const html = root();
    applyTheme(html, "dark");
    expect(html.attributes.get("data-theme")).toBe("dark");
    applyTheme(html, "light");
    expect(html.attributes.get("data-theme")).toBe("light");
    applyTheme(html, "system");
    expect(html.attributes.has("data-theme")).toBe(false);
  });
});

/**
 * The script each page runs before its first paint, so a chosen theme never flashes the other
 * one. Run as the browser would, against stand-ins for localStorage and the document.
 */
describe.each(["../index.html", "../landing/index.html"])("%s before its first paint", (file) => {
  const html = readFileSync(new URL(file, import.meta.url), "utf8");
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1] ?? "");

  const run = (storage: unknown) => {
    const html = root();
    new Function("localStorage", "document", inline.join("\n"))(storage, { documentElement: html });
    return html.attributes.get("data-theme");
  };

  it("has one inline script, in the head", () => {
    expect(inline).toHaveLength(1);
    expect(html.indexOf("<script>")).toBeLessThan(html.indexOf("</head>"));
  });

  it("applies the theme chosen in the app", () => {
    expect(run(memoryStorage({ [THEME_KEY]: "dark" }))).toBe("dark");
    expect(run(memoryStorage({ [THEME_KEY]: "light" }))).toBe("light");
  });

  it("leaves the system theme when nothing valid is stored", () => {
    expect(run(memoryStorage())).toBeUndefined();
    expect(run(memoryStorage({ [THEME_KEY]: "sepia" }))).toBeUndefined();
  });

  it("doesn't throw where storage is unavailable", () => {
    expect(run(throwing)).toBeUndefined();
  });
});
