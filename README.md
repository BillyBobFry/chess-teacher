# Chess Teacher

An app that teaches chess strategy by letting your mistakes come back to bite you, then
helping you work out which move caused it.

- Product concept: [`docs/concept.md`](docs/concept.md)
- Architecture and decisions: [`docs/architecture.md`](docs/architecture.md)

**Status:** Milestone 4 done, and lessons now come from diagnosis: a deeper search confirms
each mistake, and the lesson says only what the engine and code verified
(`docs/concept.md` §5.1). Every lesson can be rated 👍/👎, and there's a per-principle
progress page. Earlier: accounts, server-saved games, AI explanations, a
landing page, a production build for Vercel + Neon, and a self-hosted Node server and Docker
image on any Postgres. Next: open-source readiness, then
coached-game bundles (see `docs/concept.md` §9).

## Layout

| Path                | What                                                                                                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`          | The web app: Vite + React SPA served under `/app/`, Stockfish WASM in Web Workers; the static landing page in `apps/web/landing`.                                                                                     |
| `apps/api`          | The API: Hono, Better Auth, Drizzle (Neon or any Postgres in production, embedded PGlite locally), LLM explanations.                                                                                                  |
| `packages/contract` | API request/response schemas (Zod), shared by the API and its clients.                                                                                                                                                |
| `packages/core`     | The teaching logic, in pure TypeScript (runs in the browser, Node and React Native): strategic features, lesson detection, triggers, the teaching opponent, explanations, and the game session as serialisable state. |
| `packages/engine`   | Engine adapters: UCI protocol parser, a replay engine for tests, and a Node adapter for a Stockfish process (`@chess-teacher/engine/node`).                                                                           |
| `tools/sim`         | Simulation harness, recorded games and feature fixtures for tests, profiling.                                                                                                                                         |

## Running locally

Needs Node 22+ and pnpm (`corepack enable pnpm`). No database or API keys needed.

```bash
pnpm install
pnpm dev          # API + web; open the URL it prints, e.g. http://localhost:5173/app/
```

Both servers take the next free port if theirs is busy (the web dev server proxies `/api` to
wherever the API ended up), and sign-in accepts any `localhost` port locally. Locally the API
uses an embedded Postgres stored in `apps/api/.data` (delete the folder to
start fresh). Optional settings go in `apps/api/.env`; see `apps/api/.env.example`:

- `ANTHROPIC_API_KEY`: real AI explanations (costs money). Without it the app uses the
  template explanations. Or `LLM_PROVIDER=openai`, `openrouter` or `ollama` with `LLM_MODEL`
  (and `LLM_API_KEY`, which Ollama doesn't need) for OpenAI, OpenRouter or a local model in
  Ollama; `LLM_BASE_URL` points one at another address.
- `FAKE_LLM=1`: canned "explanations" with no key and no cost, to try the AI flow.
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`: Google sign-in.

Other commands:

```bash
pnpm check        # typecheck + lint + all unit, replay, feature and API tests
pnpm build        # production build in Vercel's format (.vercel/output)
pnpm serve        # serve that build locally on :3000, API included
pnpm build:node   # production build as one Node server (dist-node/), for self-hosting
pnpm smoke <dir>  # build, then the end-to-end browser test (needs Playwright + Chromium)
pnpm sim -- --games 12 --compare --out ../../reports   # simulations (needs native Stockfish)
pnpm --filter @chess-teacher/sim exec tsx src/validate-lessons.ts --games 24 --out ../../reports
                                                       # kept/rejected strategic feature lessons, for grading
                                                       # (empty on games played now: they diagnose)
```

## Deploying

The same build runs on two hosts: Vercel (with Neon or any Postgres), or your own server as
one Node process, in Docker or not, with any Postgres or an embedded one.

### Environment variables

Both hosts read the same variables:

| Variable                                   | Needed              | Value                                                                                                                                                                                                                                                               |
| ------------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                       | yes                 | a long random string: `openssl rand -base64 32`                                                                                                                                                                                                                     |
| `PUBLIC_URL`                               | production          | your public URL, e.g. `https://chess.example.com`. Setting it marks the site as hosted: `BETTER_AUTH_SECRET` is then required and `localhost` is not trusted                                                                                                        |
| `BETTER_AUTH_URL`                          | no                  | the public URL for sign-in, if it must differ from `PUBLIC_URL`                                                                                                                                                                                                     |
| `DATABASE_URL`                             | on Vercel           | any Postgres connection string; self-hosted, leave it unset for the embedded Postgres                                                                                                                                                                               |
| `DATABASE_DRIVER`                          | no                  | `neon` or `postgres`; by default a `*.neon.tech` host uses Neon's HTTP driver and any other host a standard connection pool                                                                                                                                         |
| `ANTHROPIC_API_KEY`                        | for AI explanations | from console.anthropic.com → API Keys                                                                                                                                                                                                                               |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | for Google sign-in  | see below                                                                                                                                                                                                                                                           |
| `LLM_PROVIDER`                             | no                  | `anthropic` (default), `openai`, `openrouter` or `ollama`; the last three, or `openai` with `LLM_BASE_URL`, for any server that speaks OpenAI's chat completions (LM Studio, vLLM...)                                                                               |
| `LLM_MODEL`                                | not for `anthropic` | default `claude-opus-5-5` for `anthropic`; the others have none, and the coach is off without it. E.g. `gpt-5`, `anthropic/claude-sonnet-5-5` (OpenRouter), `llama3.1` (Ollama)                                                                                     |
| `LLM_BASE_URL`                             | no                  | not for `anthropic`: the server's URL, default `https://api.openai.com/v1` (`openai`), `https://openrouter.ai/api/v1` (`openrouter`) or `http://localhost:11434/v1` (`ollama`)                                                                                      |
| `LLM_API_KEY`                              | not for `ollama`    | not for `anthropic`: the server's key, sent as a bearer token. `ollama` needs none, nor `openai` at an `LLM_BASE_URL` of its own                                                                                                                                    |
| `FREE_COACHED_GAMES_PER_MONTH`             | no                  | games a player can have AI explanations in each month; a whole number, else the build (or the self-hosted server) stops. Set, it wins over the admin's setting in the app; unset, the admin's setting, else `30` (no limit on a new instance, which is invite-only) |
| `LLM_SETTINGS_SECRET`                      | no                  | what the API key an admin saves in the app is encrypted with; default `BETTER_AUTH_SECRET`. Change it (or `BETTER_AUTH_SECRET` without it) and the saved key can't be read: enter it again                                                                          |

With any provider but `anthropic`, the server must support structured outputs (`response_format` with a JSON
schema). One that doesn't usually answers every request with an error (`API error 400`); some
ignore it and answer in free text, which shows as `malformed response`. Model ids and the token
limit sent (`max_completion_tokens` to `api.openai.com`, `max_tokens` to any other server) are
best effort for OpenAI-compatible servers, not checked against each one. How good the
explanations are, and how many of a game's coach's notes pass the checks, depends on the model.
The cost of each explanation is recorded only for the Claude models the API knows the prices of;
for any other it is recorded as 0.

**Google sign-in:** in Google Cloud Console → APIs & Services → Credentials, create an OAuth
client ID (Web application) with the authorised redirect URI
`<public URL>/api/auth/callback/google`. Vercel preview URLs change per deployment, so Google
sign-in is easiest to use on the production domain; email + password works everywhere.

### Vercel

1. Import the GitHub repository, root directory = repository root, framework preset "Other".
   `vercel.json` runs `scripts/build-vercel.mjs`, which writes Vercel's Build Output
   directly (static site + one API function + routing).
2. **Database:** add Neon from the Vercel Marketplace (it sets `DATABASE_URL`, and can give
   each preview deployment its own database branch), or set `DATABASE_URL` yourself to any
   Postgres; on serverless, use the provider's pooler URL, since every warm instance holds its
   own small pool. Migrations run automatically during the build whenever `DATABASE_URL` is
   set.
3. **Environment variables:** in Project → Settings → Environment Variables, as above. Set
   `PUBLIC_URL` for Production only, so that previews use their own URL.

### Self-hosting

One Node process serves the landing page at `/`, the app under `/app/` and the API under
`/api`. It runs as production unless `NODE_ENV` says otherwise, and applies the database
migrations when it starts.

**With Docker:**

```bash
docker build -t chess-teacher .
docker run -p 8787:8787 -v chess-teacher-data:/data \
  -e BETTER_AUTH_SECRET=... -e PUBLIC_URL=https://chess.example.com chess-teacher
```

The build downloads the Maia model the opponent plays with from this repository's GitHub
releases, so it needs network access. With no `DATABASE_URL` the games are kept in an
embedded Postgres in the `/data` volume. A bind mount (`-v /host/path:/data`) must be
writable by uid 1000, the user the server runs as. The image checks `/api/health` every 30
seconds.

**Without Docker** (Node 22+): `pnpm build:node` writes `dist-node/`, which needs nothing
else, not pnpm nor the repository; run it with `node dist-node/server.mjs`.

The self-hosted server also reads:

| Variable     | Default                                  | Value                                                              |
| ------------ | ---------------------------------------- | ------------------------------------------------------------------ |
| `PORT`       | `8787`                                   | the port to listen on; `0` takes any free port                     |
| `PGLITE_DIR` | `/data/pglite` in Docker, else in memory | where the embedded Postgres keeps its data, without `DATABASE_URL` |
| `MIGRATE`    | on                                       | `0` skips the migrations on start; any other value migrates        |
| `STATIC_DIR` | `static/` beside `server.mjs`            | the built site to serve                                            |

Without Docker, set `PGLITE_DIR` or `DATABASE_URL`: otherwise the games are kept in memory
and lost when the server stops.

**The instance's admin:** the first account to sign up is the instance's admin (an instance
upgraded with accounts already makes its earliest one the admin). The admin can set the coach's
model, with one API key shared by every player, and the monthly coached games allowance, with
Instance settings, in the account menu (`/app/settings`). A variable the environment sets wins: the
app then shows that setting as managed by the host and can't change it. The key is encrypted in
the database with `LLM_SETTINGS_SECRET` and never sent back, only its last four characters.
Locally, with no `BETTER_AUTH_SECRET`, it is encrypted with the public development secret: don't
save a real key in a local database (the server warns, and the settings say so). The stored key
is sent only to the provider and address it was saved for: changing either means entering the
key again. An admin's base URL is trusted as the admin's choice, a server on the instance's own
network (Ollama on localhost) included.

**Who can sign up:** a new instance is invite-only: its first account, the admin's, always gets
in, and after it only an email on the instance's allowlist, or at a domain on it (`@club.org`,
that domain alone, not its subdomains), can create an account, by email or Google. The admin
lists them under Sign-ups in Instance settings, and can open sign-ups to anyone instead. Open
sign-ups need a monthly limit on coached games, so a stranger can't spend the instance's key
without end: a new instance starts with no limit, and the app refuses to open sign-ups until a
limit is set, or to set no limit while they are open. An instance that had accounts before this
setting stays open, its allowance as it was, unless its allowance was no limit: that one becomes
invite-only. The list only decides who can create an account: taking an email off it doesn't
stop that account signing in. Email addresses aren't verified, so the list is a gate, not proof
of who someone is.

If the admin's account is deleted, no one becomes the admin by signing up, or a stranger could
take the instance over (the server logs a warning when that happens). The same holds if making
the first account the admin fails (the server logs the error, with the account's id). Make an
account the admin in the database:

```sql
UPDATE instance_settings SET admin_user_id = '<user id>';
```

## Tests

- **Features:** all 11 strategic features measured on 268 positions (both colours) must
  match the recorded values exactly. They were recorded from the Python prototype the core
  was ported from, and are frozen: never edit them to make a test pass.
- **Recorded games:** 8 games played by a simulated student against the teaching opponent
  (a weakened Stockfish for its normal moves, not Maia), with every engine result recorded,
  replayed through the core with no engine. A recording holds the steps and the engine
  results only, not the lessons, so the replays don't pin what a lesson says or when it
  fires. They test takeback, rewind and the recorded scores in real positions, and that
  saving and reloading the session state as JSON after every step changes nothing.
- Unit tests for the UCI parser, the eval-breakdown parser, the Stockfish adapter, the Maia
  encoding and the classical-evaluation verdict rules (the check games no longer run; only
  `tools/sim` still calls `classicalVerdict`).
- **API tests:** the real Hono app with Better Auth on an in-memory Postgres: sign-up and
  sign-in, privacy between users, saving with version conflicts, illegal-move rejection,
  explanation caching, the guardrail, and the monthly allowance (with a fake LLM).
- **API spec:** `docs/spec/openapi.json` must be what the contract generates. Changing a
  contract schema or an API route means running `pnpm --filter @chess-teacher/contract openapi`
  and committing `docs/spec/openapi.json` (a test fails otherwise).
- **End-to-end browser test** (`pnpm smoke <dir>`): runs the _production build_ locally and
  drives it in headless Chromium: landing page, account creation, playing against
  Stockfish, resuming after a reload, a reveal with the AI explanation and rewind, the
  review, signing out and in, the phone layout, and no console errors.

To re-record the games, when a change to the core asks the engine about different
positions (the replay then fails with "no recorded analysis"):

```bash
pnpm --filter @chess-teacher/sim exec tsx src/record-games.ts --engine "node $PWD/node_modules/.pnpm/stockfish@19.0.1/node_modules/stockfish/bin/stockfish-19-single.js"
```

Leave out `--engine` if Stockfish is installed natively.
