# Chess Teacher — Architecture

Status: **agreed** (Milestones 1–4 complete). Records the decisions made so far, why they
were made, and what is still open. The product concept is in [`concept.md`](concept.md);
the measurements behind several decisions are in [`benchmarks.md`](benchmarks.md).

---

## 1. Goals and constraints

|              |                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scale        | Hobby project with room to grow                                                                                                                         |
| Model        | Open source (AGPL-3.0), free to self-host. Hosted version: free play, N free coached games a month, pay-as-you-go bundles of coached games (concept §9) |
| Platforms    | Web first; native mobile apps later, without a rewrite                                                                                                  |
| Offline      | Not needed now, but the design must not rule it out                                                                                                     |
| Accounts     | Sign-in from day one (LLM explanations cost money; no anonymous play)                                                                                   |
| Self-hosting | One server process plus Postgres (or the embedded database), no Vercel required                                                                         |
| Hosting      | Vercel (web + functions) and Neon (Postgres), already in use                                                                                            |
| Cost         | Server cost per game should be close to zero; LLM cost bounded per user                                                                                 |

## 2. Decisions

| #   | Decision                                                                                   | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **TypeScript everywhere**                                                                  | Shared types _and_ logic across server, web and mobile; keeps offline possible. The Python prototype is small enough to port cheaply now.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| D2  | **The engine and teaching logic run on the player's device**                               | Benchmarks: the 1.7 MB WebAssembly Stockfish build runs at ~native speed (≈140 ms per user move, ≈5 s CPU per game). Serverless functions can't keep engine processes warm, so running the engine on Vercel would be awkward and cost money per move; on the device it is free and is most of the way to offline.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D3  | **A pure, portable teaching core**                                                         | One package holds all chess teaching logic, with no DOM, Node or network dependencies. It is tested in Node, runs in the browser, and later in React Native, unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| D4  | **The server is the trust boundary**                                                       | It owns what must be trusted: identity, saved games and lessons, spending LLM tokens, quotas and (later) billing. It never runs Stockfish.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D5  | **Explanations are generated at the reveal, from what really happened**                    | Requested when a lesson is revealed, so the coach knows the moves really played since the mistake and what they led to. Writing it earlier (when the lesson was created) hid the delay but described predicted moves that often hadn't happened (Nov 2026). The delay is mostly hidden behind "find the cause"; a skeleton holds the coach's place until it's ready, and the measured facts wait with it so the coach is read first. A failed explanation is asked for twice more; then the player can ask again or read the facts without it. The server writes a failed one again, at most 6 times a lesson, so retries can't keep spending. The facts stand alone only as a last resort: no coach on the server, the allowance used up, or that limit reached (Nov 2026). Lessons that are never revealed cost nothing. |
| D6  | **Per-user metering of the AI coach**                                                      | The server can't verify the device's engine analysis, so LLM spend is bounded per user instead: by coached games (D13).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| D7  | **Neon Postgres + Drizzle ORM**                                                            | Already in use; serverless driver works from Vercel functions; Drizzle gives typed queries and migrations in TypeScript.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D8  | **A Vite + React single-page app, with a Hono API on Vercel Functions**                    | The game runs entirely on the device, so server rendering would add complexity without helping the core screen. A static SPA keeps offline (service worker) and React Native reuse simple. The API is written with Hono, which is independent of the web framework, so the API that mobile apps depend on isn't tied to it. Server-rendered public pages are handled separately (see §7.1).                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D9  | **API schemas defined once with Zod**                                                      | Types for every TypeScript client come from the schemas; OpenAPI is generated from them for any future Swift/Kotlin app.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D10 | **Game sessions are plain, serialisable state, saved after every move**                    | The engine is stateless (position in, analysis out), so everything needed to continue a game is the session state: moves, pending lessons with their trigger conditions, resolved lessons and settings. Saved to the server after each move, any game can be resumed later on any device by loading the state and starting a fresh engine (~0.15 s).                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| D11 | **AGPL-3.0, with a CLA**                                                                   | Free to use and self-host; anyone running a modified version as a service must publish it, so a competitor can't run a closed fork. Compatible with Stockfish's GPL, which also settles shipping Stockfish to browsers and app stores (Lichess's GPL app is on both stores). The CLA keeps other licensing options open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D12 | **One codebase, two modes: hosted and self-hosted**                                        | A setting, not a fork. Self-hosted: no billing, the operator's own API key, coached games unlimited or limited by config. Hosted: monthly free coached games and paid bundles. Self-hosting ships as a Docker image (one Node process serving the static app and the API) with Postgres or the embedded database.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D13 | **Coached games as the unit, with a server-side ledger**                                   | A user-facing unit that's easy to understand. A game becomes "coached" when its first AI explanation is generated, and that's when one is consumed (free monthly allowance first, then purchased). AI explanations per game are capped. Balances live in one ledger on the server so Stripe purchases (web) and in-app purchases (mobile) share it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D14 | **Strategic lessons need a second opinion** (superseded by diagnosis, Dec 2026)            | **Superseded.** Lessons in play come from diagnosis (`diagnose`, concept §5.1): a deeper search confirms each mistake, and the lesson says only what the engine and code verified. Play neither runs nor ships Stockfish 11. The check (`verifyLesson`, `classicalVerdict`) survives only in `tools/sim`, for feature lessons. It was: our features say _what_ differs between the two lines; Stockfish 11's classical evaluation says which of its terms account for the difference, and a strategic lesson was only taught when its feature's term was a main reason (§14).                                                                                                                                                                                                                                              |
| D15 | **Web controls come from React Aria Components, styled with Tailwind and semantic tokens** | Keyboard, focus, screen-reader, touch and right-to-left behaviour come from a maintained library instead of being rebuilt for each control, and its built-in strings are already translated. Each control is wrapped once in `apps/web/src/ui/` and used from there, so a control looks and behaves the same everywhere. Tailwind's theme holds only semantic tokens (`primary`, `critical`, `warning`...), so there is no raw colour to reach for and dark mode is a change of token values. Consistency matters more than using native elements: where React Aria renders its own dialog or popover, we use it. Covers the web app only; the native app's UI toolkit is open (§15).                                                                                                                                      |
| D16 | **Maia-3 plays the opponent's normal moves, in the browser**                               | It plays the move a person of the chosen rating would play, mistakes included, where weakened Stockfish plays near-perfect moves broken by random blunders. The 5M model, with 8-bit weights, is 6.8 MB and takes about 15 ms a move with ONNX Runtime's WebAssembly build in a Web Worker, so it stays on the device (D2). It isn't in git: it's published as a GitHub release, and the build downloads it and checks its SHA-256 (`apps/web/scripts/fetch-maia.mjs`), so changing or growing the model is a new release, not a change to the history. Stockfish still analyses every move, and plays the opponent's moves while it punishes a mistake.                                                                                                                                                                   |
| D17 | **The web app makes every API request through TanStack Query**                             | One cache, retry policy and loading state for every request, instead of hand-written effects that each handle them differently (or not at all). Queries and mutations are defined once in `apps/web/src/api/queries.ts`; components read them with `useQuery` and `useMutation`, the game loop through the same `queryClient`. A failed request is retried twice with exponential backoff, except a 4xx, which would fail the same way. Better Auth's client keeps its own session store.                                                                                                                                                                                                                                                                                                                                  |

## 3. Overview

```
 ┌──────────────────────── Player's device (browser now, app later) ───────────────────────┐
 │                                                                                         │
 │   UI (React)  ◄── events ──  Game session (core)  ── analyse ──►  Engine adapter        │
 │   board, reveal flow,        teaching opponent,                   Web Worker running    │
 │   side-by-side futures       lessons, triggers                    Stockfish WASM lite   │
 │                                     │                                                   │
 └─────────────────────────────────────┼───────────────────────────────────────────────────┘
                                       │ HTTPS (typed client, schemas from packages/api)
                                       ▼
 ┌──────────────────────────── Vercel ─────────────────────────────┐      ┌──────────────┐
 │  Hono API on Vercel Functions                                   │      │  Claude API  │
 │   auth · save moves & lessons · request explanation · quotas    │ ───► │              │
 │   validates games with the same core package (no engine)        │      └──────────────┘
 └────────────────────────────────┬────────────────────────────────┘
                                  ▼
                          Neon Postgres
             users · games · lessons · explanations · usage
```

## 4. Repository layout

A pnpm workspace monorepo.

```
packages/
  board/     The board primitives of docs/spec/primitives.md: FEN parsing, pieces, attacks.
             No dependencies. Shared by core and pack.
  core/      Pure TypeScript teaching logic. Depends only on board and chess.js.
             features, principles, lesson detection, triggers, opponent policy,
             session state machine (moves in → events out). Engine injected via interface.
  engine/    The Engine interface, a UCI protocol parser, and adapters:
             - node: spawns a native Stockfish or `node stockfish.js` (tests, simulations)
             - worker: Stockfish WASM in a Web Worker (browser)          [MS2]
             - native module for React Native                            [later]
  api/       Zod schemas for every request/response; generated OpenAPI.  [MS3]
  pack/      Loads and evaluates principle packs (docs/spec/README.md); the web app judges
             each move with the built-in packs' rules through it (core's RuleJudge).
tools/
  sim/       Simulation harness, recorded games and feature fixtures for tests.
apps/
  web/       Vite + React SPA: the game UI.                              [MS2]
  api/       (in apps/web or alongside) Hono API on Vercel Functions.    [MS3]
  site/      Marketing site (Astro), if and when marketing outgrows one page. [later]
  mobile/    Expo app.                                                   [later]
```

Rule enforced by lint: **`packages/core` (and `board` and `pack`, which it shares or will
load) may not import Node built-ins, DOM APIs or anything that does I/O.** That is what keeps offline and mobile possible.

## 5. The teaching core

The core is a state machine. Its inputs are the player's moves and engine analyses; its
outputs are events. It never calls the network.

```ts
interface Engine {
  analyse(fen: string, opts: { depth: number; multipv: number }): Promise<Candidate[]>;
  bestMove(fen: string, opts: { skill?: number; movetimeMs?: number }): Promise<string>;
}

type GameEvent =
  | { type: "opponentMoved"; move: string; mode: "normal" | "levelled" }
  | { type: "lessonCreated"; lessonId: string } // hidden from the player
  | { type: "warning"; lessonId: string } // easy mode only
  | { type: "lessonTriggered"; lessonId: string; text: string }
  | { type: "chanceGone"; lessonId: string }
  | { type: "fixed"; lessonId: string }
  | { type: "expired"; lessonId: string };
```

**Serialisable state (D10).** The session is a plain JSON-compatible object, never a live
board or engine handle:

```ts
interface SessionState {
  version: number; // schema version, for migrating saved games
  startFen: string;
  moves: string[]; // UCI, the source of truth for the position
  userColour: "w" | "b";
  config: TeachingConfig;
  lessons: Lesson[]; // pending ones included, with their trigger conditions
  line: number; // the id of the line being played; each lesson records its line
  scores: (number | null)[]; // the engine's evaluation after each move, from the player's side
  modes: ("normal" | "levelled" | null)[]; // how the opponent chose each move; null for the player's
  branches: {
    id: number;
    moves: string[];
    scores: (number | null)[];
    modes: ("normal" | "levelled" | null)[];
  }[]; // lines left behind by going back past a revealed lesson
  rewinds: number; // how many times the player rewound; undoing a move doesn't count
}

function step(
  state: SessionState,
  input: Input,
  engine: Engine,
): Promise<{ state: SessionState; events: GameEvent[] }>;
```

Every step returns a new state, which the client saves (locally first, then to the
server). Resuming is `load state → create engine → continue`. Rewind is a state
transition like any other, so it is saved and resumable too. Tests check that
save → load → continue gives exactly the same events as never stopping.

Thresholds (eval gap, line length, expiry, cause window) live in a `TeachingConfig` object
so they can be tuned, and later served from the server for experiments, without an app
release.

Porting notes from the Python prototype:

- chess.js covers move generation, SAN/FEN and attackers. Mobility for the side _not_ to
  move is computed by generating moves from a copy of the position with the turn flipped
  in the FEN.
- python-chess's UCI handling is replaced by a small parser in `packages/engine`
  (`info ... multipv N score cp|mate ... pv ...` lines, `bestmove`).

## 6. The engine on the device

- **Build:** Stockfish 19 WASM _lite, single-threaded_ (1.7 MB). Single-threaded avoids
  the COOP/COEP headers that multi-threaded WASM needs, and it was fast enough in the
  benchmarks. Revisit if phones prove too slow.
- **Where it runs:** a Web Worker, so analysis never blocks the UI.
- **Engines:** Stockfish at full strength for analysis, and for the opponent's moves while it
  punishes a mistake; Maia-3 (D16) for the opponent's normal moves, at the game's rating.
- **Depth:** 12 by default; drop to 10 on slow devices (measured at start-up with a short
  benchmark). To be validated on real phones in MS2. Diagnosis searches a suspected mistake
  again at depth 16 (`DIAGNOSE_CONFIG.confirmDepth`, concept §5.1), on every device.
- **Imported games:** a game pasted as PGN, or fetched as PGN from Lichess or Chess.com
  through the server (§7), is read by the core (`parsePgn`) and replayed
  through the live game's code (`analyseGame`, ADR 0003) on the device, one game at a time,
  at the device's depth (12, or 10), with a visible progress and a Stop. Each game is saved as
  soon as it's analysed, so stopping keeps the ones already done. The opponent's moves are the
  game's own, so Maia isn't needed. A replay isn't paced one lesson at a time as a live game
  is: a lesson still waiting when another is revealed stays waiting for the real opponent's
  later moves (`startUserTurn` and the reveal take a `paced` flag, which only `analyseGame`
  turns off).
- **Maia:** ONNX Runtime Web (WebAssembly, single-threaded) in its own Web Worker, behind the
  same `Engine` interface. The model and the runtime are hashed assets, cached for good: about
  9 MB to download the first time (5.3 MB model and 3.9 MB runtime, compressed), started as
  the app opens so it's usually ready by the time a game starts. Not yet measured on phones.

## 7. The server

A Hono API on Vercel Functions, Neon Postgres via Drizzle. Endpoint sketch (finalised in MS3):

```
GET  /api/config                                  is Google sign-in / are AI explanations available
GET|POST /api/auth/*                              Better Auth (sign up, sign in, Google, sign out)
GET  /api/me                                      user + allowance of coached games + whether
                                                  there is anything to practise
GET  /api/me/player-names                         the names the player played under on other
                                                  sites, { service, name }[], oldest first
POST /api/me/player-names                         remember one { service, name }: trimmed, 1 to 100
                                                  characters, not "?"; says whether it is new (a
                                                  name known regardless of case, or the account's
                                                  own, isn't stored again, nor any past a
                                                  player's first 100)
DELETE /api/me/player-names?service=&name=        forget one, regardless of case
GET  /api/me/practice/next                        a practice session: due positions, mixed
                                                  across principles (lesson-core-design §4.6)
POST /api/me/practice/:id/result                  how one went; says when it comes back
GET  /api/games?status=active                     recent unfinished games, newest first by game date
GET  /api/games?status=finished                   recent finished games by game date, with source, outcome, opponent rating, lesson count, rewind count and when played
POST /api/games                                   create a game (session state): played here, or
                                                  imported (`source`, finished, analysed whole by
                                                  the core's analyseGame); 409 already_imported
                                                  for a game the player imported before
POST /api/games/imported/check                    { externalIds } (1 to 50): which of them the
                                                  player imported before, from any source, each
                                                  with its game, so the import page shows them as
                                                  imported and doesn't analyse them again; the
                                                  409 stays the safety net
POST /api/import/fetch                            { service: lichess|chesscom, username, count:
                                                  10|25|50 }: the player's most recent rated
                                                  games on the site, { games: PGN[], more };
                                                  404 user_not_found, 429 upstream_rate_limited
                                                  (retryAfterSeconds when known), 502/504
                                                  upstream_unavailable
GET  /api/games/:id                               load a game (resume on any device)
PUT  /api/games/:id                               save { state, reveal, finished, expectedVersion };
                                                  409 if another device saved first. A played
                                                  game only: an imported one stays as played
GET  /api/games/:id/lessons/:lessonId/explanation the stored AI explanation, if any
POST /api/games/:id/lessons/:lessonId/explanation generate it (from the *saved* lesson), or
                                                  return the stored one; the game's first this month
                                                  counts against the allowance
```

A game's `source` says where it came from: `played` here against the app's opponent, or imported
(ADR 0003): `lichess` or `chesscom` for a game fetched from the site, or pasted with a `Site`
or `Link` naming it (the core's `serviceOf`, game by game, as a paste may hold games from
several sites); `pgn` for a pasted game from no site we know. Every imported source behaves
alike (the contract's `isImportedSource`): finished as played, never saved over, its rating and
`result` its source's, its review worded for a real opponent; only the lists tell them apart,
by naming the source ("Lichess", "Chess.com", "PGN") where a played game counts its rewinds,
which an imported game has none of. A played game's opponent rating
is the one Maia played it at, so the server takes only one the new-game slider offers
(`OPPONENT_RATING`: 600 to 1800, in steps of 100). An imported game keeps the rating its source
gives the opponent (0 to 4000), or none, and how it is known (`externalId`, unique per player
whatever the source: `games_user_external_idx`), so it is imported once. It is the first 128
bits of the SHA-256 of the start position and the moves, worked out on the device, so the same
game pasted twice, exported by two sites, or pasted and then fetched, is the same import.
Imported games count in progress and practice as played ones do. A pasted game says who won (its
`Result`), not how: when the board didn't decide it, the import records how it ended for the
player in the state's `result` (won, drawn or lost: on time, by either side resigning, by a draw
agreed), and the lists and the review say Won, Lost or Drawn as for a game played here, never
that the player resigned (`resigned` is a live game's). A `Result` of `*`, or none, reads as
Ended. The server refuses a `result` on a played game, or on one over on the board, whose result
is the board's.

An imported game also keeps when it was played (`played_at`), as its PGN says (the core's
`playedAtOf`): Lichess's `UTCDate` and `UTCTime`; otherwise its `Date` with Chess.com's
`StartTime` (or `EndTime`), taken as UTC, as the PGN doesn't say whose clock it is; otherwise
the day alone, held at midnight UTC with `played_time_known` false, so the app shows a day and
no time. A date not whole (`2024.??.??`) or before the year 1000 is none. The server
drops one more than a day ahead of its clock, as the player's clock may be ahead of it: the game
still imports, with no date. A request without `playedAt` or `playedTimeKnown` (a tab open since
before imports sent them) is taken as having none. A game's date is `played_at` when there is one, otherwise
`updated_at`: the lists of games show it and are ordered by it, and so are the 50 recent games
progress and practice count, so importing old games doesn't push out the games played lately.
The import's `externalId` doesn't include it.

An imported game also keeps its own PGN (`pgn`): the text of that one game as it was pasted or
fetched (the core's `parsePgn` gives each game its own), not the rest of the paste. It is
stored only, never sent back in a game or a list, so the lists stay small; at most
`IMPORTED_PGN_MAX` characters (100,000), and the app sends none for a longer game, which still
imports. A game played here, and a game imported before it was kept, has none.

The names a player played under on other sites (`player_names`) choose their side in the next
import: a side is chosen for them when exactly one side's name is the account's or one
remembered for the game's site (the core's `serviceOf`, from its `Site` or `Link`: Lichess,
Chess.com, or other; for other, a name remembered for any site counts). Once a game is saved,
or found imported before, the name of the side the player chose is remembered for its site, in
the background: failing to remember never fails an import. The results say which names are new,
each with Forget, which offers Undo.

**Fetching games from a site.** The import page can fetch a player's most recent games by their
name on Lichess or Chess.com (William's decisions, 2026-12-05: rated rapid and classical only,
fetched when the player asks, never synced). Every request to a site goes through our server
(`POST /api/import/fetch`, `apps/api/src/sites.ts`), never from the browser: one place talks to
the sites, and a site added later may need a key. The username is letters, digits, `_` and `-`,
1 to 40 characters (the contract's `isUsername`), so nothing else reaches the path of the site's
URL, which is also encoded. Only two hosts are asked, `https://lichess.org` and
`https://api.chess.com`, overridable only by the server's `LICHESS_API_URL` and
`CHESSCOM_API_URL` (optional; tests and the smoke point them at a fake on a local port); a
redirect is refused, not followed. Requests are made one at a time, with a `User-Agent` naming
the app, 15 s each and 45 s for the whole fetch (the function may run 60 s); an answer past 16
MB is refused. Lichess: one request to `/api/games/user/{name}` for `max` rated rapid and
classical games as PGN, split at each game's `Event` header; a 429 asks for a minute's wait.
Chess.com: the player's monthly archives (`/pub/player/{name}/games/archives`, the name in lower
case), then one month at a time from the newest, at most six, keeping games with `time_class`
rapid, `rated`, `rules` chess and a `pgn` (Chess.com has no classical), newest first, until
`count` are found. Only the month is read from an archive's address; the request goes to the
configured host. `more` says older games may exist (as many as asked for came, or months were
left unread). A site's failure is its own error code, never a 500 (a wait it asks for is passed
on, kept between a second and an hour), and nothing the site said reaches the client. The device
reads the games as a paste, chooses the player's side by the username (regardless of case), and
saves each game with the site as its `source`; the username is remembered for the site
(`player_names`) once a fetch found a game, to fill the field next time. Nothing more is stored
of a fetched game than of a pasted one.

There is no rate limit on fetching yet: the app has no per-user request limit to reuse (only
the monthly allowance of coached games and body limits). All players share the server's
outgoing addresses, and Lichess limits by IP, so one player fetching repeatedly can get
everyone a 429 for a minute. A per-user limit (for example a few fetches a minute, counted in
Postgres) should come before the feature is promoted widely.

The client saves the whole session state after every step (one queued, coalesced save at
a time) rather than posting individual moves: simpler, and the state is small.

**Validation.** The server reconstructs each game from its move list with the same core
package (no engine) to check legality, and checks that each lesson's facts are consistent
with the game: the move was played at that position, the two lines are legal from it, and
the fields are within size limits. It cannot check the engine's evaluations; quotas bound
the cost of anyone faking them.

**Data model (first cut):**

| Table            | Key columns                                                                                                                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`          | id, email, plan, created_at                                                                                                                                                                                                   |
| `games`          | id, user_id, source, external_id, colour, settings (json), moves (UCI[]), state (json, the latest `SessionState`), state_version, status (active/finished), result, created_at, updated_at, played_at, played_time_known, pgn |
| `player_names`   | id, user_id, service (lichess/chesscom/other), name (unique per user and service, regardless of case), created_at                                                                                                             |
| `lessons`        | id, game_id, ply, principle, feature, kind, facts (json), status, found_cause, hints_used, rewound                                                                                                                            |
| `explanations`   | lesson_id, model, prompt_version, text, input_tokens, output_tokens, cost_usd, guardrail_ok                                                                                                                                   |
| `coached_games`  | user_id, period, game_id                                                                                                                                                                                                      |
| `practice_items` | user_id, game_id, lesson_id, interval_days, due_at, attempts, first_try, last_result                                                                                                                                          |

Practice items hold only scheduling: the position and its answer stay in the lesson, in its
game's state, so an item exists only while its game does (deleting the game deletes it). An
item is made the first time its lesson is offered, so there is nothing to backfill. The
client grades the answer with its own engine and reports the result; the server can't check
it, but it only moves that user's own schedule. Because grading happens on the device, each
practice item carries its whole lesson, better move included; the web app doesn't render
anything from it that names the principle or the moves until the answer is shown.

Lessons are stored as data from day one: they drive progress tracking and are how the
teaching gets improved (which principles players rarely find, which explanation versions
work better, which thresholds feel nitpicky).

**Auth:** decided in MS3. Candidates: Better Auth or Auth.js (self-hosted on Neon), or
Clerk (hosted). Email magic link plus Google sign-in to start.

### 7.1 Hosting layout

One Vercel project, one domain, so sign-in uses a first-party session cookie with no
cross-origin setup:

```
example.com/          static landing / pricing pages (prerendered HTML, search-friendly)  [MS3+]
example.com/app/...   the SPA: sign-in screen, games, progress
example.com/api/...   the Hono API
```

Each page of the app has its own URL (`/app/`, `/app/games`, `/app/games/:id`,
`/app/progress`, `/app/practice`, `/app/import`, `/app/licences`; `apps/web/src/lib/router.ts`), so a refresh stays put and
the browser's back and forward work; the build rewrites every `/app/*` path to the SPA.
Visiting `/app` signed out redirects to `/app/sign-in`; the marketing pages' "Sign in" and
"Start learning" buttons link there. Mobile apps call the same API with token-based
sessions. If marketing grows (blog, SEO content), an Astro site can take over `/` through
Vercel rewrites, or move the app to `app.example.com`; neither changes the app or the API.

## 8. LLM explanations

- Generated server-side only; the API key never reaches a client.
- Triggered when a lesson is recorded, run in the background (Vercel `waitUntil`), stored
  in `explanations`, and cached by a hash of the facts plus prompt version.
- Only the structured facts are sent, and for a diagnosed lesson the position before the
  move (concept §5.5). The guardrail rejects any output that mentions a square not in the
  facts (for a diagnosed lesson, or one with a piece on it in that position); it is written
  again, up to a limit (D5). A pack rule's lesson is never sent.
- Model choice and pricing come from an LLM benchmark, which still needs writing against
  `apps/api/src/explain.ts` and running with an API key (see `benchmarks.md`).

## 9. Doors left open

**Offline.** Already true for playing and lessons (D2, D3). Still needed: a local store
for unsynced games (IndexedDB), batched sync to `POST /moves`, and template explanations
while offline.

**Native mobile.** An Expo app reuses `packages/core`, the typed API client and most
state logic. It needs a Stockfish native module (or WASM in a WebView) behind the same
`Engine` interface.

## 10. Licensing

The app is **AGPL-3.0** (D11), with a CLA for contributors. Stockfish is **GPL-3.0** and
is distributed to browsers (and later bundled in the mobile app); its licence ships next to
the engine and the Licences screen links to its source. GPL-3.0 and AGPL-3.0 are
compatible. chess.js is BSD-2-Clause; react-chessboard and React are MIT. Worth a proper
legal check before charging money, particularly for the app stores.

## 11. Milestone 1 (done)

1. This document.
2. Monorepo scaffold: pnpm workspaces, TypeScript 6 (strict), Vitest, ESLint (with the
   `core` platform-independence rule), Prettier.
3. `packages/engine`: UCI parser, replay engine for tests, Node process adapter.
4. `packages/core`: features, principles, lesson detection, triggers, teaching opponent,
   explanations and the session state machine, ported from the Python prototype.
5. **Parity tests** on recorded engine output: 268 positions × 11 features, and 8 whole
   games (moves, events at every step, lessons, facts and explanation text) match the
   Python prototype exactly, both straight through and with the state saved and reloaded
   as JSON after every step. A deliberate one-constant change makes all of them fail.
6. `tools/sim`: the simulation harness in TypeScript against real Stockfish. First run
   (6 games per configuration): 90% of predicted consequences landed with the teaching
   opponent vs 61% without, consistent with the Python results; ~64 ms per user move
   including the engine at depth 10 (native Stockfish).
7. The Python prototype moved to `prototype/` (removed once the TypeScript core had
   moved on from it).

Performance note: the teaching code itself costs a few milliseconds per move. The one hot
spot (resolving exchanges for the material count) was rewritten from chess.js move
generation to a dedicated capture generator: 20.7 → 0.3 ms per position.

Known gaps carried forward: no checkmate or endgame king-activity _lessons_ occur in the
recorded games (those features are still covered by the per-position parity test).

## 12. Milestone 2 (done)

A playable web app (`apps/web`), deployable to Vercel from `vercel.json`:

- Vite + React SPA under `/app/`; Stockfish 19 WASM lite (single-threaded, 1.8 MB) in two
  Web Workers: full strength for analysis, weakened for the opponent's normal moves.
  Analysis depth 12, dropping to 10 if a start-up benchmark is slow.
- The engine adapter is now transport-agnostic (`UciEngine` over a `UciTransport`): the
  Node child process and the browser Web Worker share all UCI logic.
- Game screen: click or drag to move (promotions are always to a queen for now), move
  list, status, easy-mode warnings and "you fixed it" toasts.
- The reveal: find the cause (wrong guesses give hints), the explanation built from the
  lesson's facts, the two futures side by side with a shared stepper, rewind or carry on.
- Post-game review of every lesson with its outcome.
- Games are saved to `localStorage` after every step and resume on reload (D10 in
  practice); this moves to the server in MS3.
- Licences page with the Stockfish GPL text and source links; the licence file ships
  next to the engine.
- Browser smoke test in headless Chromium covering all of the above, including the phone
  layout and a zero-console-errors check.

Not yet verified: the actual Vercel deployment (needs the repository connected to your
Vercel account), and speed on real phones.

## 13. Milestone 3 (done)

- `apps/api`: Hono API; Better Auth (email + password, Google when configured); Drizzle on
  Neon's HTTP driver in production and PGlite (Postgres in WebAssembly) locally and in
  tests, so no database setup is needed to develop.
- Games saved to the server after every step with optimistic version checks; resume on
  any device; abandoning a game finishes it.
- AI explanations: requested when the lesson is revealed (originally when it was
  _created_; see D5), generated from the saved lesson's facts only, guardrail-checked, stored once per
  lesson. A game is coached once one succeeds, and coached games count against a monthly
  allowance (default 30, D13); further explanations in a coached game are free. Shown
  above the measured facts; the facts stand alone when there's no AI explanation.
- `packages/contract`: API schemas in Zod, used for validation and client types.
- Static landing page at `/`; the app at `/app/`; sign-in screens in the app.
- `scripts/build-vercel.mjs` writes Vercel's Build Output API format directly;
  `scripts/serve-vercel-output.mjs` serves that output locally for end-to-end testing.
- Tests: 12 API integration tests; the end-to-end browser test now runs against the
  production build.

Not yet verified against the real services: Vercel itself, Neon's HTTP driver (tests use
PGlite, the same SQL), Google sign-in, and the real Anthropic API (the request shape
follows the SDK documentation; tests use a fake client).

Deferred: per-principle progress page, password reset (needs an email service), payments.

## 14. Milestone 4 (done): lesson quality

**The classical-evaluation check (D14, since superseded by diagnosis).** Play no longer runs
it: lessons come from diagnosis (concept §5.1), and the check survives only in `tools/sim`,
for feature lessons. What it did: for each strategic lesson, Stockfish 11's `eval`
breakdown is taken at the end of both lines (stepping back past positions in check),
blended between middlegame and endgame by material as Stockfish does, and compared term by
term from the user's side. Features map to terms: pawn structure → Pawns, passed pawns →
Passed, outposts → Knights/Bishops, open files → Rooks, activity and development →
Mobility (+ Knights/Bishops), king safety → King safety, centre → Space/Mobility. King
activity has no matching term and can't be verified. A lesson is kept only if its terms
gain ≥ 0.10 pawns, rank in the top two gains, and aren't dwarfed (> 3×) by another term.

**What it does** (judged by hand on 88 simulated strategic lessons, two samples; see
`reports/classical-check.md`):

- It removes most rationalisations: of the rejected lessons, roughly 4 in 5 were really
  about tactics or a king attack with a strategic story attached.
- It isn't a complete fix: about 1 in 5 kept lessons is still wrong (typically the better
  line simply wins a pawn a little later), and a few real lessons are lost (e.g. a
  development lesson alongside a larger king-safety swing).
- It's strict: in one 12-game simulation, strategic lessons fell from 19 to 5; material
  lessons were unaffected, and 75% of consequences still landed.

**Also in this milestone:**

- "Did this lesson make sense? 👍 👎" on every explanation (in the reveal and the review),
  with an optional comment on 👎, stored in `lesson_feedback` with the lesson's feature
  and principle for analysis (no principle, NULL, for a diagnosed lesson with no concept).
- A per-principle progress page (`GET /api/me/progress`): lessons by principle across the
  last 50 games, how often the user found the cause themselves, fixed a weakness in time,
  and how many of their last five games it came up in. Reachable from the account menu
  and the game review.
- Simulations could run with the check (`--verify`, since removed);
  `tools/sim/src/validate-lessons.ts` produces the kept/rejected report for grading, empty on
  games played now, which make no feature lessons.

**Next for lesson quality** (data-driven, from the ratings; written for feature lessons,
which diagnosis has replaced: see `lesson-core-design.md`):

- Relabel instead of drop: many rejected lessons were really about king safety; teaching
  the dominant term's principle could turn them into correct lessons.
- Treat "the better line wins material a few moves later" as a material lesson.
- Tune the thresholds against 👍/👎 data and a strong player's grading of the report.

## 15. Open questions

1. ~~Engine on the device (D2)~~: confirmed.
2. ~~Next.js vs Vite SPA + Vercel functions (D8)~~: SPA + Hono.
3. ~~Auth provider~~: Better Auth (email + password, Google).
4. LLM model, N (free coached games a month), bundle sizes and prices: after the LLM
   benchmark runs.
5. Legal check before any paid launch (AGPL + app stores, CLA wording).
6. UI toolkit for the native app. D15 covers the web only; decide when the Expo app starts.

## 16. Next milestones

5. **Open-source ready.** Licence and CLA, contributor guide, Docker image and
   self-hosting docs, hosted/self-hosted mode (D12), bring-your-own API key.
6. **Coached games and payments.** Ledger (D13), monthly free coached games, Stripe
   Checkout for bundles, per-game cap on AI explanations, "ask the coach".
7. **Mobile app.** Expo, sharing the core and API client; native Stockfish; in-app
   purchases feeding the same ledger.
