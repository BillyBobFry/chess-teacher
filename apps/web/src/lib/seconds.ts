import { getLocale } from "../paraglide/runtime.js";

const seconds =
  (unitDisplay: "narrow" | "long") =>
  (n: number): string =>
    new Intl.NumberFormat(getLocale(), { style: "unit", unit: "second", unitDisplay }).format(n);

/** A number of seconds as the locale writes it short, "5s" in English (UX-33). */
export const secondsText = seconds("narrow");

/** A number of seconds in words, "5 seconds", for a screen reader to name what shows as "5s". */
export const secondsSpoken = seconds("long");
