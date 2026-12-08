/**
 * The player's light or dark theme, remembered on this device (UX-18). "system" follows the
 * device, and is the default. A chosen theme marks `<html data-theme>`, which theme.css and
 * landing.css read; the pages' inline scripts (index.html, landing/index.html) apply the stored
 * choice before the first paint, with this key.
 */

export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_KEY = "chess-teacher.theme";

/** The part of `Storage` this needs, so tests can pass a stand-in. */
export type ThemeStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function loadTheme(storage: ThemeStorage | null): Theme {
  try {
    const stored = storage?.getItem(THEME_KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

export function saveTheme(storage: ThemeStorage | null, theme: Theme): void {
  try {
    // Nothing kept for the system theme, so the device decides again.
    if (theme === "system") storage?.removeItem(THEME_KEY);
    else storage?.setItem(THEME_KEY, theme);
  } catch {
    // Private browsing or a full quota: the theme applies now, and the next visit follows the device.
  }
}

export function applyTheme(root: Pick<Element, "setAttribute" | "removeAttribute">, theme: Theme): void {
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}
