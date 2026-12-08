import { useEffect, useState } from "react";
import { browserStorage } from "./browser-storage.ts";
import { applyTheme, loadTheme, saveTheme, THEME_KEY, type Theme } from "./theme.ts";

/**
 * The player's theme and a way to change it: applied at once and remembered (UX-9, UX-18). A
 * change in another tab applies here too, so tabs never disagree.
 */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState(() => loadTheme(browserStorage()));
  // Only while a consumer is mounted (the account menu, so signed in): a signed-out screen
  // doesn't follow another tab's choice until it reloads, when the inline script applies it.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      // `key` is null when the whole of storage was cleared.
      if (e.key !== THEME_KEY && e.key !== null) return;
      const stored = loadTheme(browserStorage());
      applyTheme(document.documentElement, stored);
      setTheme(stored);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const choose = (next: Theme) => {
    applyTheme(document.documentElement, next);
    saveTheme(browserStorage(), next);
    setTheme(next);
  };
  return [theme, choose];
}
