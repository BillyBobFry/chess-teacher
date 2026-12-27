import { isRuleId, type PrincipleSource } from "@chess-teacher/contract";
import { isConceptId, isPrincipleId } from "@chess-teacher/core";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { m } from "../paraglide/messages.js";
import { isOpeningPageId } from "./opening-pages.ts";

/** One lesson, as its page on the progress page identifies it. */
export interface LessonScope {
  source: PrincipleSource;
  id: string;
}

/**
 * Each page of the app has its own URL under Vite's base (`/app/`), so a refresh stays on the
 * page and the browser's back and forward buttons move between pages. A thin layer over the
 * History API: the app has a handful of flat routes and no nested layouts.
 */
export type Route =
  /** The app's first page: what to do next. */
  | { page: "home" }
  /** Choosing a new game. */
  | { page: "new" }
  /** The board: the game in progress, or the review of the one just finished here. */
  | { page: "play" }
  | { page: "games" }
  /** A finished game's review; with `lesson`, that lesson starts open. */
  | { page: "pastGame"; id: string; lesson?: number }
  | { page: "progress" }
  /** A practice session: positions from the player's past mistakes; with `lesson`, only that one's. */
  | { page: "practice"; lesson?: LessonScope }
  /** Importing games played elsewhere, pasted as PGN, to practise from. */
  | { page: "import" }
  /** One principle from the progress page, and the lessons behind it. */
  | ({ page: "principle" } & LessonScope)
  | { page: "licences" }
  /** One area of the player's settings; the instance's are one, for its admin (D21). */
  | { page: "settings"; area: SettingsAreaId }
  /** An opening's page from the registry, by its id. Public: it needs no account. */
  | { page: "opening"; id: string };

/** The settings' areas, by the path each has under `/settings`, in the order they are listed. */
export const SETTINGS_AREA_IDS = ["lessons", "instance"] as const;
export type SettingsAreaId = (typeof SETTINGS_AREA_IDS)[number];
const isSettingsArea = (id: string): id is SettingsAreaId =>
  (SETTINGS_AREA_IDS as readonly string[]).includes(id);

/**
 * A principle page's path, and its practice's, name the kind of id the player knows it by: a
 * feature lesson's principle, a diagnosed lesson's concept or a pack's rule.
 */
const PRINCIPLE_SEGMENT: Record<PrincipleSource, string> = {
  features: "principle",
  diagnosis: "concept",
  rule: "rule",
};

const lessonPath = ({ source, id }: LessonScope) => `${PRINCIPLE_SEGMENT[source]}/${encodeURIComponent(id)}`;

/**
 * The lesson a path's last two parts name, or null: only ids this version of the core knows, or a
 * rule's. Throws on a malformed escape.
 */
function lessonOf(segment: string | undefined, part: string): LessonScope | null {
  const id = decodeURIComponent(part);
  if (segment === PRINCIPLE_SEGMENT.features && isPrincipleId(id)) return { source: "features", id };
  if (segment === PRINCIPLE_SEGMENT.diagnosis && isConceptId(id)) return { source: "diagnosis", id };
  if (segment === PRINCIPLE_SEGMENT.rule && isRuleId(id)) return { source: "rule", id };
  return null;
}

/** The base without its trailing slash: "/app", or "" when served from the root. */
const base = () => import.meta.env.BASE_URL.replace(/\/$/, "");

/** The path of a route, ready for an `href` or `history.pushState`. */
export function hrefOf(route: Route): string {
  switch (route.page) {
    case "home":
      return `${base()}/`;
    case "new":
      return `${base()}/new`;
    case "play":
      return `${base()}/play`;
    case "games":
      return `${base()}/games`;
    case "pastGame": {
      const game = `${base()}/games/${encodeURIComponent(route.id)}`;
      return route.lesson === undefined ? game : `${game}/lessons/${route.lesson}`;
    }
    case "progress":
      return `${base()}/progress`;
    case "practice":
      return route.lesson ? `${base()}/practice/${lessonPath(route.lesson)}` : `${base()}/practice`;
    case "import":
      return `${base()}/import`;
    case "principle":
      return `${base()}/progress/${lessonPath(route)}`;
    case "licences":
      return `${base()}/licences`;
    case "settings":
      return `${base()}/settings/${route.area}`;
    case "opening":
      return `${base()}/openings/${encodeURIComponent(route.id)}`;
  }
}

/** The route a path shows, or null when it isn't one of ours. A trailing slash doesn't matter. */
export function routeOf(pathname: string): Route | null {
  const prefix = base();
  if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return null;
  const parts = pathname.slice(prefix.length).split("/").filter(Boolean);
  if (parts.length === 0) return { page: "home" };
  if (parts.length === 1) {
    if (parts[0] === "new") return { page: "new" };
    if (parts[0] === "play") return { page: "play" };
    if (parts[0] === "games") return { page: "games" };
    if (parts[0] === "progress") return { page: "progress" };
    if (parts[0] === "practice") return { page: "practice" };
    if (parts[0] === "import") return { page: "import" };
    if (parts[0] === "licences") return { page: "licences" };
    // The settings open on their first area, which the address bar then names (`App`).
    if (parts[0] === "settings") return { page: "settings", area: SETTINGS_AREA_IDS[0] };
  }
  const area = parts[1];
  if (parts.length === 2 && parts[0] === "settings" && area !== undefined && isSettingsArea(area))
    return { page: "settings", area };
  try {
    if (parts.length === 2 && parts[0] === "games" && parts[1]) {
      return { page: "pastGame", id: decodeURIComponent(parts[1]) };
    }
    if (
      parts.length === 4 &&
      parts[0] === "games" &&
      parts[1] &&
      parts[2] === "lessons" &&
      /^\d+$/.test(parts[3] ?? "")
    ) {
      return { page: "pastGame", id: decodeURIComponent(parts[1]), lesson: Number(parts[3]) };
    }
    if (parts.length === 2 && parts[0] === "openings" && parts[1]) {
      // Only an opening the registry has: anything else isn't a page.
      const id = decodeURIComponent(parts[1]);
      if (isOpeningPageId(id)) return { page: "opening", id };
    }
    if (parts.length === 3 && parts[2]) {
      const lesson = lessonOf(parts[1], parts[2]);
      if (lesson && parts[0] === "progress") return { page: "principle", ...lesson };
      if (lesson && parts[0] === "practice") return { page: "practice", lesson };
    }
  } catch {
    // A malformed escape, from a hand-edited URL.
  }
  return null;
}

// Each history entry the app makes records the path it came from, so a Back button knows
// whether the browser's Back stays in the app and where it leads. A refresh keeps it; an entry
// the app didn't make (a deep link, a link from the landing page) has none.
type EntryState = { previous: string | null };
const previousOf = (state: unknown): string | null =>
  typeof state === "object" && state !== null && "previous" in state && typeof state.previous === "string"
    ? state.previous
    : null;

// pushState fires no event of its own, so navigateTo() announces the change itself.
const CHANGE = "app:navigate";

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(CHANGE, onChange);
  };
}

/** The current path; re-renders on every navigation, in-app or from the browser's buttons. */
export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

/**
 * The current query string ("?outcome=lost", or ""); re-renders on every navigation. Rendered
 * without a browser (a test's static render), there is none.
 */
export function useSearch(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => "",
  );
}

/**
 * Sets the current page's query string in place, keeping its path and history entry: for what
 * a page shows (a list's filters), which a reload or a shared link keeps but Back doesn't step
 * through.
 */
export function replaceSearch(params: URLSearchParams) {
  const search = params.toString();
  navigateTo(`${window.location.pathname}${search ? `?${search}` : ""}`, { replace: true });
}

/**
 * The route the current page was reached from in the app, or null after a deep link or a link
 * from outside. Re-renders on every navigation, like `usePathname`.
 */
export function usePreviousRoute(): Route | null {
  const previous = useSyncExternalStore(subscribe, () => previousOf(window.history.state));
  return previous === null ? null : routeOf(previous);
}

/**
 * Goes to a path in a new history entry, or replaces the current one. For React Aria's
 * `RouterProvider`, which hands over the `href` of a link, and for code that navigates.
 */
export function navigateTo(href: string, { replace = false }: { replace?: boolean } = {}) {
  if (replace) {
    const state: EntryState = { previous: previousOf(window.history.state) };
    window.history.replaceState(state, "", href);
  } else {
    const state: EntryState = { previous: window.location.pathname };
    window.history.pushState(state, "", href);
    // A new page starts at its top; Back and Forward restore where the player was.
    window.scrollTo(0, 0);
  }
  window.dispatchEvent(new Event(CHANGE));
}

export function navigate(route: Route, options?: { replace?: boolean }) {
  navigateTo(hrefOf(route), options);
}

/**
 * A page's Back button: the browser's Back when the page before is one of the app's, so
 * history doesn't grow; otherwise (a deep link or a link from outside) the given page.
 */
export function goBack(fallback: Route) {
  if (previousOf(window.history.state) !== null) window.history.back();
  else navigate(fallback);
}

/**
 * A Back button that names its page ("Back to your games"): the browser's Back when that page
 * is the one before, so going there and back doesn't pile up entries; otherwise, a new entry.
 */
export function goBackTo(route: Route) {
  if (previousOf(window.history.state) === hrefOf(route)) window.history.back();
  else navigate(route);
}

/** A page's name for the browser tab and history list; Home and the board are the app itself. */
const PAGE_TITLE: Record<Route["page"], (() => string) | null> = {
  home: null,
  new: m.new_game_title,
  play: null,
  games: m.games_title,
  pastGame: m.review_title,
  progress: m.progress_title,
  practice: m.practice_title,
  import: m.import_title,
  principle: m.progress_title,
  licences: m.licences_title,
  settings: m.settings_page_title,
  opening: m.opening_page_title,
};

/**
 * After an in-app navigation, focus moves to the new page's heading (or the page itself), so
 * keyboard and screen reader users start there rather than on a control that has gone.
 */
export function useFocusOnNavigate(pathname: string) {
  const shown = useRef(pathname);
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    focusPage();
  }, [pathname]);
}

/** Moves focus to the page's heading, or the page itself: for when the control that had it goes. */
export function focusPage() {
  const target = document.querySelector<HTMLElement>("main h1") ?? document.querySelector("main");
  if (!target) return;
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}

/**
 * Once a retry has worked, its Try again goes with the error, and the focus with it: that moves to
 * the page's heading, as after a navigation. Focus still on something is left there.
 */
export function useFocusAfterRetry(retrying: boolean) {
  const was = useRef(retrying);
  useEffect(() => {
    if (was.current && !retrying && document.activeElement === document.body) focusPage();
    was.current = retrying;
  }, [retrying]);
}

/** The pages that are the same signed out; every other page is the sign-in screen then. */
const isPublic = (page: Route["page"]): boolean => page === "licences" || page === "opening";

/** Names the browser tab after the page; signed out, only a public page has a page of its own. */
export function usePageTitle(route: Route, signedIn: boolean) {
  useEffect(() => {
    const page = signedIn || isPublic(route.page) ? PAGE_TITLE[route.page] : null;
    document.title = page ? m.document_title({ page: page() }) : m.app_name();
  }, [route.page, signedIn]);
}
