/**
 * End-to-end smoke test of the production build (.vercel/output), served locally by
 * scripts/serve-vercel-output.mjs with an embedded Postgres and the fake LLM, driven in
 * headless Chromium:
 *   the build's routes for a page of the app, its script and a missing file → landing page → create an account, the
 *   new instance's first, so its admin → sign-ups opened, after a limit is set, as an instance from before invite-only →
 *   Home for a new player, with no empty cards, and on to the new game form → a second player: the
 *   board's address with no game leads to Home, a failed request and Try again, Start a game with the
 *   choices remembered, and a game in progress that fails to load, never taken for none → play 1. e4 → play 2. Nf3 by keyboard alone →
 *   Ctrl+Z inside the new-game dialog leaves the game alone → the moves panel's Undo and Redo →
 *   the new-game dialog and its settings' checkbox, under More options, closed on every visit → choose an opening, with a link to read
 *   more in a new tab, then named from its moves in the game, in view on a phone → reload and resume → the
 *   form's own address mid-game, where starting a game still asks first →
 *   a recorded game at a reveal (the move that caused it, light and dark → AI explanation →
 *   futures → rewind) → resign and see the earlier try in the review, and go back to the game from its
 *   end → resign a game and review it, with its actions (its PGN, not deleting it), the engine's
 *   verdict on its moves, and show a lesson from it →
 *   replay it, step by step, along the balance of power and from a lesson, and read what its
 *   move list's marks mean →
 *   review the same game with no lessons: a costly move's comparison, on a phone and dark too →
 *   a principle's lessons from the progress page, and on into a game's review →
 *   a past game's row: its "…" shown on hover or keyboard focus, with no box or tooltip →
 *   past games, with the coach's explanation kept → a past game's URL survives a reload, and
 *   back and forward move between pages → sign out and back in → Home with a game in progress:
 *   its focus and latest games, one opened and back, then Resume game → the theme, from the account
 *   menu, on desktop, a phone and the landing page → licences → a forced mate's
 *   line in a review → a reviewed game's opening name, on to its page and back → an opening's
 *   page signed out, on a phone, light and dark → a missed mate, and a chance to win material missed with the last move,
 *   revealed as they happen → a pack's rule taught in its own words → import games from PGN (one that can't be read, then the same game again, with
 *   nothing new to analyse), forget and remember again the name played under, forget it and see
 *   it not choose the side, see it dated as played, review it, and see the remembered name
 *   choose the side → fetch games from a fake Lichess by username (one imported before by the
 *   paste, one new with the side chosen), import it, see it listed as from Lichess, fetch again
 *   with the name remembered and find nothing new, a name Lichess doesn't know, and a fetch from
 *   a fake Chess.com → a test game, punishing turned off: nothing to undo, tagged and filtered in
 *   the list → a think time: the first move plays at once, and in the opening book so does a
 *   later one, as does an only legal move; out of the book the next waits with a count, Cancel
 *   move beside the count takes it back to the board (focus too), made again it plays; on a phone,
 *   with the drawer open, the count and Cancel move still show; clearly winning, Stop waiting
 *   shows beside them, the count short, on one line down to 320px and the board unmoved, plays
 *   the held move at once (focus back on the board) and the next too; and the choice is
 *   remembered →
 *   the admin's instance settings, from the account menu: the coach off until set, a key typed for
 *   Anthropic dropped, and sent nowhere, as the arrow keys pass the other providers, Ollama's preset,
 *   its models unlisted at a closed port with the reason, an address that isn't one, the fake
 *   model's own list read once its address is left (slowly: the model being typed stays in its
 *   text field, focus and all), sorted, a model picked, filtered and typed after "Other…", a
 *   thousand models (the up arrow reaching "Other…" in view, the one chosen in view), a key typed
 *   that lists nothing until its field is left and shows only while asked, cleared, and said so,
 *   as the base URL changes, Test connection's check against a fake model,
 *   and the allowance saved and shown in the account menu; a second player sees neither →
 *   a short settings area and a long one, with a scrollbar that takes room: nothing moves sideways →
 *   Home on a phone, then the phone layout, resigning with a lesson open, and a game's row showing its "…" with no hover → no limit refused while sign-ups are
 *   open, the admin switches to invite-only, lists a domain and an address and removes one, focus
 *   following, and the sign-up screen says so, refuses a stranger and lets in the domain → a key
 *   saved for Ollama's address, another typed for another address and sent there only with Load
 *   models, gone on coming back, so neither Test connection nor Save sends it → the coach saved as Ollama
 *   and read back, a key saved, shown by its last four, replaced and removed, focus following →
 *   the instance settings on a 320 and 390px phone: nothing past the edge, the provider a list.
 * Fails on any console error. Screenshots go to the directory given.
 *
 * Usage: node scripts/build-vercel.mjs && pnpm --filter @chess-teacher/web smoke <dir> [--scale 2]
 */

import { spawn, execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { connect, createServer as createNetServer } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CONSEQUENCE,
  Game,
  differenceShows,
  MATE_SCORE,
  MISSED_CHANCE,
  fullmoveOf,
  lessonBestSan,
  lessonLoss,
  lessonMove,
  lessonsOnLine,
  moveCandidates,
  moveVerdicts,
  newSession,
  opponentMove,
  plyOf,
  startUserTurn,
  turnOf,
  userMove,
  type Candidate,
  type Engines,
  type Lesson,
  type SessionState,
} from "@chess-teacher/core";
import { lessonTitle, moveText } from "@chess-teacher/lesson-text";
import { figurines, splitMoves } from "../src/lib/notation.ts";
import { enginesFor, loadGame, startOf, step as replayStep } from "../../../tools/sim/test/games.ts";
// Browsers: `pnpm --filter @chess-teacher/web exec playwright install chromium` once.
import type { BrowserType, Locator, Page, Route, devices as Devices } from "playwright";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright") as { chromium: BrowserType; devices: typeof Devices };

const repo = join(import.meta.dirname, "..", "..", "..");
const outDir = process.argv[2] ?? "screenshots";
const scale = process.argv.includes("--scale")
  ? Number(process.argv[process.argv.indexOf("--scale") + 1])
  : 1;
mkdirSync(outDir, { recursive: true });
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const EMAIL = "smoke@example.com";
const PASSWORD = "correct horse battery";

// ---- recorded game states, from tools/sim/games

async function recordedStates(file: string) {
  const game = loadGame(file);
  const engines = enginesFor(game);
  let state = startOf(game);
  let atTrigger: { state: SessionState; lessonId: number } | null = null;
  for (const s of game.steps) {
    const r = await replayStep(state, s, engines);
    state = r.state;
    if (s.type !== "opponentMove") continue;
    const t = r.events.find(
      (e) => e.kind === "triggered" && !state.lessons.find((l) => l.id === e.lessonId)!.deferred,
    );
    if (t && !atTrigger) atTrigger = { state, lessonId: t.lessonId };
  }
  return { atTrigger: atTrigger!, end: state };
}

/** Save a game through the API from inside the signed-in page, so it becomes the active game. */
const postGame = (page: Page, body: object) =>
  page.evaluate(async (b) => {
    const r = await fetch("/api/games", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(b),
    });
    if (!r.ok) throw new Error(`POST /api/games: ${r.status}`);
  }, body);

const gameBody = (state: SessionState, reveal: object | null = null) => ({
  source: "played",
  state,
  opponentRating: 1100,
  reveal,
  finished: false,
});

/**
 * The triggers of the review's lessons, in their own rows (`lessonRowId`), and not the move
 * table's moves or the panel under it, whose text can share a lesson's move ("15. d4" holds "5. d4").
 */
const LESSON_ROWS = '.review li[id^="review-lesson-"] button[aria-expanded]';

/** The size of a lesson's swing, once its cause is known (UX-125). */
const lessonSwing = (on: Page) => on.getByRole("region", { name: "Winning chances", exact: true });

/** The panel under a review's move table: what the engine says of the move selected there. */
const verdictPanel = (on: Page) => on.getByRole("region", { name: "About this move", exact: true });

/**
 * The move at `index` in a review's move table, by its place: its row, then White's cell or
 * Black's (a row is its number, then the two), as moves' names differ only in words.
 */
const tableCell = (on: Page, startFen: string, index: number) => {
  const ply = index + (turnOf(startFen) === "b" ? 1 : 0);
  return on
    .locator(".review .moves li")
    .nth(Math.floor(ply / 2))
    .locator(":scope > span")
    .nth(1 + (ply % 2));
};
const tableMove = (on: Page, startFen: string, index: number) =>
  tableCell(on, startFen, index).getByRole("button").first();

/** Wait until move row `row` (from 1) has both White's and Black's moves. */
const opponentReplied = (page: Page, row = 1) =>
  page.waitForFunction(
    (r) => (document.querySelectorAll(".moves li > span")[r * 3 - 1]?.textContent ?? "").length > 0,
    row,
    {
      timeout: 60_000,
    },
  );

/** The last of `moves` from `startFen`, as the replay names where it is. */
const lastMoveText = (startFen: string, moves: string[]) => {
  const last = new Game(startFen, moves).chess.history({ verbose: true }).at(-1);
  if (!last) throw new Error("no moves to name");
  return moveText({ moveNumber: fullmoveOf(last.before), colour: last.color, san: last.san }, "en-GB");
};

// Exact: "Getting ready for your move…" also contains "your move" (hasText ignores case).
const YOUR_MOVE = /^Your move$/;

/** The name of the focused element, as a screen reader would start reading it. */
const focusedText = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? "");

/** The new-game form's More options trigger, named by the options that differ from their defaults. */
const moreOptions = (page: Page) => page.getByRole("button", { name: /^More options/ });

/** Opens the new-game form's More options, which every visit to the form starts closed. */
async function openMoreOptions(page: Page): Promise<void> {
  const trigger = moreOptions(page);
  if ((await trigger.getAttribute("aria-expanded")) !== "false")
    throw new Error("More options doesn't start closed");
  await trigger.click();
  if ((await trigger.getAttribute("aria-expanded")) !== "true") throw new Error("More options didn't open");
}

/** The new game form's heading. */
const newGameForm = (page: Page) => page.getByRole("heading", { level: 1, name: "New game", exact: true });

/** From Home to the new game form, whatever Home offers first, agreeing to resign a game in progress. */
async function openNewGame(page: Page): Promise<void> {
  await page.goto(`${BASE}/app/`);
  const main = page.getByRole("main");
  const options = main.getByRole("link", { name: "Change options" });
  const newGame = main.getByRole("button", { name: "New game" });
  await options.or(newGame).first().waitFor({ timeout: 30_000 });
  if (await options.isVisible()) await options.click();
  else await newGame.click();
  const form = newGameForm(page);
  const confirm = page.getByRole("alertdialog", { name: "Start a new game?" });
  await form.or(confirm).first().waitFor();
  if (await confirm.isVisible()) await confirm.getByRole("button", { name: "Start a new game" }).click();
  await form.waitFor();
}

/** What practice reads of a position's lesson. */
type PracticeLesson = { fenBefore: string; userMove: string; bestMove: string };

/**
 * Practice's headline once the answer shows. Found: the best move or another good one. Missed:
 * the answer, or none when there is no better move to present.
 */
const PRACTICE_ANSWERED =
  /^(You chose the best move, |Your move, .+, is a good one\.$|The answer is |Not this time)/;

/** A UCI move from `fen` as the app writes it: "12. Nf3". */
const uciText = (fen: string, uci: string) => {
  const mv = new Game(fen).push(uci);
  return moveText({ moveNumber: fullmoveOf(mv.before), colour: mv.color, san: mv.san }, "en-GB");
};

/** The reveal shows its lesson: it never asks the player to pick the move that caused it. */
async function expectNoSearch(page: Page): Promise<void> {
  if (await page.locator(".reveal").getByRole("radiogroup").count())
    throw new Error("the reveal asks the player to pick a move");
}

/**
 * Text with moves ("2. Ba6") as the page holds it where it shows them: each move in figurines, as
 * the player sees it, then in letters for screen readers ("2. ♗a62. Ba6", components/Notation.tsx).
 * Accessible names have only the letters, so `getByRole` takes the text as it is.
 */
const onPage = (text: string) =>
  splitMoves(text)
    .map((seg) => (seg.move && figurines(seg.text) !== seg.text ? figurines(seg.text) + seg.text : seg.text))
    .join("");

/**
 * Practice's verdict at the answer: the text right under the engine's name, before the moves it
 * rates. None when no comparison reads true, as the headline already says how the answer went.
 */
const practiceVerdict = (page: Page) =>
  page
    .getByText("What the engine thinks", { exact: true })
    .locator("xpath=following-sibling::*[1][not(self::dl)]");

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Plays a UCI move on the practice board by clicking its squares. */
const playOn = async (page: Page, uci: string) => {
  await page.locator(`#practice-square-${uci.slice(0, 2)}`).click();
  await page.locator(`#practice-square-${uci.slice(2, 4)}`).click();
};

/** The practice session `page` is served when it next opens practice. */
const practiceServed = (page: Page) =>
  page
    .waitForResponse((r) => r.url().endsWith("/api/me/practice/next") && r.request().method() === "GET")
    .then(async (r) => {
      if (!r.ok()) throw new Error(`GET /api/me/practice/next: ${r.status()}`);
      return ((await r.json()) as { items: { lesson: PracticeLesson }[] }).items.map((i) => i.lesson);
    });

const PIECE_NAMES: Record<string, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

/**
 * The lesson whose position the practice board shows, read from the board's square
 * descriptions: the session's order is random, so only the board says which one it is.
 */
async function shownLesson(page: Page, lessons: PracticeLesson[]) {
  const shown = new Map(
    await page
      .getByRole("grid", { name: "Practice board" })
      .getByRole("gridcell")
      .evaluateAll((cells) =>
        cells.map((c) => [c.getAttribute("data-square") ?? "", c.textContent?.split(", ")[1] ?? ""] as const),
      ),
  );
  const matches = lessons.filter((lesson) => {
    const ranks = lesson.fenBefore.split(" ")[0].split("/");
    return ranks.every((rank, i) => {
      let file = 0;
      for (const ch of rank) {
        const gap = Number(ch);
        const named = gap
          ? Array.from({ length: gap }, () => "empty")
          : [`${ch === ch.toUpperCase() ? "white" : "black"} ${PIECE_NAMES[ch.toLowerCase()]}`];
        for (const name of named) {
          if (shown.get(`${"abcdefgh"[file]}${8 - i}`) !== name) return false;
          file++;
        }
      }
      return true;
    });
  });
  // The same recorded game played twice gives the same position twice: either will do, as
  // long as they ask for the same moves.
  const [lesson] = matches;
  const same = (l: PracticeLesson) =>
    l.fenBefore === lesson?.fenBefore && l.userMove === lesson.userMove && l.bestMove === lesson.bestMove;
  if (!lesson || !matches.every(same))
    throw new Error(`${matches.length} of the session's ${lessons.length} positions match the board`);
  return lesson;
}

/** Fails if `el` overlaps the board or sits under the drawer. */
async function noOverlap(page: Page, el: ReturnType<Page["locator"]>) {
  const box = await el.boundingBox();
  const board = await page.locator('[data-board-id="practice"]').boundingBox();
  const drawer = await page.getByRole("complementary", { name: "Practice" }).boundingBox();
  if (!box || !board) throw new Error("Try again or the board isn't shown");
  if (box.y < board.y + board.height) throw new Error("Try again overlaps the board");
  const under = drawer && drawer.x < box.x + box.width && box.x < drawer.x + drawer.width;
  if (under && box.y + box.height > drawer.y) throw new Error("Try again sits under the drawer");
}

/**
 * Poll `check` (run here, not in the page) until it holds: what a click or a reload changes, React
 * Aria may render a frame or more later, and a read such as inputValue() or count() doesn't wait.
 * Throws `what` (or what it returns, read last) if `check` still fails after `timeout` ms.
 */
async function eventually(check: () => Promise<boolean>, what: string | (() => string), timeout = 5_000) {
  const until = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > until) throw new Error(typeof what === "string" ? what : what());
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** The boards a keyboard user can tab to: only the game being played should be one. */
const tabbableBoards = (page: Page) =>
  page.evaluate(() => [
    ...new Set(
      [...document.querySelectorAll(".board-cell[tabindex]")].map((el) =>
        el.closest("[data-board-id]")?.getAttribute("data-board-id"),
      ),
    ),
  ]);
const expectTabbableBoards = async (page: Page, expected: string[]) => {
  const actual = await tabbableBoards(page);
  if (actual.join() !== expected.join())
    throw new Error(`expected tab stops on boards [${expected.join()}], got [${actual.join()}]`);
};

// ---- a stand-in for Lichess and Chess.com, which the served API fetches a player's games from

/** The name the fake sites know the player by; any other is a player Lichess doesn't know. */
const SITE_PLAYER = "smoke_player";
/** The paste step's scholar's mate (the same moves, so the same game), as Lichess exports it. */
const LICHESS_SCHOLARS = `[Event "Rated rapid game"]\n[Site "https://lichess.org/smoke001"]\n[Date "2024.03.09"]\n[White "alice"]\n[Black "${SITE_PLAYER}"]\n[Result "1-0"]\n[UTCDate "2024.03.09"]\n[UTCTime "10:00:00"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0\n\n\n`;
/** A game not imported yet, newer, with the player as White. */
const LICHESS_NEW = `[Event "Rated classical game"]\n[Site "https://lichess.org/smoke002"]\n[Date "2026.11.20"]\n[White "${SITE_PLAYER}"]\n[Black "grace"]\n[Result "1/2-1/2"]\n[UTCDate "2026.11.20"]\n[UTCTime "18:30:00"]\n\n1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 1/2-1/2\n\n\n`;
const CHESSCOM_GAME = `[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "2026.11.21"]\n[White "${SITE_PLAYER}"]\n[Black "carol"]\n[Result "1-0"]\n[StartTime "09:15:00"]\n[Link "https://www.chess.com/game/live/1"]\n\n1. e4 e6 2. d4 d5 1-0`;

/**
 * The models the fake model's server lists, how many times the served API asked for them, and
 * how long it takes to answer (to type while it does).
 */
const SITE_MODELS = ["qwen3", "llama3.1", "mistral"];
/** A provider with a thousand models, as OpenRouter has hundreds, under /many. */
const MANY_MODELS = Array.from({ length: 1000 }, (_, i) => `model-${String(i).padStart(4, "0")}`);
let siteModelsAsked = 0;
let siteModelsDelayMs = 0;
/**
 * Every key the fake site was sent, in either provider's header, and the path it was sent to: a
 * key goes only where it was typed for, and only when the admin asks.
 */
const siteKeys: { path: string; key: string }[] = [];

const site = createServer((req, res) => {
  const fullPath = new URL(req.url ?? "/", "http://site").pathname;
  for (const header of [req.headers.authorization, req.headers["x-api-key"]])
    if (typeof header === "string") siteKeys.push({ path: fullPath, key: header.replace(/^Bearer /, "") });
  // The same model server under /alt, another address to move the base URL to, and /many.
  const many = fullPath.startsWith("/many/");
  const path = fullPath.replace(/^\/(alt|many)(?=\/)/, "");
  const json = (body: object) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  // A model behind OpenAI's chat completions, for the instance settings' Test connection.
  if (path === "/v1/chat/completions")
    return json({
      model: "llama3.1",
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    });
  if (path === "/v1/models") {
    siteModelsAsked += 1;
    setTimeout(
      () =>
        json({
          object: "list",
          data: (many ? MANY_MODELS : SITE_MODELS).map((id) => ({ id, object: "model" })),
        }),
      siteModelsDelayMs,
    );
    return;
  }
  if (path === `/api/games/user/${SITE_PLAYER}`) {
    res.writeHead(200, { "content-type": "application/x-chess-pgn" });
    return res.end(LICHESS_NEW + LICHESS_SCHOLARS);
  }
  if (path === `/pub/player/${SITE_PLAYER}/games/archives`)
    return json({ archives: [`https://api.chess.com/pub/player/${SITE_PLAYER}/games/2026/11`] });
  if (path === `/pub/player/${SITE_PLAYER}/games/2026/11`)
    return json({
      games: [
        {
          pgn: CHESSCOM_GAME.replace("1. e4 e6", "1. c4 c6"),
          time_class: "blitz",
          rated: true,
          rules: "chess",
        },
        { pgn: CHESSCOM_GAME, time_class: "rapid", rated: true, rules: "chess", end_time: 1_795_000_000 },
      ],
    });
  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});
await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
const siteAddress = site.address();
if (!siteAddress || typeof siteAddress === "string") throw new Error("the fake site has no port");
const SITE = `http://127.0.0.1:${siteAddress.port}`;

/**
 * A port nothing listens on, made sure of: a model server's address that never answers. Another
 * process could in principle take it before the step uses it; unlikely enough to accept.
 */
const closedPort = await new Promise<number>((resolve, reject) => {
  const probe = createNetServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const address = probe.address();
    if (!address || typeof address === "string") return reject(new Error("the probe has no port"));
    probe.close(() => resolve(address.port));
  });
});
await new Promise<void>((resolve, reject) => {
  const socket = connect(closedPort, "127.0.0.1");
  socket.once("connect", () => {
    socket.destroy();
    reject(new Error(`port ${closedPort} answers, though it was closed`));
  });
  socket.once("error", () => resolve());
});
const CLOSED_URL = `http://127.0.0.1:${closedPort}/v1`;

// ---- server: the production build, with a fresh embedded database

const pglite = mkdtempSync(join(tmpdir(), "chess-teacher-smoke-"));
// Without the host's own secrets: either would make the development secret's warning go.
const hostSecrets = /^(LLM_SETTINGS_SECRET|BETTER_AUTH_SECRET)$/;
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !hostSecrets.test(name))),
  PGLITE_DIR: pglite,
  FAKE_LLM: "1",
  BETTER_AUTH_URL: BASE,
  LICHESS_API_URL: SITE,
  CHESSCOM_API_URL: SITE,
};
execSync("pnpm --filter @chess-teacher/api db:migrate", { cwd: repo, env, stdio: "ignore" });
const server = spawn(process.execPath, [join(repo, "scripts/serve-vercel-output.mjs"), String(PORT)], {
  cwd: repo,
  env,
  stdio: ["ignore", "pipe", "inherit"],
});
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("server did not start")), 30_000);
  server.stdout!.on("data", (d: Buffer) => {
    if (d.toString().includes("Serving")) {
      clearTimeout(timer);
      resolve();
    }
  });
});

// ---- run

const { atTrigger, end } = await recordedStates("game-07.json");
const lesson = atTrigger.state.lessons.find((l) => l.id === atTrigger.lessonId)!;
const browser = await chromium.launch();
const errors: string[] = [];
let failed = false;

async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (e) {
    failed = true;
    console.log(`✗ ${name}: ${e instanceof Error ? e.message.split("\n").slice(0, 4).join(" | ") : e}`);
  }
}

try {
  const context = await browser.newContext({
    // The copy assertions below are the en-GB catalogue; the phone checks en-US.
    locale: "en-GB",
    viewport: { width: 1280, height: 860 },
    deviceScaleFactor: scale,
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  // With the URL a failed request was to, which the message itself doesn't give.
  page.on("console", (m) => m.type() === "error" && errors.push(`${m.text()} ${m.location().url}`));
  const shot = (name: string, full = false) =>
    page.screenshot({ path: join(outDir, `${name}.png`), fullPage: full });

  await step("the build's routes: a page of the app, its files, and a missing file", async () => {
    const app = await fetch(`${BASE}/app/games/some-game`);
    const html = await app.text();
    if (app.status !== 200 || !html.includes('<div id="root">'))
      throw new Error(`a page of the app answers ${app.status}, not the app`);
    const asset = html.match(/\/app\/assets\/[^"]+\.js/)?.[0];
    if (!asset) throw new Error("the app's page names no script");
    const r = await fetch(`${BASE}${asset}`);
    if (r.status !== 200 || !r.headers.get("cache-control")?.includes("immutable"))
      throw new Error(`${asset} answers ${r.status}, cached "${r.headers.get("cache-control")}"`);
    // An old build's asset, after a deploy, and a file the app doesn't have: not the app's page.
    for (const path of [
      "/app/assets/index-old999.js",
      "/app/stockfish/stockfish-0.wasm",
      "/app/favicon.ico",
      "/app/games/1/picture.png",
    ]) {
      const missing = await fetch(`${BASE}${path}`);
      const cache = missing.headers.get("cache-control") ?? "";
      if (missing.status !== 404 || cache.includes("immutable"))
        throw new Error(`${path} answers ${missing.status}, cached "${cache}"`);
    }
  });

  await step("landing page", async () => {
    await page.goto(BASE);
    await page.getByRole("heading", { name: "Learn chess strategy from your own mistakes" }).waitFor();
    await shot("0-landing", true);
    await page.getByRole("link", { name: /Start learning/ }).click();
    await page.getByRole("heading", { name: "Welcome back" }).waitFor();
  });

  await step("create an account", async () => {
    await page.getByRole("button", { name: "Create an account" }).click();
    await page.getByLabel("Name").fill("Smoke");
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await shot("1-sign-up");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByRole("heading", { name: "Learn from your own mistakes" }).waitFor({ timeout: 30_000 });
  });

  await step(
    "the admin opens sign-ups, after setting a limit, as an instance from before invite-only",
    async () => {
      // A new instance is invite-only with no limit (D22); the steps below sign up a second player
      // and count on 30 coached games, as before. Open sign-ups need a limit first: the rule.
      await page.goto(`${BASE}/app/settings/instance`);
      await page.getByRole("heading", { name: "Instance settings", level: 1 }).waitFor({ timeout: 30_000 });
      const unlimited = page
        .getByRole("region", { name: "Allowance" })
        .getByRole("radio", { name: "Unlimited" });
      const inviteOnly = page
        .getByRole("region", { name: "Sign-ups" })
        .getByRole("radio", { name: "Invite-only" });
      await eventually(
        async () => (await unlimited.isChecked()) && (await inviteOnly.isChecked()),
        "a new instance's settings don't show Unlimited and Invite-only selected",
      );
      await page.goto(`${BASE}/app/`);
      await page.getByRole("heading", { name: "Learn from your own mistakes" }).waitFor({ timeout: 30_000 });
      const put = async (path: string, data: object) => {
        const res = await page.request.put(`${BASE}/api/admin/instance/${path}`, {
          headers: { origin: BASE },
          data,
        });
        return { status: res.status(), body: await res.text() };
      };
      const refused = await put("signup", { mode: "open" });
      if (refused.status !== 409 || !refused.body.includes("open_signups_need_a_cap"))
        throw new Error(`opening sign-ups with no limit answered ${refused.status} ${refused.body}`);
      for (const [path, data] of [
        ["coached-games", { limit: 30 }],
        ["signup", { mode: "open" }],
      ] as const) {
        const res = await put(path, data);
        if (res.status !== 200) throw new Error(`PUT ${path} answered ${res.status} ${res.body}`);
      }
    },
  );

  await step("Home, for a new player: how to start, and no empty cards", async () => {
    await page.goto(`${BASE}/app/`);
    const main = page.getByRole("main");
    await main.getByRole("heading", { level: 1, name: "Learn from your own mistakes" }).waitFor();
    await main.getByRole("button", { name: "Start a game" }).waitFor();
    // The rest of the page has loaded, and there is nothing to show in it (UX-17).
    await main.getByText("Loading…", { exact: true }).waitFor({ state: "detached" });
    if (await main.getByRole("heading", { level: 2 }).count())
      throw new Error("Home shows a new player a section with nothing in it");
    if (await main.getByRole("alert").count()) throw new Error("Home didn't load whole");
    await shot("1b-home-new", true);
    await main.getByRole("link", { name: "Change options" }).click();
    await page.waitForURL(`${BASE}/app/new`);
    await newGameForm(page).waitFor();
  });

  // A second player, so the first one's games and choices stay as the steps after this count on.
  const other = await browser.newContext({
    locale: "en-GB",
    viewport: { width: 1280, height: 860 },
    deviceScaleFactor: scale,
  });
  const newcomer = await other.newPage();
  newcomer.on("pageerror", (e) => errors.push(e.message));
  newcomer.on("console", (m) => m.type() === "error" && errors.push(`${m.text()} ${m.location().url}`));
  const homeMain = newcomer.getByRole("main");
  const startAGame = homeMain.getByRole("button", { name: "Start a game", exact: true });

  await step("the board's address with no game leads to Home", async () => {
    const res = await newcomer.request.post(`${BASE}/api/auth/sign-up/email`, {
      headers: { origin: BASE },
      data: { name: "Newcomer", email: "newcomer@example.com", password: PASSWORD },
    });
    if (!res.ok()) throw new Error(`signing up answered ${res.status()} ${await res.text()}`);
    await newcomer.goto(`${BASE}/app/play`);
    await newcomer.waitForURL(`${BASE}/app/`, { timeout: 30_000 });
    await homeMain.getByRole("heading", { level: 1, name: "Learn from your own mistakes" }).waitFor();
    // The way home is a full target (UX-23).
    const brand = await newcomer.getByRole("link", { name: "Chess Teacher" }).boundingBox();
    if (!brand || brand.height < 44) throw new Error(`the header's link home is ${brand?.height}px high`);
  });

  await step("Home, when a request fails: an alert, and Try again loads it", async () => {
    const summaryUrl = `${BASE}/api/me/practice/summary`;
    try {
      // Every request fails, the app's own retries included, until the player tries again.
      await newcomer.route(summaryUrl, (r) => r.fulfill({ status: 503, json: { error: "Unavailable" } }));
      await newcomer.goto(`${BASE}/app/`);
      const failed = homeMain.getByRole("alert").filter({ hasText: "Some of this page didn't load." });
      await failed.waitFor({ timeout: 30_000 });
      await newcomer.unroute(summaryUrl);
      await failed.getByRole("button", { name: "Try again" }).click();
      await failed.waitFor({ state: "detached" });
      await startAGame.waitFor();
    } finally {
      await newcomer.unroute(summaryUrl);
    }
  });

  await step("Start a game on Home: the board, with the choices remembered (UX-18)", async () => {
    // NEW_GAME_SETTINGS_KEY, not imported as its module pulls in the engines.
    await newcomer.evaluate(() =>
      localStorage.setItem(
        "chess-teacher.new-game-settings.v1",
        JSON.stringify({ colour: "b", opponentRating: 1300, easy: true, opening: null, thinkTime: 0 }),
      ),
    );
    // The new game is held on its way to the server, so the button can be seen waiting.
    const gamesUrl = `${BASE}/api/games`;
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await newcomer.route(gamesUrl, async (r) => {
      await answered;
      await r.continue();
    });
    try {
      const options = homeMain.getByRole("link", { name: "Change options" });
      const before = [await startAGame.boundingBox(), await options.boundingBox()];
      await startAGame.click();
      await eventually(
        async () => (await startAGame.getAttribute("aria-busy")) === "true",
        "Start a game doesn't show it is waiting, under its own name",
      );
      const during = [await startAGame.boundingBox(), await options.boundingBox()];
      if (JSON.stringify(during) !== JSON.stringify(before))
        throw new Error(`starting a game moved its buttons: ${JSON.stringify({ before, during })}`);
      await newcomer.screenshot({ path: join(outDir, "1c-home-starting.png") });
    } finally {
      answer();
    }
    await newcomer.waitForURL(`${BASE}/app/play`, { timeout: 60_000 });
    await newcomer.unroute(gamesUrl);
    await newcomer.getByRole("grid", { name: "Game board" }).waitFor();
    // Black was chosen, so White has moved and it is the player's turn.
    await newcomer.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 60_000 });
    await newcomer.waitForTimeout(500); // let the last save finish
    await newcomer.goto(`${BASE}/app/`);
    await homeMain
      .getByText("vs 1300 · you are Black · move 1", { exact: true })
      .waitFor({ timeout: 30_000 });
  });

  await step("a game in progress that fails to load is never taken for none (UX-15)", async () => {
    const activeUrl = `${BASE}/api/games?status=active`;
    const isActive = (url: URL) => url.href === activeUrl;
    const failed = homeMain.getByRole("alert").filter({ hasText: "Couldn't check for a game in progress." });
    try {
      for (const path of ["/app/play", "/app/", "/app/new"]) {
        await newcomer.route(isActive, (r) => r.fulfill({ status: 503, json: { error: "Unavailable" } }));
        await newcomer.goto(`${BASE}${path}`);
        await failed.waitFor({ timeout: 30_000 });
        if (new URL(newcomer.url()).pathname !== path) throw new Error(`${path} led to ${newcomer.url()}`);
        if (await homeMain.getByRole("button", { name: /^(Start (a )?game|New game)$/ }).count())
          throw new Error(`${path} offers a new game though the one in progress didn't load`);
        await newcomer.unroute(isActive);
        await failed.getByRole("button", { name: "Try again" }).click();
        await failed.waitFor({ state: "detached" });
        if (path === "/app/play") await newcomer.getByRole("grid", { name: "Game board" }).waitFor();
        else if (path === "/app/") await homeMain.getByRole("button", { name: "Resume game" }).waitFor();
        else {
          await homeMain.getByRole("button", { name: "Start game", exact: true }).click();
          await newcomer.getByRole("alertdialog", { name: "Start a new game?" }).waitFor();
        }
      }
    } finally {
      await newcomer.unroute(isActive);
    }
  });
  await other.close();

  await step("start a game and play 1. e4", async () => {
    // A new player's opponent starts at the default rating.
    const rating = page.getByRole("slider", { name: "Opponent rating" });
    if ((await rating.inputValue()) !== "1000")
      throw new Error("the opponent's rating doesn't start at 1000");
    // Play as and the rating show; the rest waits, closed, under More options, which names nothing
    // while every option is its default.
    if (!(await page.getByRole("radiogroup", { name: "Play as" }).isVisible()) || !(await rating.isVisible()))
      throw new Error("Play as or the opponent's rating isn't shown");
    if ((await moreOptions(page).getAttribute("aria-expanded")) !== "false")
      throw new Error("More options doesn't start closed");
    if ((await moreOptions(page).textContent()) !== "More options")
      throw new Error("More options names an option changed in a new player's form");
    if (await page.getByRole("checkbox", { name: "Punish me for my mistakes" }).isVisible())
      throw new Error("the options under More options show while it is closed");
    await page.getByRole("button", { name: "Start game" }).click();
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 60_000 });
    await page.waitForURL(`${BASE}/app/play`);
    // Select the pawn with the pointer and wait until e4 shows as a legal move, then move.
    await page.locator("#main-square-e2").click();
    await page.getByRole("gridcell", { name: /^e4, empty, you can move here$/ }).waitFor({ timeout: 5_000 });
    await page.locator("#main-square-e4").click();
    await opponentReplied(page);
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
    await shot("2-game");
  });

  await step("play 2. Nf3 with the keyboard alone (UX-100)", async () => {
    // Tab from the header until focus reaches the board.
    await page.getByRole("button", { name: "New game" }).focus();
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Tab");
      if (await page.evaluate(() => document.activeElement?.getAttribute("role") === "gridcell")) break;
    }
    await page.keyboard.press("Control+End"); // h1, bottom right from White's side
    await page.keyboard.press("ArrowLeft");
    if (!(await focusedText(page)).startsWith("g1, white knight")) {
      throw new Error(`expected focus on the g1 knight, got "${await focusedText(page)}"`);
    }
    await page.keyboard.press("Enter");
    await page.getByText(/^Picked up white knight on g1\. It can move to /).waitFor();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowLeft");
    if (!(await focusedText(page)).startsWith("f3, empty, you can move here")) {
      throw new Error(`expected f3 as a target, got "${await focusedText(page)}"`);
    }
    await shot("2b-keyboard-selected");
    await page.keyboard.press("Enter");
    // Depending on Black's first move, 2. Nf3 can itself be a lesson, revealed after Black's
    // reply in place of the move list; carry on from it.
    const yourMove = page.getByRole("status").filter({ hasText: YOUR_MOVE });
    const carryOn = page.getByRole("button", { name: "Carry on" });
    await yourMove.or(carryOn).first().waitFor({ timeout: 60_000 });
    if (await carryOn.isVisible()) await carryOn.click();
    // A move's name starts with its notation, then reads it in words (WCAG 2.5.3, UX-106).
    await page
      .locator(".moves")
      .getByRole("button", { name: /^Nf3 \(White's move 2: knight to f3\)$/ })
      .waitFor({ timeout: 30_000 });
    await opponentReplied(page, 2);
    // The board describes the last move in words (UX-106).
    await page.getByText(/^Black's last move: \w/).waitFor();
    await yourMove.waitFor({ timeout: 30_000 });
  });

  await step("Ctrl+Z inside a confirm dialog leaves the game alone (ARCH-042)", async () => {
    const moves = page.locator(".moves").getByRole("button", { name: /\(\w+'s move \d+: / });
    const before = await moves.allTextContents();
    if (before.length < 4) throw new Error(`expected four moves played, found ${before.length}`);
    await page.getByRole("button", { name: "New game" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Start a new game?" });
    await dialog.waitFor();
    if ((await focusedText(page)) !== "Keep playing") throw new Error("the safe choice isn't focused");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(500); // give an undo the time to show
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    const after = await moves.allTextContents();
    if (after.join(" ") !== before.join(" "))
      throw new Error(`the moves went from "${before.join(" ")}" to "${after.join(" ")}"`);
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor();
  });

  await step("the moves panel's Undo and Redo take back a move and play it again", async () => {
    await page.getByRole("heading", { name: "Moves", level: 2, exact: true }).waitFor();
    await page.getByText(/^Play normally\. If a mistake comes back to bite you/).waitFor();
    await page
      .getByText(/^With a keyboard: Tab to the board, the arrow keys to move between squares/)
      .waitFor();
    const undo = page.getByRole("button", { name: "Undo", exact: true });
    const redo = page.getByRole("button", { name: "Redo", exact: true });
    if ((await undo.getAttribute("aria-keyshortcuts")) !== "Control+Z Meta+Z")
      throw new Error("Undo doesn't announce its shortcuts");
    if ((await redo.getAttribute("aria-keyshortcuts")) !== "Control+Shift+Z Meta+Shift+Z Control+Y")
      throw new Error("Redo doesn't announce its shortcuts");
    if (!(await undo.isEnabled()) || (await redo.isEnabled()))
      throw new Error("expected Undo on and Redo off with nothing undone");
    // Headless Chromium on Linux isn't an Apple platform, so the tooltip shows Ctrl.
    // The earlier steps used the keyboard, so focus shows the tooltip (UX-23: hover or keyboard focus).
    await undo.focus();
    await page
      .getByRole("tooltip")
      .filter({ hasText: /^Undo\s*Ctrl\+Z$/ })
      .waitFor({ timeout: 5_000 });
    await page.keyboard.press("Escape");
    const moves = page.locator(".moves").getByRole("button", { name: /\(\w+'s move \d+: / });
    const before = await moves.allTextContents();
    await undo.click();
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
    // The player's move and the reply both go.
    await moves.nth(before.length - 2).waitFor({ state: "detached" });
    if ((await moves.count()) !== before.length - 2)
      throw new Error(`undo left ${await moves.count()} of ${before.length} moves`);
    if (!(await redo.isEnabled())) throw new Error("Redo is off after an undo");
    await redo.click();
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
    await moves.nth(before.length - 1).waitFor();
    const after = await moves.allTextContents();
    if (after.join(" ") !== before.join(" "))
      throw new Error(`redo played "${after.join(" ")}", not "${before.join(" ")}"`);
    if (await redo.isEnabled()) throw new Error("Redo is still on with nothing left to redo");
  });

  await step("new game mid-game asks first, in a dialog (UX-15)", async () => {
    await page.getByRole("button", { name: "New game" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Start a new game?" });
    await dialog.waitFor();
    if ((await focusedText(page)) !== "Keep playing") throw new Error("the safe choice isn't focused");
    await shot("2c-new-game-dialog");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "New game" }).click();
    await dialog.getByRole("button", { name: "Start a new game" }).click();
    await newGameForm(page).waitFor();
    // The warning starts ticked; its label unticks and reticks it.
    await openMoreOptions(page);
    const warnText = "Warn me when my opponent spots a weakness";
    const warn = page.getByRole("checkbox", { name: warnText });
    if (!(await warn.isChecked())) throw new Error("the warning checkbox doesn't start ticked");
    await page.getByText(warnText).click();
    if (await warn.isChecked()) throw new Error("the warning checkbox didn't untick");
    await page.getByText(warnText).click();
    if (!(await warn.isChecked())) throw new Error("the warning checkbox didn't tick");
    await shot("2d-new-game-settings");
    await page.getByRole("button", { name: "Back to the current game" }).click();
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
  });

  await step("choose an opening: the line is played, named, and undo stops at its end", async () => {
    await page.getByRole("button", { name: "New game" }).click();
    await page
      .getByRole("alertdialog", { name: "Start a new game?" })
      .getByRole("button", { name: "Start a new game" })
      .click();
    await newGameForm(page).waitFor();
    await openMoreOptions(page);
    // Random colour has no openings, and says why.
    await page
      .getByRole("radiogroup", { name: "Play as" })
      .getByRole("radio", { name: "Random" })
      .check({ force: true });
    await page.getByText("Play as White or Black to choose an opening.").waitFor();
    await page
      .getByRole("radiogroup", { name: "Play as" })
      .getByRole("radio", { name: "White" })
      .check({ force: true });
    const field = page.getByRole("button", { name: /^No opening/ });
    await field.click();
    await shot("2e-opening-select");
    await page.getByRole("option", { name: /^Italian Game/ }).click();
    await page.getByText("Develop quickly, fight for the centre and castle early.").first().waitFor();
    // Its page opens in a new tab, so the choices here stay as they are, and says so (UX-36).
    const readMore = page.getByRole("link", { name: "Read more (opens in a new tab)" });
    await readMore.waitFor();
    if (
      (await readMore.getAttribute("target")) !== "_blank" ||
      !/noopener/.test((await readMore.getAttribute("rel")) ?? "")
    )
      throw new Error("the opening's Read more doesn't open in a new tab");
    await page.getByRole("button", { name: "Start game" }).click();
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
    // The opening is named from the moves played, and its page opens in a new tab, so the game
    // stays where it is (UX-112, UX-113).
    const opening = page.getByRole("link", { name: /^Italian Game.* \(opens in a new tab\)$/ });
    await opening.waitFor({ timeout: 30_000 });
    if ((await opening.getAttribute("target")) !== "_blank")
      throw new Error("the game's opening doesn't open its page in a new tab");
    // On a phone it shows with the drawer put away: it sits above the list of moves, which scrolls.
    const desktop = page.viewportSize();
    try {
      await page.setViewportSize({ width: 375, height: 667 });
      const handle = page.getByRole("button", { name: "Moves", exact: true });
      if ((await handle.getAttribute("aria-expanded")) !== "false") await handle.click();
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
      // Inside the drawer's body, which clips what it can't show, and on top there: in the
      // viewport isn't enough, as the body can cut the line off or the board can cover it.
      const body = page.locator(`[id="${(await handle.getAttribute("aria-controls")) ?? ""}"]`);
      const [box, bodyBox] = await Promise.all([opening.boundingBox(), body.boundingBox()]);
      const onTop = await opening.evaluate((link) => {
        const { x, y, width, height } = link.getBoundingClientRect();
        return link.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
      if (
        !box ||
        !bodyBox ||
        box.y < bodyBox.y ||
        box.y + box.height > bodyBox.y + bodyBox.height ||
        box.y + box.height > 667 ||
        !onTop
      )
        throw new Error(
          `the game's opening isn't in view on a phone with the drawer put away (${JSON.stringify({ box, bodyBox, onTop })})`,
        );
      await shot("2f-opening-game-phone");
    } finally {
      if (desktop) await page.setViewportSize(desktop);
    }
    // 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 are on the move list already, and it is White's move 4.
    const played = (
      await page
        .locator(".moves")
        .getByRole("button", { name: /\(\w+'s move \d+: / })
        .allTextContents()
    ).join(" ");
    if (!/Bc4/.test(played) || !/Bc5/.test(played))
      throw new Error(`the Italian line isn't on the board: ${played}`);
    // Undo is off: the player has not moved, and the line is not theirs to take back.
    const undo = page.getByRole("button", { name: "Undo" });
    if (await undo.isEnabled()) throw new Error("undo is on at the end of a chosen opening");
    await shot("2f-opening-game");
  });

  await step("reload: still signed in, game resumes from the server", async () => {
    await page.waitForTimeout(500); // let the last save finish
    await page.reload();
    await opponentReplied(page);
  });

  await step("the new game form's address, mid-game: starting a game still asks first (UX-15)", async () => {
    await page.goto(`${BASE}/app/new`);
    await newGameForm(page).waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Start game" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Start a new game?" });
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Keep playing" }).click();
    await page.waitForURL(`${BASE}/app/play`);
    await opponentReplied(page);
  });

  await step("reveal: the lesson straight away, naming the move that caused it", async () => {
    await postGame(page, gameBody(atTrigger.state, { lessonId: lesson.id }));
    await page.reload();
    const mistake = moveText(lessonMove(lesson), "en-GB");
    await page.getByRole("button", { name: `Rewind to before ${mistake}` }).waitFor({ timeout: 30_000 });
    // The line under the headline names the move; nothing asks the player to find it.
    await page
      .locator(".reveal p")
      .filter({ hasText: onPage(mistake) })
      .first()
      .waitFor();
    await expectNoSearch(page);
    await shot("3-reveal", true);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    await shot("3-reveal-dark", true);
    await page.emulateMedia({ colorScheme: null });
  });

  await step("reveal: AI explanation, futures", async () => {
    await page.getByText("Your coach", { exact: true }).waitFor({ timeout: 30_000 });
    // The swing, from the lesson's own figures: game-07's first lesson is diagnosed and lost 10
    // points or more, so a lesson without it fails here rather than leaving this unchecked.
    const loss = lessonLoss(lesson);
    if (!loss) throw new Error(`game-07's first lesson has no swing to show (${lesson.source})`);
    const swing = lessonSwing(page);
    await swing.waitFor();
    for (const shown of [`${loss.after}%`, `${loss.before}%`, `${loss.points} points lost`])
      await swing.getByText(shown, { exact: true }).waitFor();
    await swing.getByText(new RegExp(`^Your move, .+: ${loss.after}% winning chances\\.$`)).waitFor();
    const better = lessonBestSan(lesson);
    const betterButton = swing.getByRole("button", { name: `${better} (`, exact: false });
    if ((await swing.getByRole("button").count()) !== 1 || !(await betterButton.count()))
      throw new Error(`the swing's only button isn't the better move, ${better}`);
    await betterButton.click();
    // It shows the better move on a board, as every move button does.
    const title = moveText(
      { moveNumber: fullmoveOf(lesson.fenBefore), colour: lesson.userColour, san: better },
      "en-GB",
    );
    await page
      .getByRole("dialog", { name: title })
      .getByRole("grid", { name: `Board before ${title}` })
      .waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: title }).waitFor({ state: "hidden" });
    await page.getByText(/^\(Sample\)/).waitFor();
    await page.getByText(/What it (allowed|missed)/).waitFor();
    // The sample quotes the engine's line: one button for all of it, stepped through in one popover.
    await page
      .getByRole("button", { name: /'s move .*'s move / })
      .first()
      .click();
    const line = page.getByRole("dialog", { name: /^Moves .+ to .+$/ });
    await line.getByText("Before the move").waitFor();
    await line.getByRole("button", { name: "Forward" }).click();
    await line.getByText(/^Move 1 of \d+$/).waitFor();
    await shot("4a-reveal-line");
    await page.keyboard.press("Escape");
    await line.waitFor({ state: "hidden" });
    await page.locator("figcaption").filter({ hasText: "What happened" }).waitFor();
    await expectTabbableBoards(page, ["main"]);
    await page.getByRole("button", { name: "Forward" }).click();
    await page.getByRole("button", { name: "Forward" }).click();
    await shot("4-reveal-explain", true);
  });

  await step("rate the lesson", async () => {
    await page.getByRole("button", { name: "No, it didn't make sense" }).click();
    await page.getByLabel("What didn't make sense?").fill("smoke test comment");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByText(/Thanks: that helps/).waitFor();
  });

  await step("rewind to before the mistake", async () => {
    await page.getByRole("button", { name: /^Rewind to before/ }).click();
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 60_000 });
    const rows = await page.locator(".moves li").count();
    if (rows !== Math.ceil(lesson.ply / 2))
      throw new Error(`expected ${Math.ceil(lesson.ply / 2)} rows, got ${rows}`);
  });

  await step("resign after rewinding: the review shows the earlier try as a branch", async () => {
    await page.getByRole("button", { name: "Resign" }).click();
    await page.getByRole("button", { name: "Resign game" }).click();
    await page.getByRole("heading", { name: "Game review" }).waitFor();
    await page.getByText(/^Your earlier try from /).waitFor();
    await shot("4b-review-branch", true);
    // Its lesson puts the board on that earlier try, until the player goes back to the game.
    // The board's side of the game layout: the first of <main>'s two parts, the panel second.
    const boardSide = page.locator("main > div").first();
    await page
      .locator(LESSON_ROWS)
      .filter({ hasText: onPage(moveText(lessonMove(lesson), "en-GB")) })
      .click();
    // The lines part at the mistake: the rewind cut the game back to just before it.
    await boardSide
      .getByText(onPage(`Your earlier try from ${moveText(lessonMove(lesson), "en-GB")}`), { exact: true })
      .waitFor();
    // From the end of the earlier try, back to the game lands where the two lines part.
    const replay = page.getByRole("group", { name: "Step through the game" });
    await replay.getByRole("button", { name: "End" }).click();
    await replay
      .getByText(onPage(lastMoveText(atTrigger.state.startFen, atTrigger.state.moves)), { exact: true })
      .waitFor();
    await boardSide.getByRole("button", { name: "Back to the game" }).click();
    await boardSide.getByText(/^Your earlier try from /).waitFor({ state: "detached" });
    const parted = atTrigger.state.moves.slice(0, lesson.ply - plyOf(atTrigger.state.startFen));
    await replay.getByText(onPage(lastMoveText(atTrigger.state.startFen, parted)), { exact: true }).waitFor();
  });

  await step("resign a game with no lessons: no praise (UX-30)", async () => {
    await postGame(page, gameBody({ ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"] }));
    await page.reload();
    await page.getByRole("button", { name: "Resign" }).click();
    await page.getByRole("button", { name: "Resign game" }).click();
    await page.getByText("No clear mistakes found in the moves you played.").waitFor();
  });

  await step("resign a game and review it", async () => {
    await postGame(page, gameBody(end));
    await page.reload();
    await page.getByRole("button", { name: "Resign" }).click();
    await page.getByRole("alertdialog", { name: "Resign this game?" }).waitFor();
    await page.getByRole("button", { name: "Resign game" }).click();
    await page.getByRole("heading", { name: "Game review" }).waitFor();
    await page.getByText("You resigned.").first().waitFor();
    // The game just finished has its actions above its review, as a past game's page does, but
    // no deleting it.
    await page.getByRole("button", { name: "Actions for this game" }).click();
    const finishedActions = page.getByRole("menu", { name: "Actions for this game" });
    for (const name of ["Download PGN", "Copy PGN"])
      await finishedActions.getByRole("menuitem", { name }).waitFor();
    if (await finishedActions.getByRole("menuitem", { name: "Delete game" }).count())
      throw new Error("the game just finished offers deleting it");
    await page.keyboard.press("Escape");
    await finishedActions.waitFor({ state: "hidden" });
    // A closed lesson row is its summary and its rule, no taller: its closed panel takes no room,
    // so its skeleton, the same summary and rule, comes at its size (UX-27).
    const closedRowsFit = async (when: string) => {
      const over = await page.locator(LESSON_ROWS).evaluateAll((triggers) =>
        triggers.flatMap((trigger) => {
          const row = trigger.parentElement;
          if (!row || trigger.getAttribute("aria-expanded") !== "false") return [];
          const rule = parseFloat(getComputedStyle(row).borderBottomWidth);
          const extra = row.getBoundingClientRect().height - trigger.getBoundingClientRect().height - rule;
          return Math.abs(extra) > 0.5 ? [extra] : [];
        }),
      );
      if ((await page.locator(LESSON_ROWS).count()) === 0) throw new Error("the review has no lesson rows");
      if (over.length > 0)
        throw new Error(`${when}, closed lesson rows are taller than their summary by ${over.join(", ")}px`);
    };
    await closedRowsFit("before any opens");
    const firstRow = page.locator(LESSON_ROWS).first();
    await firstRow.click();
    await shot("5-review", true);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    await shot("5-review-dark", true);
    // Closed again, it is as tall as it was before it opened.
    await firstRow.click();
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    await closedRowsFit("once one has opened and closed");
    await shot("5-review-closed-dark", true);
    await page.emulateMedia({ colorScheme: null });
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    await shot("5-review-closed", true);

    // The player's moves in the move table carry the engine's verdict on them (UX-115 to UX-120),
    // as the core judges the saved lines: a star on each best move, an arrow on each costly
    // one, a lesson's move its lesson's mark only, and nothing on a silent move.
    const lessonsAt = new Set(lessonsOnLine(end, end.line).map((l) => l.ply - plyOf(end.startFen)));
    const judged = moveVerdicts(end, end).filter((v) => !lessonsAt.has(v.index));
    const table = page.locator(".review .moves");
    const counted = {
      best: await table.getByRole("button", { name: /\(best move\)$/ }).count(),
      costly: await table.getByRole("button", { name: /\(a costly move\)$/ }).count(),
      stars: await table.locator('[data-mark="best"]').count(),
      arrows: await table.locator('[data-mark="costly"]').count(),
    };
    const best = judged.filter((v) => v.kind === "best").length;
    const costly = judged.filter((v) => v.kind === "costly").length;
    const expected = { best, costly, stars: best, arrows: costly };
    if (JSON.stringify(counted) !== JSON.stringify(expected))
      throw new Error(`the move table marks ${JSON.stringify(counted)}, not ${JSON.stringify(expected)}`);
    // With the totals right, each mark on its own move makes them land exactly where judged.
    for (const v of judged) {
      if (v.kind !== "best" && v.kind !== "costly") continue;
      const cell = tableMove(page, end.startFen, v.index).locator("xpath=..");
      if ((await cell.locator(`[data-mark="${v.kind}"]`).count()) !== 1)
        throw new Error(`move ${v.index} in the table lacks its ${v.kind} mark: ${await cell.innerHTML()}`);
    }
    // A mark never makes its row taller: every row is as tall as a row with none.
    const heights = await table
      .locator("li")
      .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
    if (Math.max(...heights) - Math.min(...heights) > 0.5)
      throw new Error(
        `the move table's rows are from ${Math.min(...heights)} to ${Math.max(...heights)}px tall`,
      );
    // A lesson's move, selected in the table, offers its lesson under it, which opens scrolled
    // to and focused, where it stays once the lesson open above it (the first, opened above)
    // has closed. Its own row, which a lesson's move after the first is.
    const lessonMoves = table.getByRole("button", { name: /\(a lesson: a (mistake|missed chance)\)$/ });
    if ((await lessonMoves.count()) >= 2) {
      await lessonMoves.last().click();
      await verdictPanel(page).getByRole("button", { name: "See its lesson", exact: true }).click();
      const target = page.locator(`${LESSON_ROWS}[aria-expanded="true"]`).first();
      await target.waitFor();
      await page.waitForTimeout(300);
      if (!(await target.evaluate((el) => el === document.activeElement)))
        throw new Error(`showing a lesson left focus on "${await focusedText(page)}", not its row`);
      const panel = await page.getByRole("complementary", { name: "Game review", exact: true }).boundingBox();
      const box = await target.boundingBox();
      if (!panel || !box || box.y < panel.y || box.y + box.height > panel.y + panel.height)
        throw new Error(`the lesson shown is out of view: ${JSON.stringify({ box, panel })}`);
    } else
      console.log(
        `  (a lesson's move shown from the table: the game has ${await lessonMoves.count()} lessons on its line, not 2)`,
      );
  });

  await step(
    "replay the reviewed game: step through it, and see a lesson's mistake on the board",
    async () => {
      const replay = page.getByRole("group", { name: "Step through the game" });
      // The board's side of the game layout: the first of <main>'s two parts, the panel second.
      const boardSide = page.locator("main > div").first();
      const mistake = onPage(moveText(lessonMove(lesson), "en-GB"));
      const played = new Game(end.startFen, end.moves).chess.history({ verbose: true });
      const finalMove = onPage(lastMoveText(end.startFen, end.moves));
      await replay.getByRole("button", { name: "Start" }).click();
      await replay.getByText("Start", { exact: true }).waitFor();
      // Focus is on the stepper, not the board or a field, so the keys step the replay.
      await page.keyboard.press("ArrowRight");
      await replay.getByText(onPage(`1. ${played[0]!.san}`), { exact: true }).waitFor();
      await page.keyboard.press("End");
      await replay.getByText(finalMove, { exact: true }).waitFor();
      // The balance of power moves the replay too, and reads where it is in words.
      const balance = page.getByRole("slider", { name: "Balance of power, move by move" });
      await balance.focus();
      await page.keyboard.press("Home");
      await replay.getByText("Start", { exact: true }).waitFor();
      const said = await balance.getAttribute("aria-valuetext");
      if (said !== "Start: About even") throw new Error(`balance of power reads ${said}`);
      await page.keyboard.press("End");
      await replay.getByText(finalMove, { exact: true }).waitFor();
      // The graph marks each lesson's move and, the lesson revealed, the move that punished it;
      // the move list marks the move played at full strength.
      for (const mark of ["mistake", "punished"])
        if ((await boardSide.locator(`[data-mark="${mark}"]`).count()) === 0)
          throw new Error(`the balance of power has no "${mark}" mark`);
      if ((await page.locator('.review [data-mark="full-strength"]').count()) === 0)
        throw new Error("the move list marks no move played at full strength");
      // Opening a lesson puts the board just before its mistake, and says so under it.
      // The lesson's own row, a disclosure, not its move in the move table.
      const row = page.locator(LESSON_ROWS).filter({ hasText: mistake });
      if ((await row.getAttribute("aria-expanded")) === "true") await row.click();
      await row.click();
      await boardSide.getByText(mistake, { exact: true }).waitFor();
      // The move played and the lesson's better move are both drawn, and the caption names each.
      const [yours, better] = [lesson.userMove, lesson.bestMove].map(
        (uci) => new Game(lesson.fenBefore).push(uci).san,
      );
      const caption = boardSide.getByText(onPage(`Red: ${yours}, yours. Green: ${better}, better.`), {
        exact: true,
      });
      await caption.waitFor();
      const drawn = await boardSide.locator('.board-visual path[marker-end*="-arrowhead-"]').count();
      if (drawn !== 2) throw new Error(`the replay draws ${drawn} arrows before a mistake, not 2`);
      await shot("5b-replay", true);
      // On the narrowest phone the board holds still as the caption comes and goes, and the caption
      // is one line, all the room a touch screen, with no key hint, keeps for it (UX-27, UX-101).
      const desktop = page.viewportSize();
      try {
        await page.setViewportSize({ width: 320, height: 667 });
        const handle = page.getByRole("button", { name: "Game review", exact: true });
        if ((await handle.getAttribute("aria-expanded")) !== "false") await handle.click();
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
        const board = boardSide.locator("[data-board-id]");
        await replay.getByRole("button", { name: "Back", exact: true }).click();
        await caption.waitFor({ state: "detached" });
        const without = JSON.stringify(await board.boundingBox());
        await replay.getByRole("button", { name: "Forward", exact: true }).click();
        await caption.waitFor();
        const withCaption = JSON.stringify(await board.boundingBox());
        if (withCaption !== without)
          throw new Error(`the arrows' caption moved the board from ${without} to ${withCaption}`);
        const lines = await caption.evaluate(
          (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
        );
        if (lines > 1.5) throw new Error("the arrows' caption wraps on a 320px screen");
      } finally {
        if (desktop) await page.setViewportSize(desktop);
      }
      // With the lesson closed, the note under the board opens it again.
      await row.click();
      // The opponent's move just before it was played at full strength, to punish an earlier one.
      await boardSide.getByText(/^Played at full strength, to punish /).waitFor();
      await boardSide.getByRole("button", { name: "Show lesson" }).click();
      await page
        .locator(".review")
        .getByRole("button", { expanded: true })
        .filter({ hasText: mistake })
        .waitFor();
      // The move list's marks are explained in words, pressed open rather than hovered (UX-23).
      const about = page.locator(".review").getByRole("button", { name: "What do the marks mean?" });
      await about.click();
      const legend = page.getByRole("dialog", { name: "What the marks mean" });
      await legend.waitFor();
      const meanings = {
        [CONSEQUENCE]: ["A lesson: a mistake you made", "Your opponent's move that punished it"],
        [MISSED_CHANCE]: ["A lesson: a chance you missed", "Your opponent's move that took that chance away"],
      };
      const fullStrength = "A move your opponent played at full strength, to punish a mistake";
      // A best or costly move with no lesson has its verdict's mark, so the legend explains it
      // too (UX-120); a game with best lines has no candidate.
      const verdictMarks = {
        best: "Best: the engine's own choice",
        costly: "A costly move: it lost 10 or more points of winning chances",
      };
      const lessonsAt = new Set(lessonsOnLine(end, end.line).map((l) => l.ply - plyOf(end.startFen)));
      const marked = new Set<string>(
        moveVerdicts(end, end).flatMap((v) => (lessonsAt.has(v.index) ? [] : [v.kind])),
      );
      const entries = (await legend.getByRole("listitem").allTextContents()).map((t) => t.trim());
      // The lesson was revealed, so its move and the one that punished it are both marked.
      for (const expected of [...meanings[lesson.kind], fullStrength])
        if (!entries.includes(expected)) throw new Error(`the legend lacks "${expected}": ${entries}`);
      // The game's moves leave the opening book early, so that mark is on the move list too.
      const leftBook = "The move that left the opening book";
      if (!entries.includes(leftBook)) throw new Error(`the legend lacks "${leftBook}": ${entries}`);
      for (const [kind, meaning] of Object.entries(verdictMarks))
        if (marked.has(kind) !== entries.includes(meaning))
          throw new Error(`the legend ${marked.has(kind) ? "lacks" : "has"} "${meaning}": ${entries}`);
      const known = [
        ...Object.values(meanings).flat(),
        fullStrength,
        leftBook,
        ...Object.values(verdictMarks),
      ];
      if (entries.some((e) => !known.includes(e)) || new Set(entries).size !== entries.length)
        throw new Error(`the legend reads ${entries}`);
      await shot("5c-move-marks-legend");
      await page.keyboard.press("Escape");
      await legend.waitFor({ state: "detached" });
      if (!(await about.evaluate((el) => el === document.activeElement)))
        throw new Error(`closing the legend left focus on "${await focusedText(page)}", not its trigger`);
    },
  );

  /** Saves `body` as a finished game, and returns its id, to review it and delete it after. */
  const postFinished = (body: object) =>
    page.evaluate(
      async (b) => {
        const r = await fetch("/api/games", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(b),
        });
        if (!r.ok) throw new Error(`POST /api/games: ${r.status}`);
        return ((await r.json()) as { id: string }).id;
      },
      { ...body, finished: true },
    );
  const deleteGame = (id: string) =>
    page.evaluate(async (gameId) => {
      const r = await fetch(`/api/games/${gameId}`, { method: "DELETE" });
      if (!r.ok) throw new Error(`DELETE /api/games/${gameId}: ${r.status}`);
    }, id);
  /**
   * The gap from `top` to the review's actions under the panel below the move table, both read in
   * the same frame, once nothing is animating: what moves if the panel grows or shrinks under it.
   * Read in one frame, as pressing a button can scroll it into view, which `top`'s own y would count.
   * With `whilePending` it is read while a button waits on its action: that button's spinner turns
   * until the action ends (UX-12), so it alone isn't waited for.
   */
  const gapUnder = async (top: Locator, { whilePending = false } = {}) => {
    const on = top.page();
    const below = on.locator(".review .actions");
    if ((await below.count()) !== 1) throw new Error("the review has no actions under its move table");
    await on.waitForFunction(
      (pending) =>
        document
          .getAnimations()
          .every(
            (a) =>
              a.playState !== "running" ||
              (pending &&
                a instanceof CSSAnimation &&
                a.animationName === "spin" &&
                a.effect instanceof KeyframeEffect &&
                !!a.effect.target?.closest('button[aria-busy="true"]')),
          ),
      whilePending,
    );
    const handle = await top.elementHandle();
    if (!handle) throw new Error("what the gap is measured from is gone");
    return below.evaluate((h, r) => h.getBoundingClientRect().top - r.getBoundingClientRect().top, handle);
  };
  /**
   * Where the move table is on the screen: what moves if the table jumps, whether the review
   * scrolled under it or, on a phone, the whole drawer moved with the board's column above it.
   */
  const tableOnScreen = (on: Page) =>
    on.locator(".review .moves").evaluate((table) => table.getBoundingClientRect().top);
  /** The height of the board's column (on a phone, what the drawer is anchored under). */
  const boardColumn = (on: Page) =>
    on
      .locator("main > div")
      .first()
      .evaluate((column) => column.getBoundingClientRect().height);
  /** Whether `el` is wholly in view in the review's panel, which scrolls it (a drawer on a phone). */
  const inPanelView = async (el: Locator) => {
    const box = await el.boundingBox();
    const panel = await el
      .page()
      .getByRole("complementary", { name: "Game review", exact: true })
      .boundingBox();
    return !!box && !!panel && box.y >= panel.y - 0.5 && box.y + box.height <= panel.y + panel.height + 0.5;
  };
  /**
   * Fails unless, once a move pressed in the table has shown its panel, both the move and the
   * panel's sentence are in view: the review scrolls to show the panel, but never so far that the
   * move pressed leaves the view (UX-25).
   */
  const shownWithMove = async (move: Locator, sentence: Locator, what: string) => {
    await move.page().waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    if (!(await inPanelView(sentence))) throw new Error(`${what}: its panel is out of view once pressed`);
    if (!(await inPanelView(move)))
      throw new Error(`${what}: the move pressed left the view to show its panel`);
  };
  /**
   * Scrolls the review, by the box that scrolls it (a drawer on a phone), to its top or its very
   * end, and focuses `move` in its move table without scrolling, to be pressed from the keyboard.
   */
  const scrollReview = async (move: Locator, to: "top" | "end", what: string) => {
    await move.evaluate((el, end) => {
      const table = el.closest(".moves");
      for (let at = table?.parentElement; at; at = at.parentElement) {
        const { overflowY } = getComputedStyle(at);
        if ((overflowY === "auto" || overflowY === "scroll") && at.scrollHeight > at.clientHeight) {
          at.scrollTop = end ? at.scrollHeight : 0;
          el.focus({ preventScroll: true });
          return;
        }
      }
      throw new Error("the review does not scroll");
    }, to === "end");
    if (!(await move.evaluate((el) => el === document.activeElement)))
      throw new Error(`${what} could not be focused`);
  };
  /** The blank space between the panel under the move table and the review's actions under it. */
  const blankUnder = async (panel: Locator) => {
    const on = panel.page();
    await on.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    const handle = await panel.elementHandle();
    if (!handle) throw new Error("the panel under the move table is gone");
    return on
      .locator(".review .actions")
      .evaluate((a, p) => a.getBoundingClientRect().top - p.getBoundingClientRect().bottom, handle);
  };
  /** Most of the blank space a one-line panel may have under it: the actions' own gap, not a hold. */
  const BLANK_UNDER = 120;
  /**
   * Selects `move`, whose panel is one line, from the keyboard with the review scrolled to its top,
   * away from its end, and fails if blank space is left under the panel, before the review's
   * actions: a taller panel's height is held only where giving it up would move the table (UX-27).
   */
  const selectAwayFromEnd = async (
    move: Locator,
    panel: Locator,
    shows: () => Promise<void>,
    what: string,
  ) => {
    await scrollReview(move, "top", what);
    await move.page().keyboard.press("Enter");
    await shows();
    const blank = await blankUnder(panel);
    if (blank >= BLANK_UNDER)
      throw new Error(`selecting ${what} away from the review's end leaves ${blank}px blank under its panel`);
  };
  /**
   * Selects `move` in the move table with the review scrolled to its very end, where a panel
   * under the table that shortened would shorten the review and pull the table down, and fails if
   * the table moved (UX-27). There the table is above the view, so the move is pressed from the
   * keyboard, focused without scrolling: the selection changes with the review where it is, as
   * when stepping with the keys. The table is measured on the screen, so on a phone a drawer
   * moved by the board's column above it fails too, as does the column changing height.
   */
  const selectAtEnd = async (move: Locator, shows: () => Promise<void>, what: string) => {
    const on = move.page();
    await scrollReview(move, "end", what);
    // At its end the review shows its last part, with no empty space after it to scroll into.
    if (!(await inPanelView(on.locator(".review .actions"))))
      throw new Error("scrolled to its end, the review shows empty space, not its actions");
    const top = await tableOnScreen(on);
    const column = await boardColumn(on);
    await on.keyboard.press("Enter");
    await shows();
    await on.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    const now = await tableOnScreen(on);
    const columnNow = await boardColumn(on);
    if (Math.abs(columnNow - column) > 0.5)
      throw new Error(`selecting ${what} changed the board's column from ${column}px to ${columnNow}px tall`);
    if (Math.abs(now - top) > 0.5) throw new Error(`selecting ${what} moved the table from ${top} to ${now}`);
  };
  /** A costly move's sentence in the panel, in words. */
  const COSTLY_SAID = /^Move \d+, .+: \d+ points of winning chances lost\. .+ was better\.$/;
  /** A checked candidate's sentence, in words: best, or not costly and the engine's choice (UX-127). */
  const CHECKED_SAID = /^Move \d+, .+: checked, (best|not costly\. .+ was the engine's choice)\.$/;
  /** The difference at the end of a costly move's comparison. */
  const DIFFERENCE =
    /^With .+, the engine gave you \d+% winning chances\. After .+, \d+%\. \d+ points lost\.$/;
  /** That the difference adds up: the points are the difference of the percentages shown. */
  const addsUp = (said: string) => {
    const [, was, now, lost] = said.match(/(\d+)% winning chances\. After .+, (\d+)%\. (\d+) points/) ?? [];
    if (Number(was) - Number(now) !== Number(lost) || Number(lost) < 10)
      throw new Error(`the difference doesn't add up: ${said}`);
  };
  /** The engine's script, which a worker loads when the page first searches. */
  const ENGINE_SCRIPT = "**/stockfish/stockfish-19-lite-single.js";
  /** The engine's first search on the device starts its worker and measures it: allow for that. */
  const SEARCH_TIMEOUT = 180_000;
  /**
   * Holds the engine's script, as a route for `ENGINE_SCRIPT` installed before the page loads,
   * until released, so a search started meanwhile waits and can be measured while it does.
   * `measured` fails unless the script was asked for and held, and the search was still waiting
   * once measured: a measurement that can't have been taken fails, not passes. `release` resolves
   * once the held requests have gone on, so the route can be removed after it: removed before,
   * a held request would be handled twice.
   */
  const holdEngine = () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const going: Promise<void>[] = [];
    return {
      route: (route: Route) => {
        const on = held.then(() => route.continue());
        going.push(on);
        // A failure is thrown by `release`, in the step, not here, where it would end the run.
        return on.catch(() => {});
      },
      release: async () => {
        release();
        await Promise.all(going);
      },
      measured: (waiting: boolean, where: string) => {
        if (going.length === 0)
          throw new Error(`${where}: the engine's script was not held, the search may have ended`);
        if (!waiting)
          throw new Error(`${where}: the search ended while the engine was held, before it was measured`);
        console.log(`  · ${where}: measured with the engine's script held (asked ${going.length} times)`);
      },
    };
  };

  await step(
    "review a game with no lessons: a costly move selected in the move table shows its comparison under it, a silent move the engine's choice",
    async () => {
      // The same game with no lessons, saved finished, so its costly moves carry their own mark,
      // not a lesson's. Deleted after, so the games list the steps after count is as it was.
      const bare = { ...end, lessons: [], resigned: true };
      const verdicts = moveVerdicts(bare, bare);
      const costlyAt = verdicts.flatMap((v) => (v.kind === "costly" ? [v.index] : []));
      const bestAt = verdicts.find((v) => v.kind === "best")?.index;
      const silent = verdicts.find((v) => v.kind === "silent");
      const silentAt = silent?.index;
      const firstCostly = costlyAt[0];
      if (firstCostly === undefined || bestAt === undefined || silent === undefined || silentAt === undefined)
        throw new Error(
          `the recorded game lacks a costly, a best or a silent move: ${[costlyAt, bestAt, silentAt]}`,
        );
      const id = await postFinished(gameBody(bare));
      const desktop = page.viewportSize();
      try {
        await page.goto(`${BASE}/app/games/${id}`);
        await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
        // Each costly move has the arrow, and says so in its name (UX-120).
        const table = page.locator(".review .moves");
        const named = table.getByRole("button", { name: /\(a costly move\)$/ });
        await named.first().waitFor();
        const arrows = await table.locator('[data-mark="costly"]').count();
        if ((await named.count()) !== costlyAt.length || arrows !== costlyAt.length)
          throw new Error(
            `the table marks ${await named.count()} (${arrows}) costly moves, not ${costlyAt.length}`,
          );
        const panel = verdictPanel(page);
        const costlyMove = tableMove(page, bare.startFen, firstCostly);
        if (!/\(a costly move\)$/.test((await costlyMove.textContent()) ?? ""))
          throw new Error(
            `move ${firstCostly} in the table isn't named costly: ${await costlyMove.textContent()}`,
          );
        await costlyMove.click();
        // Its verdict, then what happened beside the engine's line, labelled, shown at once as
        // the move is selected, and in view (UX-117, UX-119).
        const sentence = panel.locator("[data-sentence]");
        await panel.getByText(COSTLY_SAID).waitFor();
        if (!(await inPanelView(sentence)))
          throw new Error("the costly move's panel is out of view once selected");
        // Set apart from the table, a group of its own (UX-49).
        const tableEnd = await table.evaluate((el) => el.getBoundingClientRect().bottom);
        const panelTop = (await panel.boundingBox())?.y ?? tableEnd;
        if (panelTop - tableEnd < 16)
          throw new Error(`the panel sits ${panelTop - tableEnd}px under the move table, not 16px or more`);
        const captions = (await panel.locator("figcaption").allTextContents()).map((t) => t.trim());
        for (const caption of ["Your line", "The engine's line"])
          if (!captions.includes(caption)) throw new Error(`the comparison lacks "${caption}": ${captions}`);
        // The difference's room is kept from the start, so stepping moves nothing on the page (UX-27).
        const difference = panel.getByText(DIFFERENCE);
        const lines = panel.getByRole("group", { name: "Step through both lines", exact: true });
        const before = await gapUnder(sentence);
        await lines.getByRole("button", { name: "Forward", exact: true }).click();
        await lines.getByRole("button", { name: "End", exact: true }).click();
        await difference.waitFor();
        const after = await gapUnder(sentence);
        if (before <= 0 || Math.abs(before - after) > 0.5)
          throw new Error(
            `stepping the comparison moved the page: what is under it went from ${before} to ${after}`,
          );
        addsUp((await difference.textContent()) ?? "");
        await shot("5-review-costly-move", true);
        await page.emulateMedia({ colorScheme: "dark" });
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
        await shot("5-review-costly-move-dark", true);
        await page.emulateMedia({ colorScheme: null });

        // A best move: its star, and one line, with no figure and nothing to step (UX-116).
        const bestMove = tableMove(page, bare.startFen, bestAt);
        if (!/\(best move\)$/.test((await bestMove.textContent()) ?? ""))
          throw new Error(`move ${bestAt} in the table isn't named best: ${await bestMove.textContent()}`);
        const bestSaid = panel.getByText(/^Move \d+, .+: best, the engine's own choice\.$/);
        await bestMove.click();
        await bestSaid.waitFor();
        if (
          (await panel.locator("figcaption").count()) > 0 ||
          /points/.test((await panel.textContent()) ?? "")
        )
          throw new Error(`a best move's panel says more than that: ${await panel.textContent()}`);
        if (!(await inPanelView(sentence)))
          throw new Error("the best move's panel is out of view once selected");
        await shot("5-review-star", true);

        // A silent move: no mark and nothing said of it in the table (UX-116). Selected, its panel
        // names the engine's choice, with no figure and no verdict, and a button that steps
        // through the engine's line (UX-127).
        const silentMove = tableMove(page, bare.startFen, silentAt);
        const verdictMark = '[data-mark="best"], [data-mark="costly"], [data-mark="candidate"]';
        const unmarked = async (when: string) => {
          if (/\((best move|a costly move|may be costly)\)$/.test((await silentMove.textContent()) ?? ""))
            throw new Error(
              `${when}, a silent move is named with a verdict: ${await silentMove.textContent()}`,
            );
          if ((await tableCell(page, bare.startFen, silentAt).locator(verdictMark).count()) > 0)
            throw new Error(`${when}, a silent move has a verdict mark in the table`);
        };
        await unmarked("unselected");
        const choiceSaid = panel.getByText(/^Move \d+, .+\. .+ was the engine's choice\.$/);
        await silentMove.click();
        await choiceSaid.waitFor();
        await unmarked("selected");
        if (!(await inPanelView(sentence)))
          throw new Error("the silent move's panel is out of view once selected");
        const silentText = (await panel.textContent()) ?? "";
        if ((await panel.locator("figcaption").count()) > 0 || /points|better|best|costly/.test(silentText))
          throw new Error(`a silent move's panel says more than the engine's choice: ${silentText}`);
        const choice = new Game(bare.startFen, bare.moves.slice(0, silentAt)).push(silent.best.move);
        const choiceTitle = moveText(
          { moveNumber: fullmoveOf(choice.before), colour: choice.color, san: choice.san },
          "en-GB",
        );
        // The line opens over the review, so stepping through it moves nothing under the table (UX-27).
        const beforeLine = await gapUnder(sentence);
        await panel.getByRole("button", { name: /^The engine's line: / }).click();
        const engineLine = page.getByRole("dialog", { name: /^Moves .+ to .+$/ });
        await engineLine.getByRole("grid", { name: `Board before ${choiceTitle}` }).waitFor();
        await engineLine
          .getByRole("group", { name: "Step through the moves", exact: true })
          .getByRole("button", { name: "Forward", exact: true })
          .click();
        await engineLine.getByRole("grid", { name: `Board after ${choiceTitle}` }).waitFor();
        await shot("5-review-engine-choice", true);
        await page.emulateMedia({ colorScheme: "dark" });
        try {
          await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
          await shot("5-review-engine-choice-dark", true);
        } finally {
          await page.emulateMedia({ colorScheme: null });
        }
        await page.keyboard.press("Escape");
        await engineLine.waitFor({ state: "hidden" });
        const afterLine = await gapUnder(sentence);
        if (beforeLine <= 0 || Math.abs(beforeLine - afterLine) > 0.5)
          throw new Error(
            `stepping the engine's line moved the page: what is under it went from ${beforeLine} to ${afterLine}`,
          );
        // On a touch phone the engine's line is a 44px target, like every button (UX-127).
        const phone = await browser.newContext({
          viewport: { width: 375, height: 812 },
          deviceScaleFactor: scale,
          isMobile: true,
          hasTouch: true,
          locale: "en-GB",
          storageState: await context.storageState(),
        });
        try {
          const mobile = await phone.newPage();
          mobile.on("pageerror", (e) => errors.push(e.message));
          mobile.on("console", (m) => m.type() === "error" && errors.push(m.text()));
          await mobile.goto(`${BASE}/app/games/${id}`);
          const handle = mobile.getByRole("button", { name: "Game review", exact: true });
          await handle.waitFor({ timeout: 30_000 });
          if ((await handle.getAttribute("aria-expanded")) !== "true") await handle.click();
          await tableMove(mobile, bare.startFen, silentAt).tap();
          const phoneLine = verdictPanel(mobile).getByRole("button", { name: /^The engine's line: / });
          await phoneLine.waitFor();
          const tall = (await phoneLine.boundingBox())?.height ?? 0;
          if (tall < 44) throw new Error(`on a phone, the engine's line is ${tall}px tall, not 44px`);
        } finally {
          await phone.close();
        }
        // With the review at its end the panel holds its height, so whatever is selected, the
        // table holds still (UX-27): from the costly move's comparison to a best move's line, to
        // a silent move's engine's choice, and back.
        const costlySaid = () => panel.getByText(COSTLY_SAID).waitFor();
        // The silent move is still selected, with a shorter panel than the costly move's: a panel
        // that grows is shown by scrolling (see below), so start from the costly move's.
        await costlyMove.click();
        await costlySaid();
        await selectAtEnd(costlyMove, costlySaid, "the costly move");
        await selectAtEnd(bestMove, () => bestSaid.waitFor(), "a best move after a costly one");
        await selectAtEnd(silentMove, () => choiceSaid.waitFor(), "a silent move");
        await selectAtEnd(costlyMove, costlySaid, "the costly move again");
        await selectAtEnd(bestMove, () => bestSaid.waitFor(), "the best move again");
        // Held at the end, the comparison's height is given up once the review scrolls away from it.
        await scrollReview(bestMove, "top", "the best move");
        const left = await blankUnder(panel);
        if (left >= BLANK_UNDER)
          throw new Error(`scrolled up from its end, the review keeps ${left}px blank under a best move`);
        // Away from its end, a best move after a costly one has only its line, then the actions.
        // The review, its height given up, is now short, so the costly move's panel pressed here
        // is shown by scrolling, as any pressed move's is: the table may move, so no selectAtEnd.
        await scrollReview(costlyMove, "top", "the costly move");
        await page.keyboard.press("Enter");
        await costlySaid();
        await shownWithMove(costlyMove, sentence, "the costly move pressed with the review short");
        await selectAwayFromEnd(bestMove, panel, () => bestSaid.waitFor(), "a best move after a costly one");
        await shot("5-review-star-compact", true);

        // On a phone the review is a drawer, opened over the board; selecting the costly move
        // again shows its panel in the drawer's view.
        await page.setViewportSize({ width: 375, height: 812 });
        const handle = page.getByRole("button", { name: "Game review", exact: true });
        if ((await handle.getAttribute("aria-expanded")) !== "true") await handle.click();
        await costlyMove.click();
        await panel.getByText(COSTLY_SAID).waitFor();
        await shownWithMove(costlyMove, sentence, "on a phone, the costly move");
        await shot("5-review-costly-move-phone");
        await page.emulateMedia({ colorScheme: "dark" });
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
        await shot("5-review-costly-move-phone-dark");
        await page.emulateMedia({ colorScheme: null });
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
        // In the drawer as in the panel: the table holds still at its end, and a best move's line
        // has no blank space under it away from its end.
        await selectAtEnd(costlyMove, costlySaid, "the costly move on a phone");
        await selectAtEnd(bestMove, () => bestSaid.waitFor(), "a best move after a costly one on a phone");
        await selectAtEnd(costlyMove, costlySaid, "the costly move again on a phone");
        await selectAwayFromEnd(
          bestMove,
          panel,
          () => bestSaid.waitFor(),
          "a best move after a costly one on a phone",
        );
        // The drawer put away, the board's column shows the balance line, two lines' room held.
        await handle.click();
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
        await shot("5-review-phone-balance");
        await page.emulateMedia({ colorScheme: "dark" });
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
        await shot("5-review-phone-balance-dark");
      } finally {
        if (desktop) await page.setViewportSize(desktop);
        await page.emulateMedia({ colorScheme: null });
        await deleteGame(id);
        await page.goto(`${BASE}/app/games`);
      }
    },
  );

  await step("review a game saved before best lines: a candidate move is checked on the device", async () => {
    // The game with no lessons and no best lines, as a save from before version 12 has them.
    const old = {
      ...end,
      lessons: [],
      resigned: true,
      bestLines: end.bestLines.map(() => null),
      branches: end.branches.map((b) => ({ ...b, bestLines: b.bestLines.map(() => null) })),
    };
    const candidates = moveCandidates(old, old).map((c) => c.index);
    const first = candidates[0];
    if (first === undefined) throw new Error("the recorded game's scores make no candidate to check");
    const id = await postFinished(gameBody(old));
    // The engine's script is held from the page's start (it starts its engines as it loads) until
    // the check has been measured while it waits, so the check can't end before it is measured.
    const desktopHold = holdEngine();
    await context.route(ENGINE_SCRIPT, desktopHold.route);
    try {
      await page.goto(`${BASE}/app/games/${id}`);
      await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
      // Only candidates are marked: no star, no arrow, as nothing has judged the rest (UX-115).
      const table = page.locator(".review .moves");
      const named = table.getByRole("button", { name: /\(may be costly\)$/ });
      await named.first().waitFor();
      const marks = await table.locator('[data-mark="candidate"]').count();
      if ((await named.count()) !== candidates.length || marks !== candidates.length)
        throw new Error(
          `the table marks ${await named.count()} (${marks}) candidates, not ${candidates.length}`,
        );
      if ((await table.locator('[data-mark="best"], [data-mark="costly"]').count()) > 0)
        throw new Error("an old save's move table marks a move best or costly before any check");

      // Selected, a candidate says it may be costly, why, and offers the check: no figure and
      // no better move (UX-117).
      const panel = verdictPanel(page);
      await tableMove(page, old.startFen, first).click();
      await panel
        .getByText(
          "This game was saved before the review kept the engine's better moves. The engine checks a move when you ask.",
          { exact: true },
        )
        .waitFor();
      await panel.getByText(/^Move \d+, .+: may be costly\.$/).waitFor();
      if (/points lost|was better|: best/.test((await panel.textContent()) ?? ""))
        throw new Error(
          `an old save's candidate says more than that it may be costly: ${await panel.textContent()}`,
        );
      const sentence = panel.locator("[data-sentence]");
      const before = await gapUnder(sentence);
      await panel.getByRole("button", { name: "Check it", exact: true }).click();
      // It waits with Stop beside it, on the same line, so nothing under it moves (UX-27).
      const stop = panel.getByRole("button", { name: "Stop checking", exact: true });
      await stop.waitFor({ timeout: 10_000 });
      const during = await gapUnder(sentence, { whilePending: true });
      desktopHold.measured(await stop.isVisible(), "on the desktop");
      if (Math.abs(before - during) > 0.5)
        throw new Error(`checking a move moved what is under it from ${before} to ${during}`);
      // Released, the engine loads and the check ends as it would have.
      await desktopHold.release();
      await context.unroute(ENGINE_SCRIPT);

      const costly = panel.getByText(COSTLY_SAID);
      const checked = panel.getByText(CHECKED_SAID);
      const failed = panel.getByRole("alert");
      await costly.or(checked).or(failed).waitFor({ timeout: SEARCH_TIMEOUT });
      if (await failed.count()) throw new Error(`the check failed: ${await failed.textContent()}`);
      if (await costly.count()) {
        // A costly move's panel, its comparison shown, ending on a difference that adds up
        // (UX-119), and the arrow on the move in the table (UX-120).
        const captions = (await panel.locator("figcaption").allTextContents()).map((t) => t.trim());
        for (const caption of ["Your line", "The engine's line"])
          if (!captions.includes(caption)) throw new Error(`the comparison lacks "${caption}": ${captions}`);
        addsUp(
          (await panel.getByText(/^With .+, the engine gave you \d+% winning chances\./).textContent()) ?? "",
        );
        if (!/\(a costly move\)$/.test((await tableMove(page, old.startFen, first).textContent()) ?? ""))
          throw new Error("the move found costly isn't named costly in the table");
        console.log(`  · move ${first} was checked and found costly`);
      } else {
        // Checked, as text, and nothing under it moved. A best move has nothing to press; a move
        // not costly only the engine's line the check found (UX-127).
        const said = (await checked.textContent()) ?? "";
        const buttons = (await panel.getByRole("button").allTextContents()).map((b) => b.trim());
        const lineOnly = buttons.length === 1 && buttons[0]?.startsWith("The engine's line: ");
        if (said.includes("checked, best") ? buttons.length > 0 : !lineOnly)
          throw new Error(`a checked move's panel has the wrong buttons for "${said}": ${buttons}`);
        const after = await gapUnder(sentence);
        if (Math.abs(before - after) > 0.5)
          throw new Error(`the checked move moved what is under it from ${before} to ${after}`);
        console.log(`  · move ${first}: ${await checked.textContent()}`);
      }
      await shot("5b-review-old-save", true);
      await page.emulateMedia({ colorScheme: "dark" });
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
      await shot("5b-review-old-save-dark", true);
      await page.emulateMedia({ colorScheme: null });

      // On a 375px touch phone, where the review is a drawer over the board and every button
      // is a 44px target, a fresh page checks each candidate again (nothing was saved): nothing
      // under a panel moves while it is checked, nor once it is, unless its comparison shows (UX-27).
      const phone = await browser.newContext({
        viewport: { width: 375, height: 812 },
        deviceScaleFactor: scale,
        isMobile: true,
        hasTouch: true,
        locale: "en-GB",
        storageState: await context.storageState(),
      });
      // Held as on the desktop, for the first check: once the engine has loaded, the checks after
      // don't load it again, so they are measured only if Stop is still there after.
      const phoneHold = holdEngine();
      await phone.route(ENGINE_SCRIPT, phoneHold.route);
      try {
        const mobile = await phone.newPage();
        mobile.on("pageerror", (e) => errors.push(e.message));
        mobile.on("console", (m) => m.type() === "error" && errors.push(m.text()));
        await mobile.goto(`${BASE}/app/games/${id}`);
        const handle = mobile.getByRole("button", { name: "Game review", exact: true });
        await handle.waitFor({ timeout: 30_000 });
        if ((await handle.getAttribute("aria-expanded")) !== "true") await handle.click();
        const onPhone = verdictPanel(mobile);
        const said = onPhone.locator("[data-sentence]");
        let stopSeen = 0;
        for (const index of candidates) {
          await tableMove(mobile, old.startFen, index).tap();
          await onPhone.getByText(/^Move \d+, .+: may be costly\.$/).waitFor();
          if (!(await inPanelView(said)))
            throw new Error(`on a phone, move ${index}'s panel is out of view once selected`);
          const check = onPhone.getByRole("button", { name: "Check it", exact: true });
          const tall = (await check.boundingBox())?.height ?? 0;
          if (tall < 44) throw new Error(`on a phone, Check it is ${tall}px tall, not 44px`);
          const was = await gapUnder(said);
          await check.tap();
          const stopping = onPhone.getByRole("button", { name: "Stop checking", exact: true });
          const held = index === candidates[0];
          const waiting = await stopping
            .waitFor({ timeout: held ? 10_000 : 5_000 })
            .then(() => true)
            .catch(() => false);
          if (held && !waiting) throw new Error("on a phone, the held check never showed Stop");
          const during = waiting ? await gapUnder(said, { whilePending: true }) : null;
          const stillChecking = during !== null && (await stopping.isVisible());
          if (held) {
            phoneHold.measured(stillChecking, "on a phone");
            await phoneHold.release();
            await phone.unroute(ENGINE_SCRIPT);
          }
          if (during !== null && stillChecking) {
            stopSeen++;
            if (Math.abs(was - during) > 0.5)
              throw new Error(
                `on a phone, checking move ${index} moved what is under it from ${was} to ${during}`,
              );
          }
          const found = onPhone.getByText(COSTLY_SAID);
          const done = onPhone.getByText(CHECKED_SAID);
          const alert = onPhone.getByRole("alert");
          await found.or(done).or(alert).waitFor({ timeout: SEARCH_TIMEOUT });
          if (await alert.count())
            throw new Error(`on a phone, the check failed: ${await alert.textContent()}`);
          if (await found.count()) {
            await onPhone.locator("figcaption").first().waitFor();
            console.log(`  · phone: move ${index} found costly`);
          } else {
            const engineLine = onPhone.getByRole("button", { name: /^The engine's line: / });
            if (/not costly/.test((await done.textContent()) ?? "")) {
              if (!(await engineLine.count()))
                throw new Error("on a phone, a move checked not costly has no engine's line to press");
              const tall = (await engineLine.boundingBox())?.height ?? 0;
              if (tall < 44) throw new Error(`on a phone, the engine's line is ${tall}px tall, not 44px`);
            }
            const after = await gapUnder(said);
            if (Math.abs(was - after) > 0.5)
              throw new Error(
                `on a phone, move ${index} once checked moved what is under it from ${was} to ${after}`,
              );
            console.log(`  · phone: move ${index}: ${await done.textContent()}`);
          }
        }
        console.log(`  · phone: ${stopSeen} of ${candidates.length} checks measured while Stop showed`);
        await said.scrollIntoViewIfNeeded();
        await mobile.screenshot({ path: join(outDir, "5b-review-old-save-phone.png") });
      } finally {
        await phoneHold.release();
        await phone.close();
      }
    } finally {
      await desktopHold.release();
      await context.unroute(ENGINE_SCRIPT);
      await page.emulateMedia({ colorScheme: null });
      await deleteGame(id);
      await page.goto(`${BASE}/app/games`);
    }
  });

  await step("Stop interrupts the engine's search: checked again at once, the check answers", async () => {
    const old = {
      ...end,
      lessons: [],
      resigned: true,
      bestLines: end.bestLines.map(() => null),
      branches: end.branches.map((b) => ({ ...b, bestLines: b.bestLines.map(() => null) })),
    };
    // A check finished before Stop could be pressed tells nothing; a fast machine can do that, so
    // up to three candidates are tried. A checked move is no candidate, hence one each.
    const tries = moveCandidates(old, old)
      .slice(0, 3)
      .map((c) => c.index);
    if (tries.length === 0) throw new Error("the recorded game's scores make no candidate to check");
    const id = await postFinished(gameBody(old));
    // The real engine, unheld, with what the page says to it and what it answers written down,
    // to see that Stop reaches the search and that every search is answered once.
    const real = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      locale: "en-GB",
      storageState: await context.storageState(),
    });
    await real.addInitScript(() => {
      const said: { to: boolean; line: string; at: number }[] = [];
      Object.assign(window, { uciSaid: said });
      const Base = window.Worker;
      window.Worker = class extends Base {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          if (!String(url).includes("stockfish")) return;
          this.addEventListener("message", (e: MessageEvent) => {
            for (const line of String(e.data).split("\n"))
              if (line.startsWith("bestmove")) said.push({ to: false, line, at: performance.now() });
          });
        }
        override postMessage(message: unknown, options?: StructuredSerializeOptions | Transferable[]) {
          said.push({ to: true, line: String(message), at: performance.now() });
          if (Array.isArray(options)) super.postMessage(message, options);
          else super.postMessage(message, options);
        }
      };
    });
    type Said = { to: boolean; line: string; at: number }[];
    const said = (on: Page) => on.evaluate(() => (window as unknown as { uciSaid: Said }).uciSaid);
    const seen = errors.length;
    try {
      const tab = await real.newPage();
      tab.on("pageerror", (e) => errors.push(e.message));
      tab.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      await tab.goto(`${BASE}/app/games/${id}`);
      await tab.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
      const panel = verdictPanel(tab);
      const check = panel.getByRole("button", { name: "Check it", exact: true });
      const stop = panel.getByRole("button", { name: "Stop checking", exact: true });
      const answered = panel
        .getByText(COSTLY_SAID)
        .or(panel.getByText(CHECKED_SAID))
        .or(panel.getByRole("alert"));
      // The search Stop was pressed during, and when it had been pressed.
      let interrupted: { move: number; from: number; stoppedAt: number } | null = null;
      for (const move of tries) {
        const mark = (await said(tab)).length;
        await tableMove(tab, old.startFen, move).click();
        await check.click();
        // The check's own search: a `go` since Check was pressed, after the engine's first search,
        // which measures the device (the second `go` of the page).
        const handle = await tab.waitForFunction(
          (mark) => {
            const lines = (window as unknown as { uciSaid: Said }).uciSaid;
            const goes = lines.flatMap((l, i) => (l.to && l.line.startsWith("go ") ? [i] : []));
            const at = goes[goes.length - 1];
            return goes.length >= 2 && at !== undefined && at >= mark ? at : null;
          },
          mark,
          { timeout: SEARCH_TIMEOUT, polling: "raf" },
        );
        const from = Number(await handle.jsonValue());
        // Gone once the check answered: then this attempt tells nothing, as a late press doesn't.
        const stopPressed = await stop.click({ timeout: 2_000 }).then(
          () => true,
          () => false,
        );
        const stoppedAt = await tab.evaluate(() => performance.now());
        const lines = (await said(tab)).slice(from);
        const answer = lines.findIndex((l) => !l.to);
        const stopSent = lines.findIndex((l) => l.to && l.line === "stop");
        const stoppedFirst = stopSent !== -1 && (answer === -1 || stopSent < answer);
        if (!stoppedFirst && answer !== -1 && (lines[answer]?.at ?? Infinity) < stoppedAt) {
          console.log(`  · move ${move}: the check answered before Stop could be pressed; trying another`);
          await answered.waitFor({ timeout: 30_000 });
          continue;
        }
        if (!stopPressed) throw new Error(`move ${move}: no Stop to press while its check searched`);
        interrupted = { move, from, stoppedAt };
        break;
      }
      if (!interrupted)
        throw new Error(
          `every check (${tries.length}) answered before Stop could be pressed: Stop was never tried mid-search`,
        );
      const { move: first, from, stoppedAt } = interrupted;
      // Stopped, the move is a candidate again at once (UX-109).
      await check.waitFor({ timeout: 1_000 });
      const pressed = Date.now();
      await check.click();
      await answered.waitFor({ timeout: 30_000 });
      const took = Date.now() - pressed;
      if (await panel.getByRole("alert").count())
        throw new Error(
          `checked again after Stop, the check failed: ${await panel.getByRole("alert").textContent()}`,
        );
      const lines = (await said(tab)).slice(from);
      const goes = lines.filter((l) => l.to && l.line.startsWith("go ")).length;
      const answers = lines.filter((l) => !l.to).length;
      if (goes !== 2 || answers !== 2)
        throw new Error(`stopped and checked again: ${goes} searches and ${answers} answers, not 2 and 2`);
      const firstAnswer = lines.findIndex((l) => !l.to);
      if ((lines[firstAnswer]?.at ?? 0) <= stoppedAt - 1_000)
        throw new Error("the check's search ended well before Stop was pressed: nothing was interrupted");
      const stopSent = lines.findIndex((l) => l.to && l.line === "stop");
      if (stopSent === -1 || stopSent > firstAnswer)
        throw new Error(
          `Stop didn't reach the engine's search: ${lines.map((l) => (l.to ? "> " : "< ") + l.line).join(" | ")}`,
        );
      console.log(
        `  · move ${first}: stopped mid-search, checked again in ${took}ms: ${await answered.first().textContent()}`,
      );
      if (errors.length > seen) throw new Error(errors.slice(seen).join(" | "));
    } finally {
      await real.close();
      await deleteGame(id);
    }
  });

  await step("extend a costly move's lines on the device", async () => {
    // A recorded game whose costly moves' stored lines end before the difference shows on the
    // board (game-07's don't), with no lessons, so they are costly moves of their own. The first
    // such offers to extend its lines.
    const { end: recorded } = await recordedStates("game-08.json");
    const bare = { ...recorded, lessons: [], resigned: true };
    const costlyMoves = moveVerdicts(bare, bare).flatMap((v) => (v.kind === "costly" ? [v] : []));
    const short = costlyMoves.find((v) => {
      const fen = new Game(bare.startFen, bare.moves.slice(0, v.index)).fen;
      const played = bare.moves.slice(v.index, v.index + v.best.line.length);
      return (
        !new Game(fen, v.best.line).isGameOver() &&
        !differenceShows(fen, bare.userColour, v.best.line, played)
      );
    });
    if (!short) throw new Error("no costly move in game-08 has a line that ends too soon");
    const stored = short.best.line.length;
    const id = await postFinished(gameBody(bare));
    // The engine's script is held from the page's start (it starts its engines as it loads) until
    // another move has been selected and this one again below, so the search can't finish first.
    const hold = holdEngine();
    await context.route(ENGINE_SCRIPT, hold.route);
    try {
      await page.goto(`${BASE}/app/games/${id}`);
      await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
      const panel = verdictPanel(page);
      const costlyMove = tableMove(page, bare.startFen, short.index);
      await costlyMove.click();
      await panel
        .getByText("The lines end before the difference shows in the pieces on the board.", { exact: true })
        .waitFor();
      // Selecting another move while its lines are extended stops that, as Stop does (UX-109,
      // UX-119): selected again, it offers to extend them, as before.
      const extend = panel.getByRole("button", { name: "Extend the lines", exact: true });
      await extend.click();
      const stopping = panel.getByRole("button", { name: "Stop extending", exact: true });
      await stopping.waitFor({ timeout: 10_000 });
      await tableMove(page, bare.startFen, short.index > 0 ? short.index - 1 : short.index + 1).click();
      await stopping.waitFor({ state: "detached" });
      await costlyMove.click();
      await extend.waitFor();
      if (!(await extend.isVisible()) || (await panel.getByRole("progressbar").isVisible()))
        throw new Error("selecting another move while the lines were extended didn't stop extending them");
      hold.measured(true, "extending the lines");
      await hold.release();
      await extend.click();
      await panel
        .getByText(/^The engine's line goes \d+ moves? further\. Your line goes as far as the game did\.$/)
        .waitFor({ timeout: SEARCH_TIMEOUT });
      // The longer lines step like every line, and end on the same difference, held (UX-27).
      const lines = panel.getByRole("group", { name: "Step through both lines", exact: true });
      const sentence = panel.locator("[data-sentence]");
      const before = await gapUnder(sentence);
      await lines.getByRole("button", { name: "Forward", exact: true }).click();
      await lines.getByRole("button", { name: "End", exact: true }).click();
      const total = Number(
        (await lines.getByText(/^Move \d+ of \d+$/).textContent())?.match(/of (\d+)/)?.[1],
      );
      if (!(total > stored))
        throw new Error(`the extended lines have ${total} moves, no more than the ${stored} stored`);
      await panel.getByText(DIFFERENCE).waitFor();
      const after = await gapUnder(sentence);
      if (before <= 0 || Math.abs(before - after) > 0.5)
        throw new Error(
          `stepping the extended lines moved the page: what is under them went from ${before} to ${after}`,
        );
      await shot("5c-review-extended-lines", true);
    } finally {
      await hold.release();
      await context.unroute(ENGINE_SCRIPT);
      await deleteGame(id);
      await page.goto(`${BASE}/app/games`);
    }
  });

  await step("account menu shows the AI allowance", async () => {
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByText(/coached games left this month/).waitFor();
    // With a finished game's lessons, the menu offers practice, under Play.
    await page.getByRole("menuitem", { name: "Practice" }).waitFor();
    // The menu's own item (a menuitem), not the header's button: the game in progress to resume,
    // else a new game, never both.
    const inProgress = (await page.getByRole("button", { name: "Back to the current game" }).count()) > 0;
    await page.getByRole("menuitem", { name: inProgress ? "Resume game" : "New game" }).waitFor();
    if (await page.getByRole("menuitem", { name: inProgress ? "New game" : "Resume game" }).count())
      throw new Error("The menu offers both a new game and a resume");
    // The smoke's user isn't on DEBUG_USER_IDS: the operator's debug sheet isn't offered.
    if (await page.getByRole("menuitem", { name: "Debug" }).count())
      throw new Error("Debug offered to a player");
    await shot("6-account");
  });

  await step("progress page, from the account menu", async () => {
    await page.getByRole("menuitem", { name: "Your progress" }).click();
    await page.getByRole("heading", { name: "Your progress" }).waitFor();
    await page.getByText("Your focus").waitFor();
    if (await page.getByRole("menu").count()) throw new Error("account menu still open");
    // A page has the app's name, leading home, in its header and the licences in its footer.
    const home = page.getByRole("banner").getByRole("link", { name: "Chess Teacher" });
    await home.waitFor();
    const homeHref = await home.getAttribute("href");
    if (homeHref !== "/app/") throw new Error(`header link leads to ${homeHref}, not /app/`);
    await page.getByRole("contentinfo").getByRole("link", { name: "Licences" }).waitFor();
    await shot("6b-progress", true);
  });

  await step("progress page: how your moves are changing, a chart of the games with move marks", async () => {
    // By now the account has three games with move marks, the fewest that make a chart (fewer
    // would say how many more to play, with New game: unit-tested in progress-trend.test.ts).
    const trend = page.getByRole("region", { name: "How your moves are changing" });
    await trend.getByRole("heading", { name: "How your moves are changing" }).waitFor();
    await trend.getByText(/points lost per move over 3 games/).waitFor();
    // The axis is games, not days: its ends say so, and the picked game says which it is, in the
    // box and to a screen reader (the box's words, then its loss).
    await trend.getByText("Oldest game", { exact: true }).waitFor();
    await trend.getByText("Latest game", { exact: true }).waitFor();
    await trend.getByText(/^Game 3 of 3, /).waitFor();
    const read = await trend.getByRole("slider").getAttribute("aria-valuetext");
    if (!read?.startsWith("Game 3 of 3, ")) throw new Error(`the trend's slider reads "${read}"`);
    // Each mark is coloured by its game's result: the key says which is which, and the picked
    // game's result is in words, to a screen reader too.
    const key = trend.getByRole("list", { name: "How each game ended" });
    for (const word of ["Won", "Lost", "Drawn"]) await key.getByText(word, { exact: true }).waitFor();
    if (!/\. (Won|Lost|Drawn|No result)$/.test(read))
      throw new Error(`the trend's slider doesn't say how the game ended: "${read}"`);
    await trend.getByRole("link", { name: "Review this game" }).waitFor();
    // The zoom says how many games are loaded, some of them maybe without marks. The server has no
    // more of them, so there is no way out; there is a way in only past the 10 of the closest zoom.
    const progress = await page.request.get(`${BASE}/api/me/progress`);
    const { games } = (await progress.json()) as { games: number };
    const zoom = trend.getByRole("group", { name: "Games shown" });
    const zoomIn = zoom.getByRole("button", { name: "Zoom in to fewer games" });
    const zoomOut = zoom.getByRole("button", { name: "Zoom out to more games" });
    await zoom.getByText(`${games} games`, { exact: true }).waitFor();
    if (games < 50 && !(await zoomOut.isDisabled())) throw new Error("zooms out past the last game");
    if ((await zoomIn.isDisabled()) !== games <= 10) throw new Error(`the way in is wrong at ${games} games`);
    if (games > 10 && games <= 20) {
      await zoomIn.click();
      await zoom.getByText("10 games", { exact: true }).waitFor();
      await zoomOut.click();
      await zoom.getByText(`${games} games`, { exact: true }).waitFor();
    }
    // The full page, like the progress page's own shot, so the section is in it whatever the viewport.
    await shot("6b1-progress-trend", true);
  });

  await step("progress page that fails to load: Try again shows it loading, then loads it", async () => {
    const progressUrl = `${BASE}/api/me/progress`;
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    try {
      // Every request fails, the app's own retries included, until the player tries again.
      await page.route(progressUrl, (r) => r.fulfill({ status: 503, json: { error: "Unavailable" } }));
      await page.goto(`${BASE}/app/progress`);
      const failed = page.getByRole("alert").filter({ hasText: "Couldn't load your progress" });
      await failed.waitFor({ timeout: 30_000 });
      // The server is back, but holds its answer so the retry can be seen in flight.
      await page.unroute(progressUrl);
      await page.route(progressUrl, async (r) => {
        await answered;
        await r.continue();
      });
      await failed.getByRole("button", { name: "Try again" }).click();
      await page.getByRole("main").getByText("Loading…", { exact: true }).waitFor();
      if (await failed.count()) throw new Error("the error stays up while the retry is in flight");
      answer();
      await page.getByText("Your focus").waitFor();
      if (await failed.count()) throw new Error("the error stays up after the progress loaded");
    } finally {
      answer();
      await page.unroute(progressUrl);
    }
  });

  // Before the general session answers anything, so the lesson's positions are all due.
  await step("practice of one lesson, from its page: the lesson named, and only its positions", async () => {
    // The most common lesson with a position to practise, as the server has them. Asking for a
    // session answers nothing, so the positions stay due.
    const json = async (path: string): Promise<unknown> => {
      const res = await page.request.get(`${BASE}${path}`);
      if (!res.ok()) throw new Error(`GET ${path}: ${res.status()}`);
      return res.json();
    };
    const { principles } = (await json("/api/me/progress")) as {
      principles: { source: string; id: string }[];
    };
    let title = "";
    for (const { source, id } of principles) {
      const scope = new URLSearchParams({ source, id });
      const session = (await json(`/api/me/practice/next?${scope}`)) as { items: { lesson: Lesson }[] };
      const first = session.items[0];
      if (!first) continue;
      title = lessonTitle(first.lesson, "en-GB").trim();
      if (!title) throw new Error(`the lesson ${source}/${id} has no title`);
      break;
    }
    if (!title) throw new Error("no lesson on the progress page has a position to practise");
    const detail = page.waitForResponse((r) => /\/api\/me\/progress\/[^/]+\/[^/]+$/.test(r.url()));
    await page
      .getByRole("grid", { name: "Your lessons by principle" })
      .getByRole("row", { name: new RegExp(`^${escape(title)}`) })
      .first()
      .click();
    await page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor();
    const lessonUrl = page.url();
    const { occurrences } = (await (await detail).json()) as {
      occurrences: { lessons: { lesson: PracticeLesson }[] }[];
    };
    const its = occurrences.flatMap((o) => o.lessons.map((l) => l.lesson));

    const served = page.waitForResponse((r) => r.url().includes("/api/me/practice/next?"));
    await page.getByRole("button", { name: "Practise this lesson" }).click();
    await page.waitForURL(/\/app\/practice\/(principle|concept|rule)\/[^/]+$/);
    await page.getByRole("heading", { name: "Practice", level: 1 }).waitFor();
    const panel = page.getByRole("complementary", { name: "Practice" });
    await panel.getByText(title, { exact: true }).waitFor();
    await page
      .getByRole("status")
      .filter({ hasText: /^Find a better move$/ })
      .waitFor({ timeout: 60_000 });
    const { items } = (await (await served).json()) as { items: { lesson: PracticeLesson }[] };
    // The position on the board is one of the lesson's, and so is each still to come.
    const { userMove: played } = await shownLesson(page, its);
    const same = (a: PracticeLesson, b: PracticeLesson) =>
      a.fenBefore === b.fenBefore && a.userMove === b.userMove;
    if (!items.every(({ lesson }) => its.some((l) => same(l, lesson))))
      throw new Error(`practice of "${title}" has another lesson's position`);
    await panel.getByText(new RegExp(`\\b1\\b.*\\b${items.length}\\b`)).waitFor();
    // Named, but otherwise as unlabelled as general practice.
    if (await page.getByText("What this position teaches").count())
      throw new Error("the answer shows before the player's move");
    await shot("7b-practice-lesson");

    // On a short phone, the drawer shows how a miss went without being opened. One miss isn't an
    // answer yet, so the position stays due.
    const desktop = page.viewportSize();
    try {
      await page.setViewportSize({ width: 375, height: 667 });
      await playOn(page, played);
      const miss = panel.getByText("That is the move you played in the game. Look for a different one.");
      await miss.waitFor({ timeout: 60_000 });
      await eventually(async () => {
        const box = await miss.boundingBox();
        return !!box && box.y >= 0 && box.y + box.height <= 667;
      }, "on a 375x667 phone, the drawer cuts off why the answer was a miss");
      await shot("7b2-practice-lesson-phone-miss");
    } finally {
      if (desktop) await page.setViewportSize(desktop);
    }

    await panel.getByRole("button", { name: "Back to this lesson" }).click();
    await page.waitForURL(lessonUrl);
    await page.getByRole("button", { name: "Practise this lesson" }).click();
    await panel.getByRole("link", { name: "Practise all lessons" }).click();
    await page.waitForURL(/\/app\/practice$/);
    await panel.getByRole("link", { name: "Practise all lessons" }).waitFor({ state: "detached" });
    await page.goto(`${BASE}/app/progress`);
    await page.getByText("Your focus").waitFor();
  });

  // A phone, 375px wide, opens practice before the desktop answers, so its positions are still due.
  const practicePhone = await browser.newContext({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: scale,
    isMobile: true,
    hasTouch: true,
    locale: "en-US",
    storageState: await context.storageState(),
  });
  const practiceMobile = await practicePhone.newPage();
  await practiceMobile.addInitScript(() => localStorage.removeItem("PARAGLIDE_LOCALE"));
  practiceMobile.on("pageerror", (e) => errors.push(e.message));
  practiceMobile.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  let phoneLessons: PracticeLesson[] = [];

  await step(
    "practice from the progress page: no clue before the answer, a miss stays until Try again, then the best move",
    async () => {
      // Each page is served its own session, in its own random order.
      const phoneServed = practiceServed(practiceMobile);
      await practiceMobile.goto(`${BASE}/app/practice`);
      await practiceMobile.getByRole("heading", { name: "Practice", level: 1 }).waitFor();
      phoneLessons = await phoneServed;

      const served = practiceServed(page);
      await page.getByRole("link", { name: "Start practice" }).click();
      await page.waitForURL(/\/app\/practice$/);
      await page.getByRole("heading", { name: "Practice", level: 1 }).waitFor();
      const lessons = await served;
      if (!lessons.length) throw new Error("nothing to practise after a finished game with lessons");
      await page
        .getByRole("status")
        .filter({ hasText: /^Find a better move$/ })
        .waitFor({ timeout: 60_000 });
      const { fenBefore, userMove: played, bestMove } = await shownLesson(page, lessons);
      // Unlabelled until answered: nothing says what the position teaches, or which move was played.
      const playedText = uciText(fenBefore, played);
      const arrows = page.locator('[data-board-id="practice"] marker[id*="-arrowhead-"]');
      const beforeAnswer: string[] = [];
      const unlabelled = async () => {
        if (await page.getByText("What this position teaches").count())
          throw new Error("the principle shows before the answer");
        if (await arrows.count()) throw new Error("the move played shows on the board before the answer");
        if (await page.getByText(/^In the game/).count())
          throw new Error("the move played is rated before the answer");
        const text = await page.locator("body").innerText();
        // The letters are on the page wherever the move is (for screen readers), so they show it.
        if (text.includes(playedText))
          throw new Error(`the move played, ${playedText}, is named before the answer`);
        beforeAnswer.push(text);
      };
      await unlabelled();
      await shot("8-practice");

      // The move played again: always a miss, kept on the board, and not rated before the answer.
      await playOn(page, played);
      await page
        .getByRole("status")
        .filter({ hasText: /^Not quite$/ })
        .waitFor({ timeout: 60_000 });
      await page.getByText("That is the move you played in the game. Look for a different one.").waitFor();
      const tryAgain = page.getByRole("button", { name: "Try again" });
      if (!(await tryAgain.evaluate((el) => el === document.activeElement)))
        throw new Error("focus didn't move to Try again");
      if ((await page.locator('[data-board-id="practice"] .sq-last').count()) !== 2)
        throw new Error("the miss isn't shown on the board");
      // The move played again isn't rated, so its rating can't be read off the player's.
      if (await page.getByText("What the engine thinks").count())
        throw new Error("the move played is rated before the answer");
      await unlabelled();
      await noOverlap(page, tryAgain);
      await shot("8b-practice-retry");
      await page.emulateMedia({ colorScheme: "dark" });
      // Colours ease to the new scheme: shoot once they're there.
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
      await shot("8b-practice-retry-dark");
      await page.emulateMedia({ colorScheme: null });

      // Try again by keyboard: the board resets, and focus goes back to it for the second try.
      await tryAgain.focus();
      await page.keyboard.press("Enter");
      await page
        .getByRole("status")
        .filter({ hasText: /^One more try$/ })
        .waitFor({ timeout: 60_000 });
      if ((await page.locator('[data-board-id="practice"] .sq-last').count()) !== 0)
        throw new Error("the board didn't reset for the second try");
      if ((await page.evaluate(() => document.activeElement?.getAttribute("role"))) !== "gridcell")
        throw new Error("focus didn't go back to the board");
      await unlabelled();

      await playOn(page, bestMove);
      await page.getByText("What this position teaches").waitFor({ timeout: 60_000 });
      // The page decides what the answer presents: a rule's lesson may present no better move, and
      // the engine's best can be graded a miss. Only a headline naming it as chosen means the
      // verdict calls it the best.
      const headline = page.getByRole("status").filter({ hasText: PRACTICE_ANSWERED });
      await headline.waitFor();
      const said = (await headline.textContent()) ?? "";
      // The verdict comes first, about the player's move, before the moves it rates. With no
      // comparison that reads true there is none, and the headline alone says how it went.
      const verdict = (await practiceVerdict(page).count())
        ? ((await practiceVerdict(page).textContent()) ?? "")
        : "";
      if (verdict && !verdict.startsWith("Your move "))
        throw new Error(`the ratings don't start with a verdict on the player's move ("${verdict}")`);
      if (!verdict && said.startsWith("You chose the best move, "))
        throw new Error(`the found best move has no verdict ("${said}")`);
      if (said.startsWith("You chose the best move, ") && !verdict.startsWith("Your move is the best move"))
        throw new Error(`the verdict doesn't say the found move is the best ("${verdict}")`);
      // The best move was played, so the verdict says it is the best, or the answer presents none:
      // either way it has no row of its own, and the player's move shows once.
      if (await page.getByText(/^Best move/).count())
        throw new Error(`the best move shows as a row of its own ("${said}")`);
      if ((await page.getByText(YOUR_MOVE).count()) !== 1)
        throw new Error("the player's move doesn't show exactly once");
      await page
        .getByText(/^In the game/)
        .first()
        .waitFor();
      // The ratings are a list named by their label.
      await page.getByLabel("What the engine thinks", { exact: true }).waitFor();
      // A found move is never called worse than the move played; a miss may truly be.
      const found = !/^(The answer is |Not this time)/.test(said);
      if (found && (await page.getByText(/^Your move is (about [^,]+ )?worse than the game move/).count()))
        throw new Error("a found move is called worse than the move played");
      await page.getByText("What this position teaches").waitFor();
      // The selector finds the arrows when there are some, so their absence before means something.
      await arrows.first().waitFor({ state: "attached" });
      const title = (await page.getByRole("heading", { level: 2 }).first().textContent())?.trim() ?? "";
      if (!title) throw new Error("the answer has no lesson title");
      if (beforeAnswer.some((text) => text.includes(title)))
        throw new Error(`the lesson's title, "${title}", shows before the answer`);
      await shot("8c-practice-answer", true);
      await page.emulateMedia({ colorScheme: "dark" });
      // Colours ease to the new scheme: shoot once they're there.
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
      await shot("8c-practice-answer-dark", true);
      await page.emulateMedia({ colorScheme: null });
      // The found move, named in the text, previews its board like a lesson's moves.
      const bestText = uciText(fenBefore, bestMove);
      await page
        .getByRole("button", { name: new RegExp(`^${escape(bestText)}`) })
        .first()
        .click();
      await page.getByRole("dialog", { name: bestText }).waitFor();
      await shot("8b2-practice-move-preview");
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await page.getByRole("button", { name: /^(Next position|See how it went)$/ }).click();
      await page.goto(`${BASE}/app/progress`);
      await page.getByRole("heading", { name: "Your progress" }).waitFor();
    },
  );

  await step(
    "practice on a 375px phone, light and dark: Try again under the board, then the answer",
    async () => {
      const phoneShot = async (name: string) => {
        if (await practiceMobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth))
          throw new Error(`horizontal scroll on phone: ${name}`);
        await practiceMobile.waitForFunction(() =>
          document.getAnimations().every((a) => a.playState !== "running"),
        );
        await practiceMobile.screenshot({ path: join(outDir, `${name}.png`) });
        await practiceMobile.emulateMedia({ colorScheme: "dark" });
        // Colours ease to the new scheme: shoot once they're there.
        await practiceMobile.waitForFunction(() =>
          document.getAnimations().every((a) => a.playState !== "running"),
        );
        await practiceMobile.screenshot({ path: join(outDir, `${name}-dark.png`) });
        await practiceMobile.emulateMedia({ colorScheme: null });
      };
      await practiceMobile
        .getByRole("status")
        .filter({ hasText: /^Find a better move$/ })
        .waitFor({ timeout: 60_000 });
      const { fenBefore, userMove: played, bestMove } = await shownLesson(practiceMobile, phoneLessons);
      await phoneShot("9-phone-practice");
      await playOn(practiceMobile, played);
      await practiceMobile
        .getByRole("status")
        .filter({ hasText: /^Not quite$/ })
        .waitFor({ timeout: 60_000 });
      await practiceMobile
        .getByText("That is the move you played in the game. Look for a different one.")
        .waitFor();
      const tryAgain = practiceMobile.getByRole("button", { name: "Try again" });
      await noOverlap(practiceMobile, tryAgain);
      await phoneShot("9b-phone-practice-retry");
      await tryAgain.tap();
      await practiceMobile
        .getByRole("status")
        .filter({ hasText: /^One more try$/ })
        .waitFor({ timeout: 60_000 });
      await playOn(practiceMobile, bestMove);
      await practiceMobile
        .getByRole("status")
        .filter({ hasText: PRACTICE_ANSWERED })
        .waitFor({ timeout: 60_000 });
      await phoneShot("9c-phone-practice-answer");
      const handle = practiceMobile.getByRole("button", { name: "Practice", exact: true });
      await handle.tap();
      const gameRow = practiceMobile.getByText(/^In the game/).first();
      await gameRow.waitFor();
      const phoneVerdict = practiceVerdict(practiceMobile);
      if ((await phoneVerdict.count()) && !(await phoneVerdict.isVisible()))
        throw new Error("the verdict doesn't show in the open drawer");
      if (!(await gameRow.isVisible()))
        throw new Error(`the ratings don't show in the open drawer (${uciText(fenBefore, played)})`);
      await phoneShot("9d-phone-practice-answer-drawer");
      await practicePhone.close();
    },
  );

  await step("a principle's lessons, side by side, and into the game", async () => {
    const principle = page.getByRole("grid", { name: "Your lessons by principle" }).getByRole("row").first();
    const title = (await principle.locator(".font-semibold").first().textContent()) ?? "";
    await principle.click();
    await page.waitForURL(/\/app\/progress\/(principle|concept)\/[^/]+$/);
    await page.getByRole("heading", { level: 1, name: title }).waitFor();
    // Under the title, what the lesson is and why it matters (UX-130), in the catalogue's words.
    const lessonKey = new URL(page.url()).pathname.split("/").slice(-2).join("_");
    const catalogue = JSON.parse(
      readFileSync(new URL("../messages/en-GB.json", import.meta.url), "utf8"),
    ) as Record<string, unknown>;
    const expected = `${String(catalogue[`${lessonKey}_text`])} ${String(catalogue[`${lessonKey}_why`])}`;
    const about = await page.getByRole("main").locator("h1 + p").textContent();
    if (about !== expected) throw new Error(`the lesson's page says "${about}", not "${expected}"`);
    // Its chart is by game, not by day: the latest is picked, and the slider reads what the box says.
    const chart = page.getByRole("region", { name: /^Lessons per game, last \d+$/ });
    await chart.getByText("Oldest game", { exact: true }).waitFor();
    await chart.getByText("Latest game", { exact: true }).waitFor();
    const shown = await chart.getByText(/^Game (\d+) of \1, .+: \d+ lessons?$/).textContent();
    const read = await chart.getByRole("slider").getAttribute("aria-valuetext");
    // Then how the game ended, which the box has on its own line.
    const result = read?.startsWith(`${shown}. `) ? read.slice(`${shown}. `.length) : "";
    if (!/^(Won|Lost|Drawn|No result)$/.test(result))
      throw new Error(`the chart's slider reads "${read}", its box "${shown}"`);
    await chart.getByRole("list", { name: "How each game ended" }).waitFor();
    await page.getByRole("main").getByRole("button", { expanded: false }).first().click();
    await page.locator("figcaption").filter({ hasText: "What happened" }).first().waitFor();
    await shot("6b2-principle", true);
    // The game's review opens on the lesson open here, and Back leads back to this page.
    await page.getByRole("link", { name: "See the whole game" }).first().click();
    await page.waitForURL(/\/app\/games\/[^/]+\/lessons\/\d+$/);
    await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
    await page.locator(".review figcaption").filter({ hasText: "What happened" }).first().waitFor();
    await page.getByRole("button", { name: `Back to ${title}` }).click();
    await page.getByRole("heading", { level: 1, name: title }).waitFor();
    await page.getByRole("button", { name: "Back to your progress" }).click();
    await page.getByRole("heading", { name: "Your progress" }).waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
  });

  await step("a row's actions show on hover or keyboard focus, with no box and no tooltip", async () => {
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Your games" }).click();
    const rows = page.getByRole("grid", { name: "Finished games" }).getByRole("row");
    await rows.first().waitFor();
    const row = rows.first();
    const trigger = row.getByRole("button", { name: /^Actions for the game on / });
    // How it looks, read from the page: seen at all (its own opacity and its parents'), its
    // border and its background, and its row's.
    const look = () =>
      trigger.evaluate((b) => {
        let opacity = 1;
        for (let e: Element | null = b; e; e = e.parentElement)
          opacity *= Number(getComputedStyle(e).opacity);
        const s = getComputedStyle(b);
        const borders = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth];
        return { opacity, borders, background: s.backgroundColor };
      });
    // Opacity eases in (UX-25): wait for it to settle where it should.
    const shows = async (seen: boolean, when: string) => {
      const want = seen ? 1 : 0;
      await page
        .waitForFunction(
          ({ el, want }) => {
            let opacity = 1;
            for (let e: Element | null = el; e; e = e.parentElement)
              opacity *= Number(getComputedStyle(e).opacity);
            return opacity === want;
          },
          { el: await trigger.elementHandle(), want },
          { timeout: 2_000 },
        )
        .catch(async () => {
          throw new Error(`the row's "…" has opacity ${(await look()).opacity} ${when}, not ${want}`);
        });
    };
    const focusedIs = async (target: Locator, name: string) => {
      // Focus is put back a frame after a menu leaves, so it is given a moment to land: a real
      // miss (on the page's body) still fails once the moment is up.
      const handle = await target.elementHandle();
      const landed = await page
        .waitForFunction((el) => el === document.activeElement, handle, { timeout: 2_000 })
        .then(
          () => true,
          () => false,
        );
      if (!landed)
        throw new Error(
          `expected focus on ${name}, got "${await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName)}"`,
        );
    };
    const noBox = async (when: string) => {
      const { borders } = await look();
      if (borders.some((w) => w !== "0px"))
        throw new Error(`the row's "…" has a border ${when}: ${borders.join(" ")}`);
    };

    // At rest, with a mouse, it hides until wanted (UX-23), and has no box of its own.
    await page.mouse.move(0, 0);
    await shows(false, "at rest");
    await noBox("at rest");
    if ((await look()).background !== "rgba(0, 0, 0, 0)")
      throw new Error(`the row's "…" has a background at rest: ${(await look()).background}`);
    await shot("6c-games-kebab-rest");
    await row.hover();
    await shows(true, "with its row hovered");
    await shot("6c-games-kebab-row-hover");
    // Hovered itself, a step on from the row's own hover (UX-8), and no tooltip: its icon says it.
    await trigger.hover();
    await page.waitForTimeout(1_000);
    if (await page.getByRole("tooltip").count()) throw new Error(`the row's "…" shows a tooltip`);
    const hovered = await look();
    if (hovered.background === "rgba(0, 0, 0, 0)")
      throw new Error(`the row's "…" has no hover background of its own: ${hovered.background}`);
    await noBox("hovered");
    await shot("6c-games-kebab-hover");
    // Opened and closed with the mouse, it hides once the pointer leaves: focus from a click
    // doesn't show it (UX-22), only keyboard focus does.
    await trigger.click();
    const menu = page.getByRole("menu", { name: /^Actions for the game on / });
    await menu.waitFor();
    await noBox("with its menu open");
    // Outside the menu, on the heading's place: the menu's underlay takes the click.
    const heading = await page.getByRole("heading", { name: "Your games" }).boundingBox();
    if (!heading) throw new Error("no heading to click beside");
    await page.mouse.click(heading.x + 2, heading.y + 2);
    await menu.waitFor({ state: "hidden" });
    await page.mouse.move(0, 0);
    await shows(false, "after its menu closed by mouse");

    // By keyboard: the row, then a right arrow to its "…", which shows; Esc goes back to the row.
    await row.focus();
    // Only switches React Aria to keyboard mode: with one row, focus stays on it.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await focusedIs(row, "the first row");
    await shows(true, "with its row focused by keyboard");
    await page.keyboard.press("ArrowRight");
    await focusedIs(trigger, `the row's "…"`);
    await shows(true, "focused by keyboard");
    await page.keyboard.press("Escape");
    await focusedIs(row, "the row, after Esc");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await focusedIs(row, "the row, after a left arrow");
    // Enter on it opens its menu, not the game; closing the menu puts focus back on it.
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await menu.waitFor();
    await shows(true, "with its menu open");
    await shot("6c-games-kebab-menu-open");
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await focusedIs(trigger, `the row's "…", after its menu closed`);
    // A left arrow from it goes back to the row, so the list is still one tab stop.
    await page.keyboard.press("ArrowLeft");
    await focusedIs(row, 'the row, after a left arrow from its "…"');
    // Back where it started, so the steps after it find the history they expect.
    await page.getByRole("button", { name: "Back", exact: true }).click();
  });

  await step("past games, from the account menu, open their review", async () => {
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Your games" }).click();
    await page.getByRole("heading", { name: "Your games" }).waitFor();
    const rows = page.getByRole("grid", { name: "Finished games" }).getByRole("row");
    await rows.first().waitFor();
    if ((await rows.count()) < 3) throw new Error(`expected 3 finished games, got ${await rows.count()}`);
    await shot("6c-games", true);
    // Each row has its game's actions at its end, shown on hover: its PGN, then deleting it.
    await rows.first().hover();
    await rows
      .first()
      .getByRole("button", { name: /^Actions for the game on / })
      .click();
    const actions = page.getByRole("menu", { name: /^Actions for the game on / });
    for (const name of ["Download PGN", "Copy PGN", "Delete game"])
      await actions.getByRole("menuitem", { name }).waitFor();
    await page.keyboard.press("Escape");
    await actions.waitFor({ state: "hidden" });
    // The newest: the game resigned with lessons.
    await rows.first().click();
    await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
    await page.getByText("You resigned.").first().waitFor();
    await page.locator(".review").getByRole("button", { expanded: false }).first().click();
    await page.locator("figcaption").filter({ hasText: "What happened" }).waitFor();
    await expectTabbableBoards(page, []);
    await page.getByRole("button", { name: "Back to your games" }).click();
    await page.getByRole("heading", { name: "Your games" }).waitFor();
    // In-app navigation moves focus to the new page's heading, and the tab names the page.
    await page
      .waitForFunction(() => document.activeElement?.textContent === "Your games", null, { timeout: 5_000 })
      .catch(async () => {
        throw new Error(`expected focus on the page's heading, got "${await focusedText(page)}"`);
      });
    if ((await page.title()) !== "Your games | Chess Teacher")
      throw new Error(`title: ${await page.title()}`);
    // The oldest: the game whose lesson was revealed, so its review shows the coach's explanation.
    await rows.nth(2).click();
    await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
    await page
      .locator(LESSON_ROWS)
      .filter({ hasText: onPage(moveText(lessonMove(lesson), "en-GB")) })
      .click();
    await page.getByText("Your coach", { exact: true }).waitFor();
    await page.getByText(/^\(Sample\)/).waitFor();
    await shot("6d-past-game-coach", true);
    await page.getByRole("button", { name: "Back to your games" }).click();
    await page.getByRole("heading", { name: "Your games" }).waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
  });

  await step(
    "filter your games: a count on the button, kept in the URL, and a way out of no matches",
    async () => {
      await page.getByRole("button", { name: "Account" }).click();
      await page.getByRole("menuitem", { name: "Your games" }).click();
      const rows = page.getByRole("grid", { name: "Finished games" }).getByRole("row");
      await rows.first().waitFor();
      const all = await rows.count();
      // Every game so far was resigned here: none was won.
      await page.getByRole("button", { name: "Filter", exact: true }).click();
      const filters = page.getByRole("dialog", { name: "Filter games" });
      // Each check waits for the server's list for these filters, not the last one still shown.
      const listed = (query: string) =>
        page.waitForResponse((r) => r.url().endsWith(`/api/games?status=finished&${query}`) && r.ok());
      const won = listed("outcome=won");
      await filters.getByRole("radio", { name: "Won" }).check({ force: true });
      await won;
      await page.getByText("No games match these filters.").waitFor();
      await page.getByRole("button", { name: "Filter (1 on)" }).waitFor();
      const wonHere = listed("source=played&outcome=won");
      await filters.getByRole("radio", { name: "Played here" }).check({ force: true });
      await wonHere;
      await page.getByRole("button", { name: "Filter (2 on)" }).waitFor();
      await page.getByText("No games match these filters.").waitFor();
      await shot("6c2-games-filters");
      await page.emulateMedia({ colorScheme: "dark" });
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
      await shot("6c2-games-filters-dark");
      await page.emulateMedia({ colorScheme: null });
      const desktop = page.viewportSize();
      await page.setViewportSize({ width: 375, height: 812 });
      await shot("6c2-games-filters-phone");
      if (desktop) await page.setViewportSize(desktop);
      await page.keyboard.press("Escape");
      await filters.waitFor({ state: "detached" });

      // A reload keeps the filters: they're in the URL.
      if (new URL(page.url()).search !== "?source=played&outcome=won")
        throw new Error(`the URL doesn't name the filters: ${page.url()}`);
      await page.reload();
      await page.getByText("No games match these filters.").waitFor();
      await page.getByRole("button", { name: "Filter (2 on)" }).waitFor();
      await shot("6c3-games-no-match", true);
      await page.getByRole("button", { name: "Clear filters" }).click();
      await rows.nth(all - 1).waitFor();
      if ((await rows.count()) !== all)
        throw new Error(`expected ${all} games once cleared, got ${await rows.count()}`);
      await page.getByRole("button", { name: "Filter", exact: true }).waitFor();
      if (new URL(page.url()).search !== "") throw new Error(`clearing left ${page.url()}`);
      await page.getByRole("button", { name: "Back", exact: true }).click();
    },
  );

  // Home, with a game in progress: the ones posted above and never finished.
  const homePage = () =>
    page.getByRole("heading", { level: 1, name: "Game in progress" }).waitFor({ timeout: 30_000 });
  const pastGamePage = () => page.locator("#past-square-e1").waitFor({ timeout: 30_000 });

  await step("a past game has its own URL: reload, back and forward", async () => {
    await page.waitForURL(`${BASE}/app/`);
    await homePage();
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Your games" }).click();
    await page.getByRole("heading", { name: "Your games" }).waitFor();
    await page.waitForURL(`${BASE}/app/games`);
    await page.getByRole("grid", { name: "Finished games" }).getByRole("row").first().click();
    await page.waitForURL(/\/app\/games\/[^/]+$/);
    await pastGamePage();
    // A refresh, or a link someone opens later, shows the same game.
    await page.reload();
    await pastGamePage();
    await page.getByRole("heading", { name: "Game review" }).waitFor();
    await page.getByText("You resigned.").first().waitFor();
    if ((await page.title()) !== "Game review | Chess Teacher")
      throw new Error(`title: ${await page.title()}`);
    // The browser's own buttons move between the app's pages.
    await page.goBack();
    await page.getByRole("heading", { name: "Your games" }).waitFor();
    await page.goBack();
    await homePage();
    await page.goForward();
    await page.getByRole("heading", { name: "Your games" }).waitFor();
    await page.goForward();
    await pastGamePage();
    // In-app Back from a deep link, with no page of the app before it, goes to Home.
    await page.goto(`${BASE}/app/progress`);
    await page.getByRole("heading", { name: "Your progress" }).waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.waitForURL(`${BASE}/app/`);
    await homePage();
    // Home is the app itself: the tab says only its name.
    if ((await page.title()) !== "Chess Teacher") throw new Error(`title: ${await page.title()}`);
  });

  await step("sign out and back in", async () => {
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.getByRole("heading", { name: "Welcome back" }).waitFor({ timeout: 30_000 });
    await page.getByLabel("Email").fill(EMAIL);
    // An empty password, refused by the browser's own check: the box round the field and its
    // button turns the warning colour, not just the borderless input inside it.
    await page.getByRole("button", { name: "Sign in" }).click();
    const passwordBox = page.getByLabel("Password", { exact: true }).locator("..");
    const boxBorder = await passwordBox.evaluate((box) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--color-warning)";
      document.body.append(probe);
      const warning = getComputedStyle(probe).color;
      probe.remove();
      return { border: getComputedStyle(box).borderTopColor, warning };
    });
    if (boxBorder.border !== boxBorder.warning)
      throw new Error(`invalid password box border: ${boxBorder.border}, not ${boxBorder.warning}`);
    await page.getByLabel("Password", { exact: true }).fill("wrong password!");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("alert").waitFor();
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("heading", { level: 1, name: "Game in progress" }).waitFor({ timeout: 30_000 });
  });

  await step("Home, with a game in progress: which it is, the latest games, and Resume game", async () => {
    // The game doesn't open by itself: Home says which it is.
    if (await page.getByRole("grid", { name: "Game board" }).count())
      throw new Error("the game in progress opened by itself");
    const main = page.getByRole("main");
    await main.getByText(/^vs \d+ · you are (White|Black) · move \d+$/).waitFor();
    await main.getByRole("button", { name: "New game" }).waitFor();
    // The player has lessons by now: a focus, said in words, and three games at most.
    await main.getByRole("heading", { level: 2, name: "Your focus" }).waitFor({ timeout: 30_000 });
    await main.getByText(/^This comes up (less often|more often|about as often|most) /).waitFor();
    await main.getByRole("link", { name: "See your progress on it" }).waitFor();
    const recent = main.getByRole("grid", { name: "Recent games" }).getByRole("row");
    if ((await recent.count()) !== 3) throw new Error(`Home lists ${await recent.count()} games, not 3`);
    const first = (await recent.first().textContent()) ?? "";
    if (!/^vs \d+ · (Won|Lost|Drawn)\d+ lessons?$/.test(first))
      throw new Error(`Home's latest game reads "${first}"`);
    await shot("6e0-home-resume", true);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    await shot("6e0-home-resume-dark", true);
    await page.emulateMedia({ colorScheme: null });
    await main.getByRole("link", { name: "See all games" }).waitFor();
    // A row opens its game's review, and Back comes home.
    await recent.first().click();
    await page.waitForURL(/\/app\/games\/[^/]+$/);
    await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Back to home" }).click();
    await page.waitForURL(`${BASE}/app/`);
    await main.getByRole("button", { name: "Resume game" }).click();
    await page.waitForURL(`${BASE}/app/play`);
    // The most recent unfinished game (the rewound one).
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 60_000 });
  });

  await step("away from a game in progress, the way back to it is clear", async () => {
    const openPastGame = async () => {
      await page.getByRole("button", { name: "Account" }).click();
      await page.getByRole("menuitem", { name: "Your games" }).click();
      await page.getByRole("grid", { name: "Finished games" }).getByRole("row").first().click();
      await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
    };
    await openPastGame();
    await page.getByRole("button", { name: "Back to the current game" }).first().waitFor();
    await shot("6e-past-game-in-progress", true);
    // Keep playing goes back to the board, not just shuts the dialog over the past game.
    await page.getByRole("button", { name: "New game" }).click();
    await page.getByRole("alertdialog", { name: "Start a new game?" }).waitFor();
    await page.getByRole("button", { name: "Keep playing" }).click();
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
    // The review's own next step is the game in progress, not a new game that would resign it.
    await openPastGame();
    await page.locator(".review").getByRole("button", { name: "Back to the current game" }).click();
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
  });

  await step(
    "the theme, from the account menu: applies at once, overrides the device, is remembered",
    async () => {
      // The key src/lib/theme.ts keeps the choice under (not imported: this runs under plain node).
      const THEME_KEY = "chess-teacher.theme";
      const dataTheme = (p: Page) => p.evaluate(() => document.documentElement.getAttribute("data-theme"));
      const canvas = (p: Page) => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const choose = async (p: Page, name: string) => {
        const radio = p.getByRole("menuitemradio", { name });
        await radio.click();
        if ((await radio.getAttribute("aria-checked")) !== "true") throw new Error(`${name} isn't checked`);
        // UX-36: the check mark, not colour alone, says which is chosen: one check, beside it.
        if (!(await radio.locator("svg:visible").count())) throw new Error(`${name} has no visible check`);
        const checks = await p.getByRole("menuitemradio").locator("svg:visible").count();
        if (checks !== 1) throw new Error(`${checks} themes show a check after choosing ${name}`);
      };
      // Controls fade between colours (UX-25): let them settle before a screenshot.
      const settled = (p: Page) =>
        p.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
      const openMenu = async (p: Page) => {
        await p.getByRole("button", { name: "Account" }).click();
        await p.getByRole("menuitemradio", { name: "System" }).waitFor();
      };

      await page.emulateMedia({ colorScheme: "light" });
      await openMenu(page);
      if ((await page.getByRole("menuitemradio", { name: "System" }).getAttribute("aria-checked")) !== "true")
        throw new Error("System isn't the default theme");
      // Sign out stays the last item, below the theme.
      const items = page.getByRole("menu").locator('[role="menuitem"], [role="menuitemradio"]');
      const lastItem = (await items.last().textContent())?.trim();
      if (lastItem !== "Sign out") throw new Error(`the account menu ends with ${lastItem}, not Sign out`);
      await settled(page);
      const lightCanvas = await canvas(page);
      await choose(page, "Dark");
      // Applied at once, with no Save, and the menu stays open on the choice.
      if ((await dataTheme(page)) !== "dark")
        throw new Error(`data-theme is ${await dataTheme(page)}, not dark`);
      await settled(page);
      const darkCanvas = await canvas(page);
      if (darkCanvas === lightCanvas) throw new Error("choosing Dark didn't change the page's colours");
      await shot("8-theme-dark");

      // Light holds against a dark device.
      await page.emulateMedia({ colorScheme: "dark" });
      await choose(page, "Light");
      if ((await dataTheme(page)) !== "light") throw new Error("data-theme isn't light");
      await settled(page);
      if ((await canvas(page)) !== lightCanvas) throw new Error("Light doesn't hold against a dark device");
      await shot("8b-theme-light-on-dark-device");

      // System follows the device again, and keeps nothing.
      await choose(page, "System");
      if ((await dataTheme(page)) !== null) throw new Error("System left a data-theme on the page");
      await settled(page);
      if ((await canvas(page)) !== darkCanvas) throw new Error("System doesn't follow a dark device");
      if ((await page.evaluate((k) => localStorage.getItem(k), THEME_KEY)) !== null)
        throw new Error("System left a stored theme");

      // Remembered: a reload paints the chosen theme from the start.
      await page.emulateMedia({ colorScheme: "light" });
      await choose(page, "Dark");
      await page.keyboard.press("Escape");
      await page.reload();
      await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
      if ((await dataTheme(page)) !== "dark") throw new Error("the dark theme didn't survive a reload");
      await openMenu(page);
      if ((await page.getByRole("menuitemradio", { name: "Dark" }).getAttribute("aria-checked")) !== "true")
        throw new Error("Dark isn't checked after a reload");
      await page.keyboard.press("Escape");
      await settled(page);
      await shot("8c-theme-dark-game");

      // On a phone, in both themes; and the landing page, which has no control, honours the choice.
      const themePhone = await browser.newContext({
        viewport: { width: 375, height: 812 },
        locale: "en-GB",
        colorScheme: "light",
        deviceScaleFactor: scale,
        storageState: await context.storageState(),
      });
      try {
        const p = await themePhone.newPage();
        await p.goto(BASE);
        if ((await dataTheme(p)) !== "dark") throw new Error("the landing page ignores the chosen theme");
        await settled(p);
        const darkLanding = await canvas(p);
        await p.screenshot({ path: join(outDir, "8d-theme-dark-landing-phone.png"), fullPage: true });
        // The colours follow the attribute: System on a light device paints light, and so does
        // Light on a dark one.
        await p.evaluate((k) => localStorage.removeItem(k), THEME_KEY);
        await p.reload();
        await settled(p);
        const lightLanding = await canvas(p);
        if (lightLanding === darkLanding)
          throw new Error(
            "the landing page looks the same with Dark chosen as with System on a light device",
          );
        await p.evaluate((k) => localStorage.setItem(k, "light"), THEME_KEY);
        await p.emulateMedia({ colorScheme: "dark" });
        await p.reload();
        await settled(p);
        if ((await canvas(p)) !== lightLanding)
          throw new Error("the landing page doesn't hold Light against a dark device");
        await p.evaluate((k) => localStorage.setItem(k, "dark"), THEME_KEY);
        await p.emulateMedia({ colorScheme: "light" });
        await p.goto(`${BASE}/app/play`);
        await p.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
        await openMenu(p);
        await settled(p);
        await p.screenshot({ path: join(outDir, "8e-theme-dark-phone.png") });
        await choose(p, "Light");
        await settled(p);
        await p.screenshot({ path: join(outDir, "8f-theme-light-phone.png") });
      } finally {
        await themePhone.close();
      }

      // Back to the device's theme for the steps after this one.
      await page.emulateMedia({ colorScheme: null });
      await openMenu(page);
      await choose(page, "System");
      await page.keyboard.press("Escape");
      await page.reload();
      await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
      if ((await dataTheme(page)) !== null) throw new Error("System didn't survive a reload");
    },
  );

  await step("licences, from the account menu on a game screen", async () => {
    // A game screen fills the window: no footer, so the licences are in the menu only.
    if (await page.getByRole("contentinfo").count()) throw new Error("a game screen has a footer");
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Licences" }).click();
    await page.getByRole("heading", { name: "Licences" }).waitFor();
    await page.waitForURL(`${BASE}/app/licences`);
  });

  await step("a review shows how a forced mate goes, without moving its own board", async () => {
    // 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6, and the engine sees 4. Qxf7#.
    const moves = ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6"];
    const state: SessionState = {
      ...newSession({ userColour: "w" }),
      moves,
      scores: [30, 30, 30, 30, 30, MATE_SCORE - 1],
      mateLines: [null, null, null, null, null, ["h5f7"]],
    };
    await postGame(page, gameBody(state));
    await page.goto(`${BASE}/app/play`);
    await page.getByRole("button", { name: "Resign" }).click();
    await page.getByRole("button", { name: "Resign game" }).click();
    await page.getByRole("heading", { name: "Game review" }).waitFor();
    const board = page.getByRole("grid", { name: "Game board" });
    const before = await board.textContent();
    await page
      .getByRole("button", { name: /^You can force checkmate in 1 move: the engine expects 4\.\sQxf7#/ })
      .click();
    const popover = page.getByRole("dialog", { name: "Moves 4. Qxf7# to 4. Qxf7#" });
    await popover.getByRole("grid", { name: "Board before 4. Qxf7#" }).waitFor();
    await popover.getByRole("button", { name: "Forward" }).click();
    await popover.getByRole("grid", { name: "Board after 4. Qxf7#" }).waitFor();
    await shot("6f-mate-line", true);
    await page.emulateMedia({ colorScheme: "dark" });
    // Colours ease to the new scheme: shoot once they're there.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    await shot("6f-mate-line-dark", true);
    await page.emulateMedia({ colorScheme: null });
    if ((await board.textContent()) !== before) throw new Error("the review's board moved with the line");
    await page.keyboard.press("Escape");
  });

  await step("a reviewed game's opening name leads to the opening's page, and back", async () => {
    // 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5: an Italian Game, which has a page.
    const moves = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"];
    await postGame(page, gameBody({ ...newSession({ userColour: "w" }), moves }));
    await page.goto(`${BASE}/app/play`);
    await page.getByRole("button", { name: "Resign" }).click();
    await page.getByRole("button", { name: "Resign game" }).click();
    await page.getByRole("heading", { name: "Game review" }).waitFor();
    // Plain text, then a link once the registry has loaded.
    await page
      .locator(".review")
      .getByRole("link", { name: /^Italian Game/ })
      .click();
    await page.waitForURL(`${BASE}/app/openings/italian`);
    await page.getByRole("heading", { level: 1, name: "Italian Game" }).waitFor();
    await page.goBack();
    await page.getByRole("heading", { name: "Game review" }).waitFor();
  });

  await step(
    "an opening's page, signed out, on a phone: its line on a board, then its sections",
    async () => {
      const visitor = await browser.newContext({
        viewport: { width: 375, height: 812 },
        deviceScaleFactor: scale,
        isMobile: true,
        hasTouch: true,
        locale: "en-GB",
      });
      try {
        const v = await visitor.newPage();
        v.on("pageerror", (e) => errors.push(e.message));
        v.on(
          "console",
          (msg) => msg.type() === "error" && errors.push(`${msg.text()} ${msg.location().url}`),
        );
        await v.goto(`${BASE}/app/openings/italian`);
        await v.getByRole("heading", { level: 1, name: "Italian Game" }).waitFor({ timeout: 30_000 });
        const board = v.getByRole("grid", { name: "Opening board" });
        await board.waitFor();
        // 1. e4 e5 2. Nf3 Nc6 3. Bc4, stepped back to the start and forward again.
        const moves = v.locator(".moves").getByRole("button", { name: /\(\w+'s move \d+: / });
        if ((await moves.count()) !== 5)
          throw new Error(`the Italian's line has ${await moves.count()} moves`);
        const stepper = v.getByRole("group", { name: "Step through the opening" });
        await stepper.getByRole("button", { name: "Start" }).click();
        await stepper.getByText("Start", { exact: true }).waitFor();
        await stepper.getByRole("button", { name: "Forward" }).click();
        for (const name of ["What it is", "If your opponent plays it", "Principles it teaches", "Sources"])
          await v.getByRole("heading", { level: 2, name }).waitFor();
        // Signed out, a principle is named, not linked: its page needs an account.
        if (await v.locator('a[href*="/progress/"]').count())
          throw new Error("a principle links to a page that needs an account");
        const source = v.getByRole("link", { name: /\(opens in a new tab\)$/ }).first();
        if ((await source.getAttribute("target")) !== "_blank")
          throw new Error("a source doesn't open in a new tab");
        // The board fits the phone's width (UX-40).
        const box = await board.boundingBox();
        if (!box || box.x < 0 || box.x + box.width > 375)
          throw new Error(`the board overflows: ${JSON.stringify(box)}`);
        if (await v.evaluate(() => document.documentElement.scrollWidth > window.innerWidth))
          throw new Error("the opening's page scrolls sideways at 375px");
        await v.screenshot({ path: join(outDir, "9a-opening-page-phone.png"), fullPage: true });
        await v.emulateMedia({ colorScheme: "dark" });
        await v.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
        await v.screenshot({ path: join(outDir, "9a-opening-page-phone-dark.png"), fullPage: true });
        // The way back for a visitor is to the start: signing in.
        // The replay's stepper has a Back of its own (a step back); the page's is the text one.
        await v
          .getByRole("button", { name: "Back", exact: true })
          .and(v.getByText("Back", { exact: true }))
          .click();
        await v.getByRole("heading", { name: "Welcome back" }).waitFor({ timeout: 30_000 });
      } finally {
        await visitor.close();
      }
    },
  );

  // The Ruy Lopez's first sentence is bound to its line, 1. e4 e5 2. Nf3 Nc6 3. Bb5.
  const RUY_SENTENCE = /^White brings out the king's knight, .* pawn on e5 \(show on the board\)$/;

  /** The line's sheet: the board where the line ends, and both sides' moves with numbers. */
  async function ruyPopover(p: Page) {
    const dialog = p.getByRole("dialog");
    await dialog.getByRole("grid", { name: "Board after 3. Bb5" }).waitFor();
    for (const [n, name] of [
      ["2.", /^Nc6 \(Black's move 2: /],
      ["3.", /^Bb5 \(White's move 3: /],
    ] as const)
      await dialog.locator(".moves li", { hasText: n }).getByRole("button", { name }).waitFor();
    return dialog;
  }

  /**
   * The line's sheet shows its board, the stepper and the line's moves all at once: the stepper's
   * buttons and the last row are on the screen, and the sheet hasn't scrolled to get them there.
   */
  async function lineFits(p: Page, dialog: Locator) {
    const { width, height } = await p.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    for (const [what, part] of [
      ["the stepper's Back", dialog.getByRole("button", { name: /^Back/ })],
      ["the stepper's Forward", dialog.getByRole("button", { name: /^Forward/ })],
      ["the row with Bb5", dialog.locator(".moves li", { hasText: "3." })],
    ] as const) {
      const box = await part.boundingBox();
      if (!box || box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > height)
        throw new Error(`${what} isn't on a ${width}x${height} screen: ${JSON.stringify(box)}`);
    }
    const scroll = await dialog.evaluate((el) => ({
      top: el.scrollTop,
      full: el.scrollHeight,
      shown: el.clientHeight,
    }));
    if (scroll.top !== 0 || scroll.full > scroll.shown + 1)
      throw new Error(`the line's sheet scrolls at ${width}x${height}: ${JSON.stringify(scroll)}`);
  }

  for (const height of [812, 667])
    await step(
      `a sentence on an opening's page, signed out, on a ${height}px phone: pressed, it shows its line's board, stepper and moves`,
      async () => {
        const visitor = await browser.newContext({
          viewport: { width: 375, height },
          deviceScaleFactor: scale,
          isMobile: true,
          hasTouch: true,
          locale: "en-GB",
        });
        try {
          const v = await visitor.newPage();
          v.on("pageerror", (e) => errors.push(e.message));
          v.on(
            "console",
            (msg) => msg.type() === "error" && errors.push(`${msg.text()} ${msg.location().url}`),
          );
          await v.goto(`${BASE}/app/openings/ruy-lopez`);
          const sentence = v.getByRole("button", { name: RUY_SENTENCE });
          await sentence.waitFor({ timeout: 30_000 });
          // The 44px touch area of each icon reaches past it: it must not widen the page.
          if (await v.evaluate(() => document.documentElement.scrollWidth > window.innerWidth))
            throw new Error("the opening's page scrolls sideways at 375px with its board icons");
          await sentence.tap();
          const dialog = await ruyPopover(v);
          // It fits the phone, and the page still doesn't scroll sideways.
          const box = await dialog.boundingBox();
          if (!box || box.x < 0 || box.x + box.width > 375)
            throw new Error(`the sheet overflows: ${JSON.stringify(box)}`);
          await lineFits(v, dialog);
          const name = height === 812 ? "9b-opening-span-phone" : `9b-opening-span-phone-${height}`;
          await v.screenshot({ path: join(outDir, `${name}.png`) });
          await v.emulateMedia({ colorScheme: "dark" });
          await v.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
          await v.screenshot({ path: join(outDir, `${name}-dark.png`) });
          await v.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
        } finally {
          await visitor.close();
        }
      },
    );

  await step(
    "a sentence on an opening's page: hover only tints it, keys step its line, Escape returns to it",
    async () => {
      await page.goto(`${BASE}/app/openings/ruy-lopez`);
      const sentence = page.getByRole("button", { name: RUY_SENTENCE });
      await sentence.waitFor({ timeout: 30_000 });
      const paragraph = sentence.locator("xpath=ancestor::p[1]");
      // Hovering scrolls the page to the words, so a box on the screen would move for that reason
      // alone: measure the words by their place and size in the paragraph, and the paragraph's size.
      const measure = async () => {
        const [words, box] = [await sentence.boundingBox(), await paragraph.boundingBox()];
        if (!words || !box) throw new Error("the sentence or its paragraph isn't on the page");
        return [words.x - box.x, words.y - box.y, words.width, words.height, box.width, box.height];
      };
      await page.mouse.move(0, 0);
      const before = await measure();
      const tint = () => sentence.evaluate((el) => getComputedStyle(el).backgroundColor);
      const rest = await tint();
      await sentence.hover();
      // Colours fade (UX-25): let the tint settle before measuring.
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
      const after = await measure();
      if (JSON.stringify(after) !== JSON.stringify(before))
        throw new Error(`hover moved the words: ${JSON.stringify(before)} then ${JSON.stringify(after)}`);
      if ((await tint()) === rest) throw new Error("hover doesn't tint the sentence");
      await shot("9c-opening-span-hover");
      await page.mouse.move(0, 0);

      // By keyboard: open it, step back a move with the arrow keys, then close it.
      await sentence.focus();
      await page.keyboard.press("Enter");
      const dialog = await ruyPopover(page);
      await lineFits(page, dialog);
      await page.keyboard.press("ArrowLeft");
      await dialog.getByRole("grid", { name: "Board after 2… Nc6" }).waitFor();
      await page.keyboard.press("End");
      await dialog.getByRole("grid", { name: "Board after 3. Bb5" }).waitFor();
      await shot("9c-opening-span");
      await page.emulateMedia({ colorScheme: "dark" });
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
      await shot("9c-opening-span-dark");
      await page.emulateMedia({ colorScheme: null });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      if (!(await sentence.evaluate((el) => el === document.activeElement)))
        throw new Error("Escape didn't return focus to the sentence");
    },
  );

  await step("a missed mate is taught as it happens, with the mate a press away", async () => {
    // White mates with 1. Ra8+ Rd8 2. Rxd8#, plays 1. h3 instead, and Black covers with 1... Rd8.
    const start = "6k1/5ppp/8/8/8/8/3r1PPP/R5K1 w - - 0 1";
    const at = (moves: string[]) => new Game(start, moves).fen;
    const lines: Record<string, Candidate[]> = {
      [start]: [{ move: "a1a8", score: MATE_SCORE - 3, pv: ["a1a8", "d2d8", "a8d8"] }],
      [at(["h2h3"])]: [{ move: "d2d8", score: 0, pv: ["d2d8"] }],
    };
    const engine = {
      analyse: (fen: string) => Promise.resolve(lines[fen] ?? []),
      play: () => Promise.resolve("d2d8"),
    };
    const engines: Engines = { analyst: engine, opponent: engine };
    let state = newSession({ userColour: "w", startFen: start });
    state = (await userMove(state, "h2h3", engines)).state;
    state = (await opponentMove(state, engines)).state;
    state = (await startUserTurn(state, engines)).state;
    await postGame(page, gameBody(state, { lessonId: 1 }));
    await page.goto(`${BASE}/app/play`);
    await page.getByRole("heading", { name: "Your last move missed a forced checkmate." }).waitFor();
    await page.getByText("Your coach", { exact: true }).waitFor({ timeout: 30_000 });
    await page
      .getByRole("button", { name: /^1\.\sRa8\+ Rd8 2\.\sRxd8# would have forced checkmate\./ })
      .click();
    const popover = page.getByRole("dialog", { name: "Moves 1. Ra8+ to 2. Rxd8#" });
    await popover.getByRole("grid", { name: "Board before 1. Ra8+" }).waitFor();
    for (let i = 0; i < 3; i++) await popover.getByRole("button", { name: "Forward" }).click();
    await popover.getByRole("grid", { name: "Board after 2. Rxd8#" }).waitFor();
    await shot("6g-missed-mate", true);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    await shot("6g-missed-mate-dark", true);
    await page.emulateMedia({ colorScheme: null });
    await page.keyboard.press("Escape");
  });

  await step("a chance missed with the last move is revealed by the app, naming the move", async () => {
    // White wins the knight with 1. Rxe5, plays 1. h3 instead, and Black's knight gets away.
    // The app sees the chance has gone when White's turn starts, and reveals it itself.
    const start = "r5k1/5ppp/8/4n3/8/8/5PPP/4R1K1 w - - 0 1";
    const lines: Record<string, Candidate[]> = {
      [start]: [{ move: "e1e5", score: 0, pv: ["e1e5"] }],
      [new Game(start, ["h2h3"]).fen]: [{ move: "e5c6", score: 300, pv: ["e5c6"] }],
    };
    const engine = {
      analyse: (fen: string) => Promise.resolve(lines[fen] ?? []),
      play: () => Promise.resolve("e5c6"),
    };
    const engines: Engines = { analyst: engine, opponent: engine };
    let state = newSession({ userColour: "w", startFen: start });
    state = (await userMove(state, "h2h3", engines)).state;
    state = (await opponentMove(state, engines)).state;
    await postGame(page, gameBody(state));
    await page.goto(`${BASE}/app/play`);
    await page
      .getByRole("heading", { name: "Your last move missed a chance to win material." })
      .waitFor({ timeout: 60_000 });
    await page.getByText("Your coach", { exact: true }).waitFor({ timeout: 30_000 });
    await page
      .locator(".reveal p")
      .filter({ hasText: /^Instead of .*h3.*, there was a clearly better move\./ })
      .waitFor();
    await expectNoSearch(page);
    await shot("6h-missed-material", true);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    await shot("6h-missed-material-dark", true);
    await page.emulateMedia({ colorScheme: null });
  });

  await step("a pack's rule is taught after the opponent's reply, in the pack's words", async () => {
    // Move 10 of an Italian, the king still at home, and the player plays 10. b3, not castling:
    // the built-in castling_delayed rule, loaded and judged in the browser. It needs the engine
    // to agree the move cost 30 cp: Stockfish at the app's depth has b3 about 40 cp below
    // 10. Nd5, under the 70 cp at which diagnosis would teach it instead. Castling, which the
    // rule advises, is within 30 cp of Nd5 and 30 to 36 cp above b3, near the margin. (10. h3
    // costs about 10 cp, and the engine lets it off.)
    const start = "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 0 10";
    await postGame(page, gameBody(newSession({ userColour: "w", startFen: start })));
    await page.goto(`${BASE}/app/play`);
    await page.getByText(YOUR_MOVE).waitFor({ timeout: 60_000 });
    await page.locator("#main-square-b2").click();
    await page.getByRole("gridcell", { name: /^b3, empty, you can move here$/ }).waitFor({ timeout: 5_000 });
    await page.locator("#main-square-b3").click();
    // The reveal opens with the rule's title, from its pack.
    await page.getByRole("heading", { name: "Castle early", exact: true }).waitFor({ timeout: 60_000 });
    await page
      .getByText(
        "It's move 10 and your king is still in the centre. Castling tucks it away and brings a rook towards the middle.",
      )
      .waitFor();
    // The headline is the title; the rule's text doesn't say it again.
    const titles = await page.locator(".reveal").getByText("Castle early", { exact: true }).count();
    if (titles !== 1) throw new Error(`the rule's title shows ${titles} times in the reveal`);
    if (await page.getByText("Your coach", { exact: true }).count())
      throw new Error("a rule's lesson asked the coach");
    if (await lessonSwing(page).count())
      throw new Error("a rule's lesson shows a swing it has no figures for");
    // castling_delayed advises castling, so its better line, castling, is set beside what happened.
    await page.getByText("What happened", { exact: true }).waitFor();
    await page.getByText("The better move, then…", { exact: true }).waitFor();
    await shot("6i-rule-lesson", true);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
    await shot("6i-rule-lesson-dark", true);
    await page.emulateMedia({ colorScheme: null });
  });

  await step("import games from PGN: analysed here, dated as played, tagged PGN, and reviewed", async () => {
    // Black's 3... Nf6?? walks into mate; the second game breaks on an illegal move. The PGN gives
    // the day it was played and no time.
    const scholars = `[Date "2024.03.09"]\n[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? 4. Qxf7# 1-0`;
    const paste = `${scholars}\n\n[White "carol"]\n[Black "dave"]\n\n1. e4 e5 2. Ke3 *\n`;
    const shown = page.locator("main :not(.sr-only)");
    const bob = () =>
      page.getByRole("radiogroup", { name: "You played" }).getByRole("radio", { name: "Black: bob" });
    const remembered = "Remembered bob as your name in games from other sites.";
    const forgot = "Forgot bob as your name in games from other sites.";
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Your games" }).click();
    await page.getByRole("heading", { name: "Your games" }).waitFor();
    await page.getByRole("link", { name: "Import games" }).click();
    await page.getByRole("heading", { name: "Import games" }).waitFor();
    await page.waitForURL(`${BASE}/app/import`);
    await page.getByLabel("Games in PGN").fill(paste);
    await page.getByRole("button", { name: "Read the games" }).click();
    const game = page.getByRole("checkbox", { name: "Game 1: alice against bob" });
    if (!(await game.isChecked())) throw new Error("a game that reads isn't chosen to import");
    await page.getByText("Couldn't be read: 2. Ke3 isn't a legal move in its position.").waitFor();
    // Neither name is the account's or remembered, so the side waits for the player (UX-20).
    await page.getByRole("button", { name: "Analyse and import" }).click();
    await page.getByText("Choose the side you played.").waitFor();
    await shot("8-import-choose", true);
    await bob().check({ force: true });
    await page.getByRole("button", { name: "Analyse and import" }).click();
    await shown.getByText("1 game imported.", { exact: true }).waitFor({ timeout: 120_000 });
    await shown.getByText("1 game couldn't be read.", { exact: true }).waitFor();
    // The side chosen is remembered, and can be forgotten from here at once, with an Undo (UX-15).
    await shown.getByText(remembered, { exact: true }).waitFor({ timeout: 10_000 });
    await shot("8b-import-done", true);
    await page.emulateMedia({ colorScheme: "dark" });
    await shot("8b-import-done-dark", true);
    await page.emulateMedia({ colorScheme: null });
    const forget = page.getByRole("button", { name: "Forget", exact: true });
    const box = await forget.boundingBox();
    if (!box || box.height < 44 || box.width < 44)
      throw new Error(`the Forget button is ${box?.width}x${box?.height}, under 44px (UX-23)`);
    await forget.click();
    await shown.getByText(forgot, { exact: true }).waitFor();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await shown.getByText(remembered, { exact: true }).waitFor({ timeout: 10_000 });
    // Forgotten for good this time: the next game bob played waits for the player to choose.
    await forget.click();
    await shown.getByText(forgot, { exact: true }).waitFor();

    // The same game again is already imported, said so as soon as it's read, with its review,
    // and not offered to be analysed again: with nothing new, Analyse isn't offered at all.
    await page.getByRole("button", { name: "Import more games" }).click();
    await page.getByLabel("Games in PGN").fill(scholars);
    await page.getByRole("button", { name: "Read the games" }).click();
    await shown.getByText("Already imported", { exact: true }).waitFor({ timeout: 10_000 });
    await shown
      .getByText("Nothing new to import: every game here that reads was imported before.", { exact: true })
      .waitFor();
    await page.getByRole("status").getByText("1 game was imported before.", { exact: true }).waitFor();
    if (await page.getByRole("button", { name: "Analyse and import" }).count())
      throw new Error("Analyse is offered with nothing new to import");
    const review = page.getByRole("link", { name: "See the review" });
    const reviewBox = await review.boundingBox();
    if (!reviewBox || reviewBox.height < 44)
      throw new Error(`the link to the review is ${reviewBox?.height}px high, under 44px (UX-23)`);
    if (await page.getByRole("checkbox", { name: "Game 1: alice against bob" }).count())
      throw new Error("a game imported before is offered to be analysed again");
    await shot("8b2-import-already", true);
    await page.emulateMedia({ colorScheme: "dark" });
    await shot("8b2-import-already-dark", true);
    await page.emulateMedia({ colorScheme: null });

    // With a new game of bob's beside it, only that one is offered, and the forgotten name
    // doesn't choose its side.
    await page.getByRole("button", { name: "Change the games" }).click();
    await page
      .getByLabel("Games in PGN")
      .fill(`${scholars}\n\n[White "erin"]\n[Black "bob"]\n[Result "*"]\n\n1. d4 d5 *\n`);
    await page.getByRole("button", { name: "Read the games" }).click();
    await shown.getByText("Already imported", { exact: true }).waitFor({ timeout: 10_000 });
    await bob().waitFor();
    if (await bob().isChecked()) throw new Error("a forgotten name still chooses the side");
    await bob().check({ force: true });
    await page.getByRole("button", { name: "Analyse and import" }).click();
    await shown.getByText("1 game imported.", { exact: true }).waitFor({ timeout: 120_000 });
    await shown.getByText("1 game was already imported.", { exact: true }).waitFor();
    await shown.getByText(remembered, { exact: true }).waitFor({ timeout: 10_000 });

    await page.getByRole("link", { name: "See your games" }).click();
    // Listed by when it was played: its day, with no time, as the PGN gives none.
    const imported = page
      .getByRole("grid", { name: "Finished games" })
      .getByRole("row")
      .filter({ hasText: "As Black · Lost · PGN" });
    await imported.first().waitFor({ timeout: 10_000 });
    // Played in 2024, it sorts below the games played here today, not at the top as the newest
    // import. The list shows 20; this run has played far fewer, so they and it all show.
    const rowTexts = await page
      .getByRole("grid", { name: "Finished games" })
      .getByRole("row")
      .allTextContents();
    const at = rowTexts.findIndex((text) => text.includes("As Black · Lost · PGN"));
    // A game played here is the one that counts rewinds.
    if (!rowTexts.slice(0, Math.max(at, 0)).some((text) => text.includes("rewind")))
      throw new Error(
        `the game played in 2024 is listed above every game played here: ${rowTexts.join(" | ")}`,
      );
    await imported
      .first()
      .getByText("9 Mar 2024", { exact: true })
      .waitFor({ timeout: 5_000 })
      .catch(async () => {
        throw new Error(
          `the imported game reads "${await imported.first().textContent()}", not dated 9 Mar 2024`,
        );
      });
    await imported.first().click();
    await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
    // The real opponent played the mate: the review says so, and claims nothing about a bot.
    await page.getByText("Your opponent punished it in this game").waitFor();
    if (await page.getByText(/Not shown during the game|stronger player/).count())
      throw new Error("the review words an imported game as one played here");
    await shot("8c-import-review", true);

    // Explain this game (D18): the fake coach explains the lesson the import never revealed, and
    // its explanation shows in the lesson's row.
    const explainGame = page
      .locator(".review")
      .getByRole("button", { name: "Explain this game", exact: true });
    const explainBox = await explainGame.boundingBox();
    if (!explainBox || explainBox.height < 44)
      throw new Error(`Explain this game is ${explainBox?.height}px high, under 44px (UX-23)`);
    await explainGame.click();
    await page
      .locator(".review")
      .getByText(/^Your coach explained \d+ lessons? below/)
      .waitFor({ timeout: 30_000 });
    await page
      .locator(".review")
      .getByRole("button", { expanded: false })
      .filter({ hasText: "Your opponent punished it in this game" })
      .first()
      .click();
    await page.getByText(/^\(Sample\) .+ missed something$/).waitFor();
    await shot("8c2-import-explained", true);

    // Opened again, the import page chooses the side bob played for the player, in a game not
    // imported yet.
    await page.goto(`${BASE}/app/import`);
    await page.getByRole("heading", { name: "Import games" }).waitFor();
    await page.getByLabel("Games in PGN").fill(`[White "frank"]\n[Black "bob"]\n\n1. c4 c5 *\n`);
    await page.getByRole("button", { name: "Read the games" }).click();
    await bob().waitFor();
    if (!(await bob().isChecked())) throw new Error("a remembered name didn't choose the side");
  });

  await step(
    "your games name each game's opening, and the Opening filter narrows the list to one",
    async () => {
      await page.goto(`${BASE}/app/games`);
      const grid = page.getByRole("grid", { name: "Finished games" });
      const rows = grid.getByRole("row");
      // The imported Scholar's Mate (1. e4 e5 2. Bc4) names its opening, as plain text in its row.
      const bishops = rows.filter({ hasText: "As Black · Lost · PGN · Bishop's Opening" });
      await bishops.first().waitFor({ timeout: 10_000 });
      if (await bishops.first().locator("a").count())
        throw new Error("a game's opening is a link inside its row");
      const all = await rows.count();

      await page.getByRole("button", { name: "Filter", exact: true }).click();
      const filters = page.getByRole("dialog", { name: "Filter games" });
      // React Aria names the Select's button by its value, then its label.
      const field = filters.getByRole("button", { name: /^Any opening/ });
      await field.waitFor({ timeout: 10_000 });
      const fieldBox = await field.boundingBox();
      if (!fieldBox || fieldBox.height < 44)
        throw new Error(`the Opening filter is ${fieldBox?.height}px high, under 44px (UX-23)`);
      await field.click();
      await shot("6c4-games-opening-select");
      const listed = page.waitForResponse(
        (r) => r.url().endsWith("/api/games?status=finished&family=Bishop%27s+Opening") && r.ok(),
      );
      await page.getByRole("option", { name: /^Bishop's Opening/ }).click();
      await listed;
      await page.getByRole("button", { name: "Filter (1 on)" }).waitFor();
      await filters.getByRole("button", { name: /^Bishop's Opening/ }).waitFor();
      const narrowed = await rows.allTextContents();
      if (narrowed.length === 0 || narrowed.some((text) => !text.includes("Bishop's Opening")))
        throw new Error(`the Opening filter left games of other openings: ${narrowed.join(" | ")}`);
      await shot("6c4-games-opening-filtered");
      await page.emulateMedia({ colorScheme: "dark" });
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
      await shot("6c4-games-opening-filtered-dark");
      await page.emulateMedia({ colorScheme: null });
      if (new URL(page.url()).search !== "?family=Bishop%27s+Opening")
        throw new Error(`the URL doesn't name the opening: ${page.url()}`);

      // A family the player has no games of, from a hand-edited URL, matches none, and is offered
      // in the filter so it can be cleared.
      await page.keyboard.press("Escape");
      await filters.waitFor({ state: "detached" });
      await page.goto(`${BASE}/app/games?family=Grob+Opening`);
      await page.getByText("No games match these filters.").waitFor();
      await page.getByRole("button", { name: "Filter (1 on)" }).click();
      await filters.getByRole("button", { name: /^Grob Opening/ }).waitFor();
      await filters.getByRole("button", { name: "Clear filters" }).click();
      await rows.nth(all - 1).waitFor();
      if ((await rows.count()) !== all)
        throw new Error(`expected ${all} games once cleared, got ${await rows.count()}`);
      await filters.getByRole("button", { name: /^Any opening/ }).waitFor();
      if (new URL(page.url()).search !== "") throw new Error(`clearing left ${page.url()}`);
      await page.keyboard.press("Escape");
      await filters.waitFor({ state: "detached" });
    },
  );

  await step(
    "import games from Lichess by username: the side chosen, one imported before, listed as from Lichess",
    async () => {
      const shown = page.locator("main :not(.sr-only)");
      const fromLichess = async () => {
        await page.goto(`${BASE}/app/import`);
        await page.getByRole("heading", { name: "Import games" }).waitFor();
        await page.getByRole("radio", { name: "From Lichess" }).check({ force: true });
        await page.getByText("Your most recent rated rapid and classical games on Lichess.").waitFor();
      };
      await fromLichess();
      const username = page.getByLabel("Lichess username");
      await username.fill(SITE_PLAYER);
      await page.getByRole("button", { name: "Fetch my games" }).click();
      await page.getByRole("heading", { name: "Games to import" }).waitFor({ timeout: 30_000 });
      // The scholar's mate was pasted before: fetched from Lichess, it's the same game.
      await shown.getByText("Already imported", { exact: true }).waitFor({ timeout: 10_000 });
      if (await page.getByRole("checkbox", { name: `Game 2: alice against ${SITE_PLAYER}` }).count())
        throw new Error("a game pasted before is offered again when fetched from Lichess");
      const game = page.getByRole("checkbox", { name: `Game 1: ${SITE_PLAYER} against grace` });
      if (!(await game.isChecked())) throw new Error("a fetched game isn't chosen to import");
      // The username fetched by chooses the side.
      const white = page.getByRole("radio", { name: `White: ${SITE_PLAYER}` });
      if (!(await white.isChecked())) throw new Error("the username fetched by didn't choose the side");
      await shot("8d-import-fetch-choose", true);
      await page.emulateMedia({ colorScheme: "dark" });
      await shot("8d-import-fetch-choose-dark", true);
      await page.emulateMedia({ colorScheme: null });
      await page.getByRole("button", { name: "Analyse and import" }).click();
      await shown.getByText("1 game imported.", { exact: true }).waitFor({ timeout: 120_000 });
      await shown.getByText("1 game was already imported.", { exact: true }).waitFor();

      await page.getByRole("link", { name: "See your games" }).click();
      await page
        .getByRole("grid", { name: "Finished games" })
        .getByRole("row")
        .filter({ hasText: "As White · Drawn · Lichess" })
        .first()
        .waitFor({ timeout: 10_000 });

      // Again, the name is remembered for Lichess, and every game fetched was imported before.
      await fromLichess();
      await page
        .waitForFunction(
          (name) => document.querySelector<HTMLInputElement>('input[name="username"]')?.value === name,
          SITE_PLAYER,
          { timeout: 10_000 },
        )
        .catch(async () => {
          throw new Error(
            `the Lichess username reads "${await username.inputValue()}", not the one remembered`,
          );
        });
      await page.getByRole("button", { name: "Fetch my games" }).click();
      await shown
        .getByText("Nothing new to import: every game here that reads was imported before.", { exact: true })
        .waitFor({ timeout: 30_000 });
      if ((await shown.getByText("Already imported", { exact: true }).count()) !== 2)
        throw new Error("the games fetched again aren't both shown as imported before");

      // A name Lichess doesn't know is said so, with focus back on the name to fix it (UX-20).
      await fromLichess();
      await username.fill("no_such_player");
      await page.getByRole("button", { name: "Fetch my games" }).click();
      await page
        .getByRole("alert")
        .getByText("Lichess has no player called no_such_player. Check the spelling and try again.")
        .waitFor({ timeout: 30_000 });
      if ((await page.evaluate(() => document.activeElement?.getAttribute("name"))) !== "username")
        throw new Error("focus isn't on the username after Lichess didn't know it");
      await shot("8e-import-fetch-not-found", true);

      // Chess.com: its rated rapid games only, the side chosen by the username.
      await page.getByRole("radio", { name: "From Chess.com" }).check({ force: true });
      await page.getByLabel("Chess.com username").fill(SITE_PLAYER);
      await page.getByRole("button", { name: "Fetch my games" }).click();
      await page.getByRole("heading", { name: "Games to import" }).waitFor({ timeout: 30_000 });
      await page.getByRole("checkbox", { name: `Game 1: ${SITE_PLAYER} against carol` }).waitFor();
      if (await page.getByRole("checkbox", { name: /^Game 2/ }).count())
        throw new Error("a blitz game was fetched from Chess.com");
      if (!(await page.getByRole("radio", { name: `White: ${SITE_PLAYER}` }).isChecked()))
        throw new Error("the Chess.com username didn't choose the side");
    },
  );

  await step("a test game: punishing turned off, nothing to take back, tagged in the list", async () => {
    await openNewGame(page);
    // Punishing starts ticked, whatever the last game was, and says what turning it off does.
    await openMoreOptions(page);
    const punishText = "Punish me for my mistakes";
    const punish = page.getByRole("checkbox", { name: punishText });
    if (!(await punish.isChecked())) throw new Error("Punish me for my mistakes doesn't start ticked");
    const help = /^Turn off to play a test game: the opponent never gets better to punish a mistake/;
    const described = await page.evaluate(
      (ids) => ids.map((id) => document.getElementById(id)?.textContent ?? ""),
      ((await punish.getAttribute("aria-describedby")) ?? "").split(" "),
    );
    if (!described.some((t) => help.test(t)))
      throw new Error("the punish checkbox isn't described by its help");
    await page.getByText(punishText).click();
    if (await punish.isChecked()) throw new Error("the punish checkbox didn't untick");
    // A test game warns of nothing, so the warning can't be ticked.
    const warn = page.getByRole("checkbox", { name: "Warn me when my opponent spots a weakness" });
    if (await warn.isEnabled()) throw new Error("the warning can be chosen for a test game");
    if (await page.getByText(/becomes much better for a few moves to punish a mistake/).count())
      throw new Error("the rating still says the opponent levels up in a test game");
    await shot("9-test-game-settings");

    await page.getByRole("button", { name: "Start game" }).click();
    await page
      .getByText(/^Test game: the opponent never gets better to punish a mistake/)
      .waitFor({ timeout: 30_000 });
    await page.getByRole("status").filter({ hasText: YOUR_MOVE }).waitFor({ timeout: 30_000 });
    if (await page.getByRole("button", { name: /^(Undo|Redo)$/ }).count())
      throw new Error("a test game offers Undo or Redo");
    await shot("9b-test-game");

    await page.getByRole("button", { name: "Resign" }).click();
    await page.getByRole("button", { name: "Resign game" }).click();
    await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Your games" }).click();
    const rows = page.getByRole("grid", { name: "Finished games" }).getByRole("row");
    await rows.first().waitFor();
    // Newest first: the test game, tagged in words.
    if (!/Test game/.test((await rows.first().textContent()) ?? ""))
      throw new Error("the test game isn't tagged Test game in the list");
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await page
      .getByRole("radiogroup", { name: "Test games" })
      .getByRole("radio", { name: "Only" })
      .check({ force: true });
    await page.waitForURL(/[?&]mode=test/);
    await page.keyboard.press("Escape");
    // The list before the filter stays while the filtered one loads: wait for it to give way.
    await page
      .waitForFunction(
        () => {
          const rows = [...document.querySelectorAll('[role="grid"] [role="row"]')];
          return rows.length > 0 && rows.every((r) => r.textContent?.includes("Test game"));
        },
        null,
        { timeout: 10_000 },
      )
      .catch(() => {
        throw new Error("a game that isn't a test game is listed with test games only");
      });
    await shot("9c-test-games", true);

    // Deleting the test game, by keyboard: the row's actions are a right arrow from the row.
    const before = await rows.count();
    await rows.first().focus();
    await page.keyboard.press("ArrowRight");
    const trigger = rows.first().getByRole("button", { name: /^Actions for the game on / });
    const date = ((await trigger.getAttribute("aria-label")) ?? "").replace(/^Actions for the game on /, "");
    await page.keyboard.press("Enter");
    await page.getByRole("menu", { name: /^Actions for the game on / }).waitFor();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    // The question names the game by its row's date (UX-15).
    const confirm = page.getByRole("alertdialog", { name: `Delete the game on ${date}?` });
    await confirm.waitFor();
    await confirm.getByRole("button", { name: "Delete game" }).focus();
    await page.keyboard.press("Enter");
    await confirm.waitFor({ state: "hidden", timeout: 10_000 });
    // Strict: two toast regions would each say it.
    await page.getByText("Game deleted.").waitFor();
    // The key that confirmed doesn't reach the row behind the dialog and open the deleted game.
    if (await page.getByRole("heading", { name: "Game review" }).isVisible())
      throw new Error("confirming the delete opened the game's review");
    await page.getByRole("heading", { name: "Your games" }).waitFor();
    await page
      .waitForFunction(
        (n) => document.querySelectorAll('[role="grid"] [role="row"]').length === n,
        before - 1,
        {
          timeout: 10_000,
        },
      )
      .catch(() => {
        throw new Error(`expected ${before - 1} games after deleting one`);
      });
    // Focus goes to the next row, or the heading, never the page's body.
    if (await page.evaluate(() => document.activeElement === document.body))
      throw new Error("focus was lost to the page's body after deleting a game");
  });

  await step(
    "think time: the first move, a book move and an only legal move play at once, one out of the book waits with a count, is cancelled, then plays",
    async () => {
      await openNewGame(page);
      await openMoreOptions(page);
      const thinkTime = page.getByRole("radiogroup", { name: "Think time before a move plays" });
      if (!(await thinkTime.getByRole("radio", { name: "Off" }).isChecked()))
        throw new Error("think time doesn't start off");
      await page
        .getByText("Your first move, moves in the opening book and your only legal move play at once.")
        .waitFor();
      // Shown short, and named as shown (WCAG 2.5.3).
      await thinkTime.getByRole("radio", { name: "10s", exact: true }).check({ force: true });
      // As Black, whatever the opponent opens with, 1... Nf6 is legal.
      await page
        .getByRole("radiogroup", { name: "Play as" })
        .getByRole("radio", { name: "Black" })
        .check({ force: true });
      await page.getByRole("button", { name: "Start game" }).click();
      const yourMove = page.getByRole("status").filter({ hasText: YOUR_MOVE });
      const moves = page.locator(".moves").getByRole("button", { name: /\(\w+'s move \d+: / });
      const countdown = page.getByText(/^Move plays in \d+s$/);
      const cancel = page.getByRole("button", { name: "Cancel move", exact: true });
      const carryOn = page.getByRole("button", { name: "Carry on" });
      await yourMove.waitFor({ timeout: 60_000 });

      // The player's first move is never held.
      await page.locator("#main-square-g8").click();
      await page.locator("#main-square-f6").click();
      if (await cancel.isVisible()) throw new Error("the first move was held");
      await moves.nth(2).waitFor({ timeout: 60_000 });
      await yourMove.or(carryOn).first().waitFor({ timeout: 60_000 });
      if (await carryOn.isVisible()) {
        await carryOn.click();
        await yourMove.waitFor({ timeout: 30_000 });
      }

      // The opponent's moves decide whether a game is still in the book, so the games from here
      // are posted, as Black after 1. e4 and Black's first move, and loaded with this device's
      // think time, the 10 seconds chosen. Saved last, each is the game in progress, as Black's
      // first move shows (the game above played 1... Nf6).
      const playAsBlack = async (moves: string[], blackFirst: string) => {
        await page.waitForTimeout(500); // let the last game's save finish
        await postGame(page, gameBody({ ...newSession({ userColour: "b" }), moves }));
        const loading = Date.now();
        await page.goto(`${BASE}/app/play`);
        await page
          .locator(".moves")
          .getByRole("button", { name: new RegExp(`^${blackFirst} \\(Black's move 1: `) })
          .waitFor({ timeout: 30_000 });
        await yourMove.waitFor({ timeout: 60_000 });
        return loading;
      };

      // In the opening book, after 1. e4 e5 2. Nf3, a move plays at once though it isn't the first.
      const bookLoading = await playAsBlack(["e2e4", "e7e5", "g1f3"], "e5");
      await page.locator("#main-square-b8").click();
      await page.locator("#main-square-c6").click();
      // The turn started after the page began to load: within 10 seconds of that, a held move
      // would still be held.
      if (Date.now() - bookLoading >= 10_000)
        throw new Error(
          "getting ready for the book move took all 10 seconds: it can't show it plays at once",
        );
      await cancel.or(moves.nth(3)).first().waitFor({ timeout: 10_000 });
      if (await cancel.isVisible()) throw new Error("a move in the opening book was held");
      await yourMove.or(carryOn).first().waitFor({ timeout: 60_000 });

      // Out of the book, after 1. e4 b5 2. Qh5 b4 3. Qxf7+, Black's only legal move, 3... Kxf7,
      // plays at once too.
      const onlyLoading = await playAsBlack(["e2e4", "b7b5", "d1h5", "b5b4", "h5f7"], "b5");
      if (await page.getByRole("button", { name: "Stop waiting" }).isVisible())
        throw new Error("Stop waiting was offered with only one legal move");
      await page.locator("#main-square-e8").click();
      await page.locator("#main-square-f7").click();
      if (Date.now() - onlyLoading >= 10_000)
        throw new Error(
          "getting ready for the only legal move took all 10 seconds: it can't show it plays at once",
        );
      await cancel.or(moves.nth(5)).first().waitFor({ timeout: 10_000 });
      if (await cancel.isVisible()) throw new Error("the only legal move was held");
      await yourMove.or(carryOn).first().waitFor({ timeout: 60_000 });

      // Out of the book since 1... b5, which no line of the opening table plays after 1. e4, the
      // same move, made at once, waits on the board, not yet played. The turn's 10 seconds start
      // when the game is shown, before the engine is ready for the player's move, so a slow
      // machine eats into them: 10 leaves room for that and for the checks below.
      await playAsBlack(["e2e4", "b7b5", "g1f3"], "b5");
      const board = page.locator('[data-board-id="main"]');
      const boardBefore = await board.boundingBox();
      await page.locator("#main-square-b8").click();
      await page.locator("#main-square-c6").click();
      await cancel.or(moves.nth(3)).first().waitFor({ timeout: 10_000 });
      if (!(await cancel.isVisible()))
        throw new Error("the move played at once: getting ready for it may have taken all 10 seconds");
      await countdown.waitFor();
      // Beside the count, on its line, and the board stays where it was (UX-27).
      const [countBox, cancelBox, boardHeld] = await Promise.all([
        countdown.boundingBox(),
        cancel.boundingBox(),
        board.boundingBox(),
      ]);
      if (
        !countBox ||
        !cancelBox ||
        cancelBox.x < countBox.x + countBox.width ||
        Math.abs(cancelBox.y + cancelBox.height / 2 - (countBox.y + countBox.height / 2)) > 4
      )
        throw new Error("Cancel move isn't beside the count, on its line");
      if (boardBefore?.y !== boardHeld?.y || boardBefore?.height !== boardHeld?.height)
        throw new Error("the board moved when the move was held");
      await page
        .getByRole("status")
        .filter({
          hasText: /^Your move plays in \d+ seconds?\. To change it, play another move or cancel it\.$/,
        })
        // Screen-reader-only text has no box, so it is attached but never "visible".
        .waitFor({ state: "attached" });
      await page.getByRole("gridcell", { name: "c6, black knight, held move", exact: true }).waitFor();
      if ((await moves.count()) !== 3) throw new Error("the held move was played before its time");
      if (await page.getByRole("button", { name: "Undo", exact: true }).isEnabled())
        throw new Error("Undo is on while a move is held");
      await shot("9d-think-time-held");

      // The board still says the opponent's move was the last: the held one isn't played.
      const lastMoveSaid = page.locator('[data-board-id="main"] > p[aria-live]').first();
      if (!/^White's last move: /.test((await lastMoveSaid.textContent()) ?? ""))
        throw new Error("the board reads the held move as played");

      // Cancelled from the keyboard, the move is gone and focus is back on the board.
      await cancel.focus({ timeout: 2_000 }).catch(() => {
        throw new Error("the held move played before Cancel move was pressed: the checks took 10 seconds");
      });
      await page.keyboard.press("Enter");
      await cancel.waitFor({ state: "detached" });
      if ((await page.evaluate(() => document.activeElement?.getAttribute("role"))) !== "gridcell")
        throw new Error("focus didn't go back to the board after Cancel move");
      await page.getByRole("gridcell", { name: /^b8, black knight/ }).waitFor();

      // Made again it plays, at once or when the turn's time is up, and the opponent replies.
      await page.locator("#main-square-b8").click();
      await page.locator("#main-square-c6").click();
      await cancel.waitFor({ state: "detached", timeout: 15_000 });
      await page
        .locator(".moves")
        .getByRole("button", { name: /^Nc6 \(Black's move 2: knight to c6\)$/ })
        .waitFor({ timeout: 30_000 });
      await yourMove.or(carryOn).first().waitFor({ timeout: 60_000 });
      if (await carryOn.isVisible()) {
        await carryOn.click();
        await yourMove.waitFor({ timeout: 30_000 });
      }

      // On a phone, held on a new turn, the count and Cancel move show without scrolling, even
      // with the drawer open over the board: they are above it, where the drawer never reaches.
      const desktop = page.viewportSize();
      await page.setViewportSize({ width: 375, height: 812 });
      // The rook can go to b8, left by the knight, whatever White has played.
      await page.locator("#main-square-a8").click();
      await page.locator("#main-square-b8").click();
      await cancel.or(moves.nth(5)).first().waitFor({ timeout: 10_000 });
      if (!(await cancel.isVisible())) throw new Error("the move played at once on the phone");
      const handle = page.getByRole("button", { name: "Moves", exact: true });
      await handle.click();
      if ((await handle.getAttribute("aria-expanded")) !== "true")
        throw new Error("the moves drawer didn't open");
      await shot("9d-think-time-held-phone");
      for (const [name, el] of [
        ["the count", countdown],
        ["Cancel move", cancel],
      ] as const) {
        const box = await el.boundingBox();
        if (!box || box.x < 0 || box.y < 0 || box.x + box.width > 375 || box.y + box.height > 812)
          throw new Error(`${name} isn't in view on a phone while a move is held`);
        // Nothing, the drawer included, is drawn over it.
        const onTop = await el.evaluate((node) => {
          const r = node.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return !!top && (node === top || node.contains(top));
        });
        if (!onTop) throw new Error(`${name} is covered on a phone while a move is held`);
      }
      await cancel.click({ timeout: 2_000 }).catch(() => {
        throw new Error("the held move played before Cancel move was pressed on the phone");
      });
      await cancel.waitFor({ state: "detached" });
      await page.getByRole("gridcell", { name: /^a8, black rook/ }).waitFor();
      if ((await moves.count()) !== 5) throw new Error("Cancel move on the phone didn't take the move back");
      if (desktop) await page.setViewportSize(desktop);

      // Clearly winning, a queen and a rook up, the player may stop the wait for the rest of the
      // game. Posted with the engine's view of it, and loaded with this device's think time, here
      // the longest, so a slow machine can't run it out before the checks are done. Held on a
      // phone, with the drawer open, Stop waiting shows beside Cancel move, the count short so
      // the line fits; pressed, the held move plays at once, and so does the next.
      const winning = "7k/8/8/8/8/8/5PPP/R2Q2K1 w - - 0 1";
      const won = (played: string[]) => new Game(winning, played).fen;
      const lines: Record<string, Candidate[]> = {
        [winning]: [{ move: "h2h3", score: 1400, pv: ["h2h3"] }],
        [won(["h2h3"])]: [{ move: "h8g8", score: -1400, pv: ["h8g8"] }],
        [won(["h2h3", "h8g8"])]: [{ move: "d1d5", score: 1400, pv: ["d1d5"] }],
      };
      const engine = {
        analyse: (fen: string) => Promise.resolve(lines[fen] ?? []),
        play: () => Promise.resolve("h8g8"),
      };
      const engines: Engines = { analyst: engine, opponent: engine };
      let ahead = newSession({ userColour: "w", startFen: winning });
      ahead = (await userMove(ahead, "h2h3", engines)).state;
      ahead = (await opponentMove(ahead, engines)).state;
      ahead = (await startUserTurn(ahead, engines)).state;
      await postGame(page, gameBody(ahead));
      // THINK_TIMES' longest, and NEW_GAME_SETTINGS_KEY: the modules they are in pull in the
      // engines, which this script's TypeScript config can't type.
      const longest = 30;
      const NEW_GAME_SETTINGS_KEY = "chess-teacher.new-game-settings.v1";
      const remembered = await page.evaluate((k) => localStorage.getItem(k), NEW_GAME_SETTINGS_KEY);
      await page.evaluate(
        ([k, t]) =>
          localStorage.setItem(
            k,
            JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? "{}"), thinkTime: t }),
          ),
        [NEW_GAME_SETTINGS_KEY, longest] as const,
      );
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`${BASE}/app/play`);
      const stopWaiting = page.getByRole("button", { name: "Stop waiting", exact: true });
      const briefCount = page.getByText(/^\d+s$/);
      // Offered while the turn's time runs, before a move is made.
      await stopWaiting.waitFor({ timeout: 10_000 });
      const boardOffered = await board.boundingBox();
      await page.locator("#main-square-d1").click();
      await page.locator("#main-square-d5").click();
      await cancel.or(moves.nth(2)).first().waitFor({ timeout: 10_000 });
      if (!(await cancel.isVisible())) throw new Error("the move played at once while winning");
      // The status line kept room for all of it, so the board didn't move (UX-27).
      if (boardOffered?.y !== (await board.boundingBox())?.y)
        throw new Error("the board moved on a phone when the move was held with Stop waiting offered");
      if (await countdown.isVisible()) throw new Error("the count isn't short beside Stop waiting");
      await handle.click();
      if ((await handle.getAttribute("aria-expanded")) !== "true")
        throw new Error("the moves drawer didn't open");
      await shot("9d-think-time-stop-waiting-phone");
      // On the smallest phone too: all of the line on one line, in view and uncovered.
      for (const width of [375, 320]) {
        await page.setViewportSize({ width, height: 812 });
        for (const [name, el] of [
          ["the count", briefCount],
          ["Cancel move", cancel],
          ["Stop waiting", stopWaiting],
        ] as const) {
          const box = await el.boundingBox();
          if (!box || box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > 812)
            throw new Error(`${name} isn't in view on a ${width}px phone while a move is held`);
          const onTop = await el.evaluate((node) => {
            const r = node.getBoundingClientRect();
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return !!top && (node === top || node.contains(top));
          });
          if (!onTop) throw new Error(`${name} is covered on a ${width}px phone while a move is held`);
        }
        // On Cancel move's line, after it, 8px or more from it (UX-23), and the count on it too.
        const [heldCount, heldCancel, heldStop] = await Promise.all([
          briefCount.boundingBox(),
          cancel.boundingBox(),
          stopWaiting.boundingBox(),
        ]);
        const middle = (b: { y: number; height: number }) => b.y + b.height / 2;
        if (
          !heldCount ||
          !heldCancel ||
          !heldStop ||
          heldStop.x < heldCancel.x + heldCancel.width + 8 ||
          Math.abs(middle(heldStop) - middle(heldCancel)) > 4 ||
          Math.abs(middle(heldCount) - middle(heldCancel)) > 4
        )
          throw new Error(`Stop waiting isn't beside Cancel move, on one line with the count, at ${width}px`);
      }
      if (desktop) await page.setViewportSize(desktop);
      // Pressed from the keyboard, the held move plays at once, and focus goes back to the board.
      await stopWaiting.focus({ timeout: 2_000 }).catch(() => {
        throw new Error(
          `the held move played before Stop waiting was pressed: the checks took ${longest} seconds`,
        );
      });
      await page.keyboard.press("Enter");
      await stopWaiting.waitFor({ state: "detached" });
      await cancel.waitFor({ state: "detached", timeout: 1_000 });
      if ((await page.evaluate(() => document.activeElement?.getAttribute("role"))) !== "gridcell")
        throw new Error("focus didn't go back to the board after Stop waiting");
      await moves.nth(2).waitFor({ timeout: 5_000 });
      await yourMove.or(carryOn).first().waitFor({ timeout: 60_000 });
      if (await carryOn.isVisible()) {
        await carryOn.click();
        await yourMove.waitFor({ timeout: 30_000 });
      }
      // Still far ahead, the next move plays at once, and Stop waiting isn't offered again. The
      // rook can go to a2 whatever Black's king did.
      if (await stopWaiting.isVisible()) throw new Error("Stop waiting is offered again once pressed");
      await page.locator("#main-square-a1").click();
      await page.locator("#main-square-a2").click();
      await cancel.or(moves.nth(4)).first().waitFor({ timeout: 60_000 });
      if (await cancel.isVisible()) throw new Error("a move was held after Stop waiting");
      // Back to the think time chosen in the form, which the next game is checked to remember.
      await page.evaluate(
        ([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)),
        [NEW_GAME_SETTINGS_KEY, remembered] as const,
      );

      // Remembered for the next game; set back to off, so the steps after play as before.
      await page.getByRole("button", { name: "New game" }).first().click();
      await page
        .getByRole("alertdialog", { name: "Start a new game?" })
        .getByRole("button", { name: "Start a new game" })
        .click();
      await newGameForm(page).waitFor();
      // Closed again, and naming the think time that differs from its default.
      if ((await moreOptions(page).textContent()) !== "More options · 10s think time")
        throw new Error("More options doesn't name the think time remembered");
      await openMoreOptions(page);
      if (!(await thinkTime.getByRole("radio", { name: "10s", exact: true }).isChecked()))
        throw new Error("the think time chosen isn't remembered");
      await thinkTime.getByRole("radio", { name: "Off" }).check({ force: true });
      await page.getByRole("button", { name: "Start game" }).click();
      await page.getByRole("button", { name: "Resign" }).click();
      await page.getByRole("button", { name: "Resign game" }).click();
      await page.getByRole("heading", { name: "Game review" }).waitFor({ timeout: 30_000 });
    },
  );

  await step("the admin opens the instance settings and saves the allowance", async () => {
    // The smoke's account is the instance's first, so its admin.
    await page.goto(`${BASE}/app/games`);
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    // The settings open on their first area; the instance's is listed to the admin.
    await page.waitForURL(`${BASE}/app/settings/lessons`);
    const settingsNav = page.getByRole("navigation", { name: "Settings" });
    await settingsNav.getByRole("link", { name: "Instance" }).click();
    await page.waitForURL(`${BASE}/app/settings/instance`);
    await page.getByRole("heading", { name: "Instance settings", level: 1 }).waitFor();
    if ((await settingsNav.getByRole("link", { name: "Instance" }).getAttribute("aria-current")) !== "page")
      throw new Error("the settings' nav doesn't mark Instance as the area shown");
    const coach = page.getByRole("region", { name: "Coach" });
    await coach.getByText("Keys are encrypted with a public development secret.").waitFor();
    // Nothing saved yet: the page says how to turn the coach on (D23).
    await coach
      .getByText("The coach is off. Choose a provider and a model, then Save, to turn on AI explanations.")
      .waitFor();

    // A key typed is for the provider it was typed for. The arrow keys choose each provider they
    // pass: each empties the key's field, and the key is sent for none of them. Every request for
    // the list or a test carrying it is recorded here, and Anthropic's never reaches its real API.
    const keyField = coach.locator('input[name="api-key"]');
    const anthropicKey = "sk-ant-smoke-typed-for-anthropic";
    const sentWithKey: string[] = [];
    const llmRoutes = "**/api/admin/instance/llm/**";
    await page.route(llmRoutes, (route) => {
      const body = route.request().postData() ?? "";
      if (!body.includes(anthropicKey)) return route.continue();
      sentWithKey.push(body);
      return route.fulfill({ json: { ok: false, error: "unreachable" } });
    });
    const providerRadio = (name: string) => coach.getByRole("radio", { name, exact: true });
    await eventually(
      () => providerRadio("Anthropic").isChecked(),
      "a new coach doesn't start with Anthropic",
    );
    await keyField.fill(anthropicKey);
    // Leaving the key's field lists Anthropic's models with it: the one place it may go.
    await providerRadio("Anthropic").focus();
    await eventually(
      async () => sentWithKey.length === 1,
      "leaving the key's field didn't list Anthropic's models",
    );
    for (const provider of ["OpenAI", "OpenRouter", "Ollama"]) {
      await page.keyboard.press("ArrowRight");
      await eventually(() => providerRadio(provider).isChecked(), `the arrow key didn't choose ${provider}`);
      await eventually(
        async () => (await keyField.inputValue()) === "",
        `the key typed for Anthropic stayed in the field for ${provider}`,
      );
    }

    // Ollama: its local address filled in, and no key needed.
    await coach.getByLabel("API key (optional)").waitFor();
    await coach.getByText("Not needed for a local Ollama.").waitFor();
    if (await coach.getByText(/^Saved/).count()) throw new Error("a key shows as saved, with none saved");
    const baseUrl = coach.getByLabel("Base URL (optional)");
    await eventually(
      async () => (await baseUrl.getAttribute("placeholder")) === "http://localhost:11434/v1",
      "Ollama's address isn't the base URL's placeholder",
    );
    // Nothing answers at a closed port (Ollama's own may, on a developer's machine): its models
    // can't be listed, so the model is typed, and the page says why.
    const closedListed = page.waitForResponse(
      (r) => r.url().endsWith("/llm/models") && (r.request().postData() ?? "").includes(CLOSED_URL),
    );
    await baseUrl.fill(CLOSED_URL);
    await baseUrl.blur();
    await closedListed;
    await coach
      .getByRole("status")
      .filter({ hasText: "Couldn't reach the provider to list its models. Type a name instead." })
      .waitFor({ timeout: 30_000 });
    await coach.getByRole("button", { name: "Try again" }).waitFor();
    const typedModel = coach.getByRole("textbox", { name: "Model" });
    await typedModel.fill("a-model");

    // An address that isn't one is said so, at the field, and nothing is tried.
    await baseUrl.fill("localhost:11434");
    await coach.getByRole("button", { name: "Test connection" }).click();
    await coach
      .getByText("Enter a full address starting with http:// or https://, or leave it empty.")
      .waitFor();

    // The fake model's address, once its field is left: its own list, asked for once, as no key
    // is typed. It answers slowly; the model typed before and after it arrives stays in its text
    // field, focus and all (the list's field would only filter by it), the list offered beside it.
    const listedBefore = siteModelsAsked;
    siteModelsDelayMs = 2_000;
    await baseUrl.fill(`${SITE}/v1`);
    // Into the model's field, leaving the base URL's: the list is asked for.
    await typedModel.press("End");
    await page.keyboard.type("-of-my");
    await eventually(async () => siteModelsAsked === listedBefore + 1, "the models weren't asked for");
    const chooseFromList = coach.getByRole("button", { name: "Choose from the list" });
    await chooseFromList.waitFor({ timeout: 30_000 });
    siteModelsDelayMs = 0;
    // The keyboard's, not the field's: typing goes where focus is, as the admin's would.
    await page.keyboard.type("-own");
    await eventually(
      async () => (await typedModel.inputValue()) === "a-model-of-my-own",
      "the model typed as the list arrived lost what was typed",
    );
    await eventually(
      () => typedModel.evaluate((e) => e === document.activeElement).catch(() => false),
      "the list arriving took focus from the model being typed",
    );
    await page.waitForTimeout(300);
    if (siteModelsAsked !== listedBefore + 1)
      throw new Error(`the models were asked for ${siteModelsAsked - listedBefore} times, not once`);
    // The list, with the model typed kept, first, as the list doesn't have it; focus following.
    await chooseFromList.click();
    const model = coach.getByRole("combobox", { name: "Model" });
    await eventually(
      async () => (await model.inputValue().catch(() => "")) === "a-model-of-my-own",
      "the typed model left the list",
    );
    await eventually(
      () => model.evaluate((e) => e === document.activeElement).catch(() => false),
      "Choose from the list didn't move focus to the list",
    );
    // One border, the box's, as tall as a text field's: none on the input inside it.
    const modelBorders = await model.evaluate((input) => {
      const box = input.parentElement;
      return {
        input: getComputedStyle(input).borderTopWidth,
        box: box ? getComputedStyle(box).borderTopWidth : "",
        height: box?.getBoundingClientRect().height ?? 0,
      };
    });
    const textFieldHeight = await baseUrl.evaluate((e) => e.getBoundingClientRect().height);
    if (
      modelBorders.input !== "0px" ||
      modelBorders.box !== "1px" ||
      modelBorders.height !== 44 ||
      textFieldHeight !== 44
    )
      throw new Error(
        `the model's box: input border ${modelBorders.input}, box border ${modelBorders.box}, ` +
          `${modelBorders.height}px tall (a text field: ${textFieldHeight}px), not 0px, 1px and 44px`,
      );
    // The provider's list, sorted, after the model typed that it doesn't have.
    const listedSorted = [...SITE_MODELS].sort();
    await model.press("ArrowDown");
    let offered: string[] = [];
    await eventually(
      async () =>
        (offered = (await page.getByRole("option").allInnerTexts()).map((t) => t.trim())).join() ===
        ["a-model-of-my-own", ...listedSorted, "Other…"].join(),
      () => `the model's list offers ${offered.join()}`,
    );
    await page.getByRole("option", { name: "qwen3" }).click();
    await eventually(async () => (await model.inputValue()) === "qwen3", "picking a model didn't choose it");
    // Typing filters the list; "Other…" stays, the way out.
    await model.fill("mis");
    await eventually(
      async () =>
        (offered = (await page.getByRole("option").allInnerTexts()).map((t) => t.trim())).join() ===
        "mistral,Other…",
      () => `typing "mis" offers ${offered.join()}`,
    );
    await page.getByRole("option", { name: "Other…" }).click();
    // A model not in the list is typed, focus following, and kept, first, when the list is back.
    await eventually(
      () => typedModel.evaluate((e) => e === document.activeElement).catch(() => false),
      "Other… didn't move focus to the model's text field",
    );
    await typedModel.fill("another-model-of-my-own");
    await chooseFromList.click();
    await eventually(
      async () => (await model.inputValue().catch(() => "")) === "another-model-of-my-own",
      "a typed model was blanked by the list",
    );
    await model.press("ArrowDown");
    await eventually(
      async () =>
        (offered = (await page.getByRole("option").allInnerTexts()).map((t) => t.trim())).join() ===
        ["another-model-of-my-own", ...listedSorted, "Other…"].join(),
      () => `with a model typed that it doesn't have, the list offers ${offered.join()}`,
    );
    await page.keyboard.press("Escape");

    // A thousand models: only those in view are drawn, yet the arrow keys reach every one.
    const manyBefore = siteModelsAsked;
    await baseUrl.fill(`${SITE}/many/v1`);
    await baseUrl.blur();
    await eventually(async () => siteModelsAsked === manyBefore + 1, "the thousand models weren't asked for");
    await eventually(
      async () => (await model.inputValue().catch(() => "")) === "another-model-of-my-own",
      "the thousand models didn't list, or blanked the model",
    );
    // With no model chosen, the up arrow opens the list at its end: "Other…". (Typed to it, as
    // it is drawn only once in view.)
    await model.fill("no-such-model");
    await page.getByRole("option", { name: "Other…" }).click();
    await typedModel.fill("");
    await chooseFromList.click();
    await eventually(
      () => model.evaluate((e) => e === document.activeElement).catch(() => false),
      "Choose from the list didn't move focus to the list of a thousand",
    );
    await page.keyboard.press("ArrowUp");
    // The row the field points to, and whether it is in the list's view, not only drawn.
    let active = "";
    await eventually(
      async () => {
        const id = await model.getAttribute("aria-activedescendant");
        const row = id
          ? await page.evaluate((rowId) => {
              const el = document.getElementById(rowId);
              const list = el?.closest('[role="listbox"]');
              if (!el || !list) return null;
              const r = el.getBoundingClientRect();
              const l = list.getBoundingClientRect();
              return {
                text: (el.textContent ?? "").trim(),
                inView: r.top >= l.top - 1 && r.bottom <= l.bottom + 1,
              };
            }, id)
          : null;
        active = row ? `${row.text}${row.inView ? "" : " (out of view)"}` : "";
        return active === "Other…";
      },
      () => `the up arrow from the field reached "${active}", not "Other…" in view`,
    );
    await page.keyboard.press("Escape");
    // One far down the list, chosen, is in view as the list opens again.
    await model.fill("model-0950");
    await page.getByRole("option", { name: "model-0950", exact: true }).click();
    await eventually(
      async () => (await model.inputValue()) === "model-0950",
      "picking model-0950 didn't choose it",
    );
    await model.press("ArrowDown");
    const far = page.getByRole("option", { name: "model-0950", exact: true });
    await eventually(async () => {
      const [row, list] = await Promise.all([far.boundingBox(), page.getByRole("listbox").boundingBox()]);
      return !!row && !!list && row.y >= list.y - 1 && row.y + row.height <= list.y + list.height + 1;
    }, "the model chosen far down the list wasn't in view as it opened");
    if ((await page.getByRole("option").count()) > 100)
      throw new Error("all thousand models were drawn, not only those in view");
    await page.keyboard.press("Escape");

    // Back to the fake model's own list, and one picked from it.
    const backBefore = siteModelsAsked;
    await baseUrl.fill(`${SITE}/v1`);
    await baseUrl.blur();
    await eventually(async () => siteModelsAsked === backBefore + 1, "the models weren't asked for again");
    await eventually(
      async () => (await model.inputValue().catch(() => "")) === "model-0950",
      "the fake model's list didn't come back with the model chosen",
    );
    await model.press("ArrowDown");
    await eventually(
      async () =>
        (offered = (await page.getByRole("option").allInnerTexts()).map((t) => t.trim())).join() ===
        ["model-0950", ...listedSorted, "Other…"].join(),
      () => `back at the fake model's address, the list offers ${offered.join()}`,
    );
    await page.getByRole("option", { name: "llama3.1" }).click();
    await eventually(
      async () => (await model.inputValue()) === "llama3.1",
      "picking llama3.1 didn't choose it",
    );

    // A key, typed: hidden, listing nothing as it's typed; shown only while asked; listed with
    // once its field is left, at the address it was typed for.
    const key = coach.getByLabel("API key (optional)");
    const reveal = coach.getByRole("button", { name: "Show key" });
    const typedKey = "sk-smoke-typed-key";
    const sentTo = (path: string) => siteKeys.filter((s) => s.key === typedKey && s.path === path).length;
    const typedBefore = siteModelsAsked;
    await key.pressSequentially(typedKey);
    const looks = async () =>
      `${await key.getAttribute("type")} ${await reveal.getAttribute("aria-pressed")}`;
    if ((await looks()) !== "password false") throw new Error(`the key typed shows: ${await looks()}`);
    await reveal.click();
    await eventually(async () => (await looks()) === "text true", "Show key didn't show the key");
    if ((await key.inputValue()) !== typedKey) throw new Error("the key shown isn't the one typed");
    await reveal.click();
    await eventually(async () => (await looks()) === "password false", "Show key didn't hide the key again");
    if (siteModelsAsked !== typedBefore) throw new Error("typing a key, or showing it, listed the models");
    await key.blur();
    await eventually(
      async () => siteModelsAsked === typedBefore + 1,
      "leaving the key's field didn't list the models",
    );
    await page.waitForTimeout(300);
    if (siteModelsAsked !== typedBefore + 1)
      throw new Error(`leaving the key's field listed the models ${siteModelsAsked - typedBefore} times`);
    await eventually(
      async () => sentTo("/v1/models") === 1,
      "the fake site wasn't sent the key typed for it",
    );

    // The base URL changed with a key typed: the key is cleared at once, and the page says so,
    // so it never goes to the new address (it may be half typed), nor back to the old one.
    const altBefore = siteModelsAsked;
    await baseUrl.fill(`${SITE}/alt/v1`);
    await eventually(async () => (await key.inputValue()) === "", "the key stayed as the address changed");
    await coach
      .getByRole("status")
      .filter({ hasText: "The key was cleared because the address changed. Enter it again." })
      .waitFor();
    // Left, with no key typed: listed there at once.
    await baseUrl.blur();
    await eventually(
      async () => siteModelsAsked === altBefore + 1,
      "the new address's models weren't asked for",
    );
    await eventually(
      async () => (await model.inputValue().catch(() => "")) === "llama3.1",
      "the list loaded at the new address didn't keep the model",
    );
    // Typed again, for the new address, it goes there once its field is left.
    await key.fill(typedKey);
    await key.blur();
    await eventually(
      async () => sentTo("/alt/v1/models") === 1,
      "leaving the key's field didn't send the key typed for the new address",
    );
    await page.waitForTimeout(300);
    const strays = siteKeys.filter(
      (s) => s.key === typedKey && !["/v1/models", "/alt/v1/models"].includes(s.path),
    );
    if (strays.length || sentTo("/alt/v1/models") !== 1 || sentTo("/v1/models") !== 1)
      throw new Error(
        `the typed key went elsewhere, or more than once: ${siteKeys.map((s) => s.path).join()}`,
      );
    // Anthropic's key went nowhere but its own route: every request carrying it was answered by
    // the route above, so `sentWithKey` is the evidence, and only Anthropic's are there.
    const elsewhere = sentWithKey.filter((body) => !body.includes('"provider":"anthropic"'));
    if (elsewhere.length) throw new Error("the key typed for Anthropic was sent for another provider");
    await page.unroute(llmRoutes);

    // Tried, not saved: the smoke's coach stays the fake one. A check says it answered.
    await coach.getByRole("button", { name: "Test connection" }).click();
    const answered = coach.getByRole("status").filter({ hasText: "Connected: the model answered." });
    await answered.waitFor();
    if ((await answered.locator('svg.lucide-circle-check[aria-hidden="true"]').count()) !== 1)
      throw new Error("Test connection's success has no check beside it");
    await shot("8-instance-settings", true);

    const allowance = page.getByRole("region", { name: "Allowance" });
    const save = async (limit: string) => {
      await allowance.getByRole("radio", { name: "Limit each player" }).check({ force: true });
      await allowance.getByLabel("Coached games per player a month").fill(limit);
      await allowance.getByRole("button", { name: "Save" }).click();
    };
    await save("ten");
    await allowance.getByText("Enter a whole number from 0 to 100,000.").waitFor();
    await save("5");
    await page.getByText("Allowance saved").waitFor();
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByText(/ of 5 coached games left this month$/).waitFor();
    await page.keyboard.press("Escape");
    // 30 again, the default the steps after count on, now saved in the database.
    await save("30");
    await page.getByText("Allowance saved").first().waitFor();

    // Anyone else: no way there in the menu, and the page says why.
    const other = await browser.newContext({ locale: "en-GB" });
    try {
      const signUp = await other.request.post(`${BASE}/api/auth/sign-up/email`, {
        headers: { origin: BASE },
        data: { name: "Player", email: "player@example.com", password: PASSWORD },
      });
      if (!signUp.ok()) throw new Error(`a second account couldn't sign up: ${signUp.status()}`);
      const p = await other.newPage();
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(`${BASE}/app/settings/instance`);
      await p.getByText("Only the instance admin can change these settings.").waitFor({ timeout: 30_000 });
      const nav = p.getByRole("navigation", { name: "Settings" });
      await nav.getByRole("link", { name: "Lessons" }).waitFor();
      if (await nav.getByRole("link", { name: "Instance" }).count())
        throw new Error("the settings list the instance's to a player who isn't the admin");
      await p.getByRole("button", { name: "Account" }).click();
      await p.getByRole("menuitem", { name: "Settings" }).waitFor();
      if (await p.getByRole("menuitem", { name: "Instance settings" }).count())
        throw new Error("the account menu offers the instance settings to a player who isn't the admin");
    } finally {
      await other.close();
    }
  });

  await step("a player turns one lesson off in the settings, and it stays off", async () => {
    await page.goto(`${BASE}/app/games`);
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await page.getByRole("heading", { name: "Lessons", level: 1 }).waitFor();
    const castling = page.getByRole("switch", { name: "Castle early" });
    const others = ["Develop before you bring the queen out", "Keep your pieces defended"].map((name) =>
      page.getByRole("switch", { name }),
    );
    if (!(await castling.isChecked())) throw new Error("the castling lesson starts off");
    const saved = page.waitForResponse(
      (r) => r.url().endsWith("/api/me/settings") && r.request().method() === "PUT" && r.ok(),
    );
    // React Aria keeps the switch's input visually hidden under its label: click the label.
    await castling.click({ force: true });
    await saved;
    await page.reload();
    await page.getByRole("heading", { name: "Lessons", level: 1 }).waitFor({ timeout: 30_000 });
    await castling.waitFor();
    if (await castling.isChecked()) throw new Error("the castling lesson is on again after a reload");
    for (const other of others)
      if (!(await other.isChecked()))
        throw new Error("turning the castling lesson off turned another lesson off");

    // On again, as every step after this expects.
    const restored = page.waitForResponse(
      (r) => r.url().endsWith("/api/me/settings") && r.request().method() === "PUT" && r.ok(),
    );
    await castling.click({ force: true });
    await restored;
    await eventually(() => castling.isChecked(), "the castling lesson didn't turn back on");
  });

  await step("going between a short settings area and a long one moves nothing sideways", async () => {
    // Headless Chromium hides scrollbars, and a phone's float over the page: this browser has
    // one that takes room, as on Windows or Linux, so a page that scrolls would be narrower.
    const classic = await chromium.launch({
      ignoreDefaultArgs: ["--hide-scrollbars"],
      args: ["--disable-features=OverlayScrollbar"],
    });
    try {
      const desk = await classic.newContext({
        locale: "en-GB",
        // Short, to measure each area's height first: a page is never shorter than its viewport.
        viewport: { width: 1280, height: 400 },
        storageState: await context.storageState(),
      });
      const p = await desk.newPage();
      p.on("pageerror", (e) => errors.push(e.message));
      const nav = p.getByRole("navigation", { name: "Settings" });
      const areas = [
        {
          name: "Lessons",
          ready: async () => {
            await p.getByRole("heading", { name: "Lessons", level: 1 }).waitFor({ timeout: 30_000 });
            await p.getByRole("switch").first().waitFor();
          },
        },
        {
          name: "Instance",
          ready: async () => {
            await p
              .getByRole("heading", { name: "Instance settings", level: 1 })
              .waitFor({ timeout: 30_000 });
            await p.getByLabel("Coached games per player a month").waitFor();
          },
        },
      ];
      const open = async (area: (typeof areas)[number]) => {
        await nav.getByRole("link", { name: area.name }).click();
        await area.ready();
      };
      const at = () =>
        p.evaluate(() => ({
          x: document.querySelector('nav[aria-label="Settings"]')?.getBoundingClientRect().x ?? NaN,
          height: document.documentElement.scrollHeight,
          scrolls: document.documentElement.scrollHeight > document.documentElement.clientHeight,
          scrollbar: window.innerWidth - document.documentElement.clientWidth,
          // What the page's content is denied: Chromium leaves a kept but empty gutter out of
          // clientWidth, so only the content's width shows it.
          kept: window.innerWidth - document.body.getBoundingClientRect().width,
        }));

      // Whichever area is shorter: the check needs one that fits and one that scrolls, and the
      // lists in each change as the app does.
      await p.goto(`${BASE}/app/settings/lessons`);
      await nav.waitFor({ timeout: 30_000 });
      const measured: { area: (typeof areas)[number]; height: number }[] = [];
      for (const area of areas) {
        await open(area);
        measured.push({ area, height: (await at()).height });
      }
      const [low, high] = measured.sort((a, b) => a.height - b.height);
      if (!low || !high || high.height - low.height < 200)
        throw new Error(
          `the check needs one settings area well shorter than the other, but they are ${measured.map((m) => `${m.area.name} ${m.height}px`).join(" and ")}`,
        );
      const [shorter, longer] = [low.area, high.area];
      // The shorter fits with room to spare, the longer still scrolls.
      await p.setViewportSize({ width: 1280, height: low.height + 100 });

      await open(shorter);
      const short = await at();
      await open(longer);
      const long = await at();
      if (short.scrolls || !long.scrolls)
        throw new Error(
          `the check needs ${shorter.name} to fit and ${longer.name} to scroll (${shorter.name} scrolls: ${short.scrolls}, ${longer.name}: ${long.scrolls})`,
        );
      // A scrollbar drawn over the page takes no room, and nothing could move: no check at all.
      if (long.scrollbar <= 0)
        throw new Error(
          `the check needs a scrollbar that takes room, but ${longer.name}'s takes ${long.scrollbar}px`,
        );
      if (short.kept !== long.scrollbar)
        throw new Error(
          `${shorter.name} keeps ${short.kept}px for the scrollbar it doesn't have, and ${longer.name}'s takes ${long.scrollbar}px`,
        );
      if (short.x !== long.x)
        throw new Error(
          `the settings' nav moved ${short.x - long.x}px sideways when the page began to scroll`,
        );
      await open(shorter);
      const back = await at();
      if (back.x !== long.x)
        throw new Error(
          `the settings' nav moved ${back.x - long.x}px sideways when the page stopped scrolling`,
        );
    } finally {
      await classic.close();
    }
  });

  // A failed sign-in is expected to log a 401 in the console, the progress page's made-up
  // outage its 503s, as Home's and the game in progress's do, and the fetch by a name the fake Lichess doesn't know its 404; nothing else
  // should.
  const unexpected = errors.filter(
    (e) =>
      !/401/.test(e) &&
      !/status of 503 \(Service Unavailable\) http:\/\/localhost:\d+\/api\/(me\/progress|me\/practice\/summary|games\?status=active)$/.test(
        e,
      ) &&
      !/status of 404 \(Not Found\) http:\/\/localhost:\d+\/api\/import\/fetch$/.test(e),
  );

  const phone = await browser.newContext({
    ...devices["iPhone 13"],
    locale: "en-US",
    storageState: await context.storageState(),
  });
  const mobile = await phone.newPage();
  // The desktop session saved its detected locale (en-GB) with the sign-in; drop it so this
  // browser's own language decides.
  await mobile.addInitScript(() => localStorage.removeItem("PARAGLIDE_LOCALE"));
  mobile.on("pageerror", (e) => unexpected.push(e.message));
  await step("phone layout", async () => {
    await mobile.goto(`${BASE}/app/`);
    await postGame(mobile, gameBody(atTrigger.state, { lessonId: lesson.id }));
    await mobile.reload();
    const resume = mobile.getByRole("button", { name: "Resume game" });
    await resume.waitFor({ timeout: 30_000 });
    await mobile.getByRole("grid", { name: "Recent games" }).waitFor({ timeout: 30_000 });
    await mobile.screenshot({ path: join(outDir, "7-phone-home.png"), fullPage: true });
    if (await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth))
      throw new Error("Home scrolls sideways on a phone");
    await resume.tap();
    await mobile.getByText("The better move, then…").first().waitFor({ timeout: 30_000 });
    await mobile.getByText("Your coach", { exact: true }).waitFor({ timeout: 30_000 });
    // The browser asks for en-US, so the app speaks it (UX-39).
    await mobile.getByRole("button", { name: "Account" }).click();
    await mobile.getByRole("menuitem", { name: "Licenses" }).waitFor();
    await mobile.keyboard.press("Escape");
    if ((await mobile.evaluate(() => document.documentElement.lang)) !== "en-US") {
      throw new Error("<html lang> doesn't follow the locale");
    }
    await mobile.screenshot({ path: join(outDir, "7-phone-reveal.png"), fullPage: true });
    if (await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) {
      throw new Error("horizontal scroll on phone");
    }
  });

  await step("phone: the panel is a drawer the page never scrolls past", async () => {
    if (await mobile.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)) {
      throw new Error("the game page scrolls on a phone");
    }
    // A lesson opens the drawer; its handle puts it away to show the whole board.
    const handle = mobile.getByRole("button", { name: "Lesson" });
    if ((await handle.getAttribute("aria-expanded")) !== "true") throw new Error("lesson drawer not open");
    await handle.click();
    if ((await handle.getAttribute("aria-expanded")) !== "false") throw new Error("drawer didn't close");
    await mobile.screenshot({ path: join(outDir, "7b-phone-drawer-closed.png") });
  });

  await step("phone: resign with a lesson open: the review, with the lesson in it", async () => {
    // Open again, the drawer leaves the header in reach.
    await mobile.getByRole("button", { name: "Lesson" }).click();
    await mobile.getByRole("button", { name: /^Rewind to before/ }).waitFor();
    await mobile.getByRole("button", { name: "Resign", exact: true }).tap();
    await mobile
      .getByRole("alertdialog", { name: "Resign this game?" })
      .getByRole("button", { name: "Resign game" })
      .tap();
    await mobile.getByRole("heading", { name: "Game review" }).waitFor();
    await mobile.getByText("You resigned.").first().waitFor();
    await mobile
      .locator(LESSON_ROWS)
      .filter({ hasText: onPage(moveText(lessonMove(lesson), "en-US")) })
      .waitFor();
    if (await mobile.getByRole("button", { name: /^Rewind to before/ }).count())
      throw new Error("the lesson is still open after resigning");
  });

  await step("phone: a game's row shows its actions, at full size, with no hover", async () => {
    await mobile.goto(`${BASE}/app/games`);
    const trigger = mobile
      .getByRole("grid", { name: "Finished games" })
      .getByRole("row")
      .first()
      .getByRole("button", { name: /^Actions for the game on / });
    await trigger.waitFor();
    const opacity = await trigger.evaluate((b) => {
      let o = 1;
      for (let e: Element | null = b; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
      return o;
    });
    if (opacity !== 1) throw new Error(`a row's "…" has opacity ${opacity} on a phone, not 1`);
    const box = await trigger.boundingBox();
    if (!box || box.width < 44 || box.height < 44)
      throw new Error(`a row's "…" is ${box?.width}x${box?.height} on a phone, under 44px (UX-23)`);
    await mobile.screenshot({ path: join(outDir, "7c-phone-games.png") });
  });

  /** Wait for `target` to hold the keyboard's focus; `what` says what didn't, if it doesn't. */
  const focusOn = async (target: Locator, what: string) => {
    const handle = await target.elementHandle();
    await target
      .page()
      .waitForFunction((e) => e === document.activeElement, handle, { timeout: 5_000 })
      .catch(() => {
        throw new Error(what);
      });
  };

  await step(
    "the admin switches to invite-only, lists a domain, and the sign-up screen says so",
    async () => {
      const seen = errors.length;
      await page.goto(`${BASE}/app/settings/instance`);
      const allowance = page.getByRole("region", { name: "Allowance" });
      const signups = page.getByRole("region", { name: "Sign-ups" });
      // No limit while sign-ups are open: refused, with the reason and the fix.
      await allowance.getByRole("radio", { name: "Unlimited" }).check({ force: true });
      await allowance.getByRole("button", { name: "Save" }).click();
      await allowance
        .getByText("An unlimited allowance needs invite-only sign-ups. Switch to invite-only first.")
        .waitFor();
      await eventually(
        () => signups.getByRole("radio", { name: "Anyone" }).isChecked(),
        "sign-ups don't read as open",
      );
      await signups.getByText("Not used while sign-ups are open.").waitFor();
      await signups.getByRole("radio", { name: "Invite-only" }).check({ force: true });
      await signups.getByRole("button", { name: "Save" }).click();
      await page.getByText("Sign-ups saved").first().waitFor();
      await eventually(
        async () => (await signups.getByText("Not used while sign-ups are open.").count()) === 0,
        "the list still says it isn't used, with sign-ups invite-only",
      );

      // Two at once, written any case: both listed, as typed in lower case, focus back in the field.
      await signups
        .getByText(
          "Nobody is listed yet. While sign-ups are invite-only, no one else can create an account until you add them.",
        )
        .waitFor();
      const field = signups.getByLabel("Email addresses or domains");
      await field.fill("@Club.org, Friend@Example.com");
      await signups.getByRole("button", { name: "Add to list" }).click();
      await signups.getByRole("status").filter({ hasText: "Added 2 entries." }).waitFor();
      await signups.getByText("2 entries on the list").waitFor();
      await eventually(async () => (await field.inputValue()) === "", "the field still holds what was added");
      await focusOn(field, "Add didn't leave focus in the field");
      const removeFriend = signups.getByRole("button", { name: "Remove friend@example.com" });
      const removeClub = signups.getByRole("button", { name: "Remove @club.org" });
      await removeClub.waitFor();
      await removeFriend.click();
      await signups.getByRole("status").filter({ hasText: "Removed friend@example.com." }).waitFor();
      await eventually(async () => (await removeFriend.count()) === 0, "the removed entry is still listed");
      await focusOn(removeClub, "Remove didn't move focus to the entry left");
      await shot("8c-sign-ups", true);

      // Someone new: told before typing; a stranger refused, in words; the domain let in.
      const visitor = await browser.newContext({ locale: "en-GB" });
      try {
        const v = await visitor.newPage();
        v.on("pageerror", (e) => errors.push(e.message));
        // The stranger's refused sign-up is the one console error expected here.
        v.on("console", (c) => {
          const text = `${c.text()} ${c.location().url}`;
          if (c.type() === "error" && !/status of 403 .*\/api\/auth\/sign-up\/email$/.test(text))
            errors.push(text);
        });
        await v.goto(`${BASE}/app/`);
        await v.getByRole("button", { name: "Create an account" }).click();
        await v
          .getByText(
            "Sign-ups here are by invitation. If you are setting this instance up, the first account you create becomes its admin; otherwise ask the admin to add your email.",
          )
          .waitFor();
        await v.getByLabel("Email").fill("stranger@example.com");
        await v.getByLabel("Password", { exact: true }).fill(PASSWORD);
        await v.getByRole("button", { name: "Create account" }).click();
        await v
          .getByText("This instance is invite-only. Ask its admin to add your email, then try again.")
          .waitFor();
        await v.getByLabel("Email").fill("member@club.org");
        await v.getByRole("button", { name: "Create account" }).click();
        await v.getByRole("heading", { name: "Learn from your own mistakes" }).waitFor({ timeout: 30_000 });
      } finally {
        await visitor.close();
      }
      // The refused allowance's 409 is the one error expected of the admin's page.
      const own = errors
        .slice(seen)
        .filter((e) => !/status of 409 .*\/api\/admin\/instance\/coached-games$/.test(e));
      if (own.length) throw new Error(own.join(" | "));
    },
  );

  await step(
    "the admin saves the coach, then a key replaced and removed, focus kept on the way",
    async () => {
      // Last on the desktop: a coach saved here takes over from the fake one the steps before
      // explain with. Its console errors are checked here, the list below being taken already.
      const seen = errors.length;
      await page.goto(`${BASE}/app/settings/instance`);
      const coach = page.getByRole("region", { name: "Coach" });
      const save = coach.getByRole("button", { name: "Save" });
      const coachSaved = () =>
        page.waitForResponse(
          (r) => r.url().endsWith("/api/admin/instance/llm") && r.request().method() === "PUT" && r.ok(),
        );
      const baseUrl = coach.getByLabel("Base URL (optional)");
      const key = coach.getByLabel("API key (optional)");

      // A key saved for Ollama's own address; a key typed for another, which goes only there,
      // with Load models pressed. Back at Ollama's address, its field hidden, the key typed is
      // gone: Test connection and Save (by Enter) send it nowhere, and the saved key stays.
      // Listing and testing are answered here, so Ollama's address is never tried.
      const presetKey = "sk-saved-for-preset-wxyz";
      const otherKey = "sk-typed-for-other-9876";
      const sent: { method: string; path: string; body: string }[] = [];
      // Save's own address too, so what it sends is seen.
      const llmCalls = (url: URL) =>
        url.pathname === "/api/admin/instance/llm" || url.pathname.startsWith("/api/admin/instance/llm/");
      await page.route(llmCalls, (route) => {
        const path = new URL(route.request().url()).pathname;
        sent.push({ method: route.request().method(), path, body: route.request().postData() ?? "" });
        if (path.endsWith("/models")) return route.fulfill({ json: { ok: false, error: "unreachable" } });
        if (path.endsWith("/test")) return route.fulfill({ json: { ok: true, model: "m" } });
        return route.continue();
      });
      await coach.getByRole("radio", { name: "Ollama" }).check({ force: true });
      const typedModel = coach.getByRole("textbox", { name: "Model" });
      await typedModel.fill("a-model");
      await key.fill(presetKey);
      let saved = coachSaved();
      await save.click();
      await saved;
      await coach.getByText("Saved, ending …wxyz").waitFor();
      const other = `${SITE}/alt/v1`;
      await baseUrl.fill(other);
      await baseUrl.blur();
      await key.fill(otherKey);
      await coach.getByRole("button", { name: "Load models" }).click();
      await eventually(
        async () => sent.some((s) => s.path.endsWith("/models") && s.body.includes(otherKey)),
        "Load models didn't send the key typed for the other address",
      );
      await baseUrl.fill("");
      await coach
        .getByRole("status")
        .filter({
          hasText: "The key was cleared because the address changed. The saved key is used for this address.",
        })
        .waitFor();
      await eventually(
        async () => (await key.count()) === 0,
        "the key's field shows at the saved key's address",
      );
      const tested = page.waitForResponse((r) => r.url().endsWith("/llm/test"));
      await coach.getByRole("button", { name: "Test connection" }).click();
      await tested;
      saved = coachSaved();
      await typedModel.press("Enter");
      await saved;
      await coach.getByText("Saved, ending …wxyz").waitFor();
      const saves = sent.filter((s) => s.method === "PUT" && s.path === "/api/admin/instance/llm");
      if (saves.length !== 2) throw new Error(`Save was seen ${saves.length} times, not twice`);
      if (saves[1]?.body.includes("apiKey"))
        throw new Error("Save at the saved key's address sent a key typed, not the saved one");
      const leaks = sent.filter(
        (s) => s.body.includes(otherKey) && !s.body.includes(`"baseUrl":${JSON.stringify(other)}`),
      );
      if (leaks.length) throw new Error(`the key typed for another address was sent to ${leaks[0]?.path}`);
      if (sent.filter((s) => s.body.includes(otherKey)).length !== 1)
        throw new Error("the key typed for another address was sent more than once");
      if (siteKeys.some((s) => s.key === otherKey || s.key === presetKey))
        throw new Error("a key reached the fake site from this step");
      await page.unroute(llmCalls);
      // Removed, so what follows starts with no key.
      await coach.getByRole("button", { name: "Remove key", exact: true }).click();
      const removing = page.getByRole("alertdialog", { name: "Remove the saved API key?" });
      await removing.getByRole("button", { name: "Remove key" }).click();
      await removing.waitFor({ state: "hidden" });
      await eventually(
        async () => (await coach.getByText(/^Saved/).count()) === 0,
        "the key saved for Ollama's address wasn't removed",
      );

      // The fake model the Test connection step tried, chosen from its list.
      const asked = siteModelsAsked;
      await baseUrl.fill(`${SITE}/v1`);
      await baseUrl.blur();
      await eventually(async () => siteModelsAsked === asked + 1, "the fake model's list wasn't read");
      const listed = coach.getByRole("combobox", { name: "Model" });
      await listed.fill("llama");
      await page.getByRole("option", { name: "llama3.1" }).click();
      saved = coachSaved();
      await save.click();
      await saved;

      // Read again, it is what was saved, with no key.
      await page.reload();
      const model = coach.getByRole("combobox", { name: "Model" });
      await model.waitFor();
      await eventually(
        () => coach.getByRole("radio", { name: "Ollama" }).isChecked(),
        "the saved provider isn't Ollama after a reload",
      );
      await eventually(
        async () => (await model.inputValue()) === "llama3.1",
        "the saved model isn't llama3.1",
      );
      await eventually(
        async () => (await coach.getByLabel("Base URL (optional)").inputValue()) === `${SITE}/v1`,
        "the saved base URL isn't the one entered",
      );
      // Only once what was saved shows: before, no key would show either way.
      if (await coach.getByText(/^Saved/).count()) throw new Error("a key shows as saved, with none saved");

      // A key, optional for Ollama: saved, it shows by its last four characters only.
      await key.fill("sk-test-1234567890abcd");
      const reveal = coach.getByRole("button", { name: "Show key" });
      await reveal.click();
      await eventually(
        async () => (await key.getAttribute("type")) === "text",
        "Show key didn't show the key",
      );
      await save.click();
      await coach.getByText("Saved, ending …abcd").waitFor();
      await eventually(
        async () => (await key.count()) === 0,
        "the key's field still shows once the key is saved",
      );
      await coach.getByRole("button", { name: "Replace key" }).click();
      await eventually(
        async () => (await key.inputValue()) === "",
        "the saved key is back in the field to replace it",
      );
      await focusOn(key, "Replace key didn't move focus to the key's field");
      // Shown before the save, it starts hidden again.
      if (
        (await key.getAttribute("type")) !== "password" ||
        (await reveal.getAttribute("aria-pressed")) !== "false"
      )
        throw new Error("a key typed after a save starts shown");
      await coach.getByRole("button", { name: "Keep saved key" }).click();
      await focusOn(
        coach.getByRole("button", { name: "Replace key" }),
        "Keep saved key didn't move focus to Replace key",
      );

      // Removed, after a confirmation: the hint goes, and focus is on the field for a new key.
      await coach.getByRole("button", { name: "Remove key", exact: true }).click();
      const dialog = page.getByRole("alertdialog", { name: "Remove the saved API key?" });
      const removed = page.waitForResponse(
        (r) => r.url().endsWith("/api/admin/instance/llm/key") && r.request().method() === "DELETE" && r.ok(),
      );
      await dialog.getByRole("button", { name: "Remove key" }).click();
      await removed;
      await dialog.waitFor({ state: "hidden" });
      await page.getByText("API key removed").first().waitFor();
      await eventually(
        async () => (await coach.getByText(/^Saved/).count()) === 0,
        "the key still shows as saved once removed",
      );
      await focusOn(key, "focus didn't move to the key's field once the key was removed");
      if (errors.length > seen) throw new Error(errors.slice(seen).join(" | "));
    },
  );

  await step("phone: the settings' nav sits above the area, inside the screen", async () => {
    await mobile.goto(`${BASE}/app/settings`);
    await mobile.waitForURL(`${BASE}/app/settings/lessons`, { timeout: 30_000 });
    const nav = mobile.getByRole("navigation", { name: "Settings" });
    await nav.getByRole("link", { name: "Instance" }).waitFor({ timeout: 30_000 });
    const device = mobile.viewportSize();
    try {
      for (const width of [320, 390]) {
        await mobile.setViewportSize({ width, height: 844 });
        let wrong = "";
        await eventually(
          async () =>
            (wrong = await mobile.evaluate(() => {
              const nav = document.querySelector('nav[aria-label="Settings"]');
              const heading = document.querySelector("main h1");
              if (!nav || !heading) return "no nav or heading";
              const n = nav.getBoundingClientRect();
              if (document.documentElement.scrollWidth > window.innerWidth)
                return "the page scrolls sideways";
              if (n.right > document.documentElement.clientWidth + 0.5) return "the nav is past the edge";
              if ([...nav.querySelectorAll("a")].some((a) => a.getBoundingClientRect().height < 44))
                return "a link is under 44px tall";
              return n.bottom <= heading.getBoundingClientRect().top ? "" : "the nav isn't above the area";
            })) === "",
          () => `at ${width}px: ${wrong}`,
        );
      }
    } finally {
      if (device) await mobile.setViewportSize(device);
    }
  });

  await step("phone: the instance settings fit, the provider a list, Save in reach", async () => {
    await mobile.goto(`${BASE}/app/settings/instance`);
    const coach = mobile.getByRole("region", { name: "Coach" });
    await coach.getByRole("combobox", { name: "Model" }).waitFor();
    const device = mobile.viewportSize();
    for (const width of [320, 390]) {
      await mobile.setViewportSize({ width, height: 844 });
      // The page is given a moment to lay out again at the new width.
      await mobile
        .waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth, null, {
          timeout: 5_000,
        })
        .catch(() => {
          throw new Error(`the instance settings scroll sideways at ${width}px`);
        });
      let outside: string[] = [];
      // No named helpers inside: tsx would wrap them in a __name() the page doesn't have.
      const pastTheEdge = () =>
        mobile.evaluate(() =>
          [...document.querySelectorAll("main *")]
            .filter((e) => {
              const r = e.getBoundingClientRect();
              if (r.width === 0 || (r.left >= -0.5 && r.right <= document.documentElement.clientWidth + 0.5))
                return false;
              // Not what's visually hidden, never seen: such as the native <select> React Aria keeps
              // behind a Select for autofill, clipped to 1px and fixed 1px off the viewport's corner.
              for (let at: Element | null = e; at; at = at.parentElement)
                if (getComputedStyle(at).clipPath === "inset(50%)") return false;
              return true;
            })
            .map((e) => `${e.tagName} "${(e.textContent ?? "").slice(0, 30)}"`),
        );
      await eventually(
        async () => (outside = await pastTheEdge()).length === 0,
        () => `past the edge at ${width}px: ${outside.join(", ")}`,
      );
      // Four segments don't fit: the provider is a list there, with all four in it.
      await eventually(
        async () => (await coach.getByRole("radio", { name: "Ollama" }).count()) === 0,
        `the provider shows as segments at ${width}px`,
      );
      const provider = coach.getByRole("button", { name: /Provider/ });
      const chosen = (await provider.innerText()).trim();
      await provider.click();
      let offered: string[] = [];
      await eventually(
        async () =>
          (offered = (await mobile.getByRole("option").allInnerTexts()).map((t) => t.trim())).join() ===
          "Anthropic,OpenAI,OpenRouter,Ollama",
        () => `the provider's list offers ${offered} at ${width}px`,
      );
      let ticked = "";
      await eventually(
        async () =>
          (ticked = (await mobile.getByRole("option", { selected: true }).innerText()).trim()) === chosen,
        () => `the provider reads "${chosen}", its list ticks "${ticked}"`,
      );
      await mobile.keyboard.press("Escape");
      await mobile.getByRole("listbox").waitFor({ state: "hidden" });
      for (const region of ["Coach", "Allowance", "Sign-ups"]) {
        const save = mobile.getByRole("region", { name: region }).getByRole("button", { name: "Save" });
        await save.scrollIntoViewIfNeeded();
        const box = await save.boundingBox();
        if (!box || box.x < 0 || box.x + box.width > width || box.height < 44)
          throw new Error(`the ${region} card's Save is out of reach at ${width}px`);
      }
    }
    if (device) await mobile.setViewportSize(device);
    await mobile.evaluate(() => window.scrollTo(0, 0));
    await mobile.screenshot({ path: join(outDir, "8b-instance-settings-phone.png"), fullPage: true });
  });

  await step("no unexpected console errors", async () => {
    if (unexpected.length) throw new Error(unexpected.join(" | "));
  });
} finally {
  await browser.close();
  server.kill();
  site.closeAllConnections();
  site.close();
}
console.log(`Screenshots: ${outDir}`);
process.exit(failed ? 1 : 0);
