import { getLocale } from "../paraglide/runtime.js";

/** A number of seconds as the locale writes it short, "5s" in English (UX-33). */
export const secondsText = (seconds: number): string =>
  new Intl.NumberFormat(getLocale(), { style: "unit", unit: "second", unitDisplay: "narrow" }).format(
    seconds,
  );
