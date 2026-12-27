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
| Hosting      | Vercel (web + functions) and Neon (Postgres), already in use; or self-hosted, as above (the Docker image, or `node dist-node/server.mjs`)               |
| Cost         | Server cost per game should be close to zero; LLM cost bounded per user                                                                                 |

## 2. Decisions

| #   | Decision                                                                                   | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **TypeScript everywhere**                                                                  | Shared types _and_ logic across server, web and mobile; keeps offline possible. The Python prototype is small enough to port cheaply now.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D2  | **The engine and teaching logic run on the player's device**                               | Benchmarks: the 1.7 MB WebAssembly Stockfish build runs at ~native speed (≈140 ms per user move, ≈5 s CPU per game). Serverless functions can't keep engine processes warm, so running the engine on Vercel would be awkward and cost money per move; on the device it is free and is most of the way to offline.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D3  | **A pure, portable teaching core**                                                         | One package holds all chess teaching logic, with no DOM, Node or network dependencies. It is tested in Node, runs in the browser, and later in React Native, unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| D4  | **The server is the trust boundary**                                                       | It owns what must be trusted: identity, saved games and lessons, spending LLM tokens, quotas and (later) billing. It never runs Stockfish.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| D5  | **Explanations are generated at the reveal, from what really happened**                    | Requested when a lesson is revealed, so the coach knows the moves really played since the mistake and what they led to. Writing it earlier (when the lesson was created) hid the delay but described predicted moves that often hadn't happened (Nov 2026). A skeleton holds the coach's place until it's ready, and the measured facts wait with it so the coach is read first. A failed explanation is asked for twice more; then the player can ask again or read the facts without it. The server writes a failed one again, at most 6 times a lesson, so retries can't keep spending. The facts stand alone only as a last resort: no coach on the server, the allowance used up, or that limit reached (Nov 2026). Lessons that are never revealed cost nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D6  | **Per-user metering of the AI coach**                                                      | The server can't verify the device's engine analysis, so LLM spend is bounded per user instead: by coached games (D13).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| D7  | **Neon Postgres + Drizzle ORM**                                                            | Already in use; serverless driver works from Vercel functions; Drizzle gives typed queries and migrations in TypeScript.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D8  | **A Vite + React single-page app, with a Hono API on Vercel Functions**                    | The game runs entirely on the device, so server rendering would add complexity without helping the core screen. A static SPA keeps offline (service worker) and React Native reuse simple. The API is written with Hono, which is independent of the web framework, so the API that mobile apps depend on isn't tied to it. Server-rendered public pages are handled separately (see §7.1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| D9  | **API schemas defined once with Zod**                                                      | Types for every TypeScript client come from the schemas. OpenAPI 3.1 is generated from them, and a table of routes in `packages/contract/src/openapi.ts`, into `docs/spec/openapi.json` (`pnpm --filter @chess-teacher/contract openapi`), for any future Swift/Kotlin app; CI fails when the committed file and the schemas differ (`packages/contract/test/openapi-file.test.ts`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| D10 | **Game sessions are plain, serialisable state, saved after every move**                    | The engine is stateless (position in, analysis out), so everything needed to continue a game is the session state: moves, pending lessons with their trigger conditions, resolved lessons and settings. Saved to the server after each move, any game can be resumed later on any device by loading the state and starting a fresh engine (~0.15 s).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| D11 | **AGPL-3.0, with a CLA**                                                                   | Free to use and self-host; anyone running a modified version as a service must publish it, so a competitor can't run a closed fork. Compatible with Stockfish's GPL, which also settles shipping Stockfish to browsers and app stores (Lichess's GPL app is on both stores). The CLA keeps other licensing options open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D12 | **One codebase, two modes: hosted and self-hosted**                                        | A setting, not a fork. Self-hosted: no billing, the operator's own API key, coached games unlimited or limited by the admin's setting. Hosted: monthly free coached games and paid bundles. Self-hosting ships as a Docker image (one Node process serving the static app and the API) with Postgres or the embedded database.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D13 | **Coached games as the unit, with a server-side ledger**                                   | A user-facing unit that's easy to understand. A game becomes "coached" when its first AI explanation is generated, and that's when one is consumed (free monthly allowance first, then purchased). AI explanations per game are capped. Balances live in one ledger on the server so Stripe purchases (web) and in-app purchases (mobile) share it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| D14 | **Strategic lessons need a second opinion** (superseded by diagnosis, Dec 2026)            | **Superseded.** Lessons in play come from diagnosis (`diagnose`, concept §5.1): a deeper search confirms each mistake, and the lesson says only what the engine and code verified. Play neither runs nor ships Stockfish 11. The check (`verifyLesson`, `classicalVerdict`) survives only in `tools/sim`, for feature lessons. It was: our features say _what_ differs between the two lines; Stockfish 11's classical evaluation says which of its terms account for the difference, and a strategic lesson was only taught when its feature's term was a main reason (§14).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D15 | **Web controls come from React Aria Components, styled with Tailwind and semantic tokens** | Keyboard, focus, screen-reader, touch and right-to-left behaviour come from a maintained library instead of being rebuilt for each control, and its built-in strings are already translated. Each control is wrapped once in `apps/web/src/ui/` and used from there, so a control looks and behaves the same everywhere. Tailwind's theme holds only semantic tokens (`primary`, `critical`, `warning`...), so there is no raw colour to reach for and dark mode is a change of token values. Consistency matters more than using native elements: where React Aria renders its own dialog or popover, we use it. Covers the web app only; the native app's UI toolkit is open (§15).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| D16 | **Maia-3 plays the opponent's normal moves, in the browser**                               | It plays the move a person of the chosen rating would play, mistakes included, where weakened Stockfish plays near-perfect moves broken by random blunders. The 5M model, with 8-bit weights, is 6.8 MB and takes about 15 ms a move with ONNX Runtime's WebAssembly build in a Web Worker, so it stays on the device (D2). It isn't in git: it's published as a GitHub release, and the build downloads it and checks its SHA-256 (`apps/web/scripts/fetch-maia.mjs`), so changing or growing the model is a new release, not a change to the history. Stockfish still analyses every move, and plays the opponent's moves while it punishes a mistake.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D17 | **The web app makes every API request through TanStack Query**                             | One cache, retry policy and loading state for every request, instead of hand-written effects that each handle them differently (or not at all). Queries and mutations are defined once in `apps/web/src/api/queries.ts`; components read them with `useQuery` and `useMutation`, the game loop through the same `queryClient`. A failed request is retried twice with exponential backoff, except a 4xx, which would fail the same way. Better Auth's client keeps its own session store.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D18 | **A game's explanation, on request, with coach's notes grounded in the saved evaluations** | One button in a finished game's review, "Explain this game", asks the server to explain the whole game once (William's decision, Dec 2026): the AI explanation of each lesson that has none (an imported game's lessons are never revealed, so never got one under D5), through the same prompts and guardrail as at the reveal, and coach's notes on the player's moves that lost the most where no lesson covers them. Stored in `game_explanations`, one per game, so reopening is free; regenerating is a separate, deliberate request, and a game is written at most 3 times. Bounded per request: at most 8 lessons and 5 notes, each one call. A note is the riskier half, so it is grounded and checked: the coach gets only what the device saved, which the server keeps as the client sent it (it has no engine, D4). Its moves are picked from `scores` (150 centipawns, a mate counted as 1000, and 10 points of winning chances), so a game saved before best lines gets notes too, except that a move the save's best line says was the engine's own choice never gets one (William's decision, Dec 2026): its verdict calls it best, and a note saying winning chances fell on it would contradict the list. A skipped move does not use up one of the 5. A note quotes the figures its move's verdict shows (§5.4, William's decision, Dec 2026): where the save has the engine's best line before the move, the winning chances the engine's best move would have given and those after the move, each a whole percentage, and the points between them (`shownLoss`), with the two evaluations in words and the best move not given; otherwise (a game saved before best lines, a null best line, or a best line giving fewer winning chances than the move played) the saved evaluations either side of the move and their winning chances, as before, a number the move's row does not show (§5.4 lists the three cases). Selection reads `scores`, so a note on the first basis can quote under 10 points for a move whose verdict is silent; its prompt says a small loss is not a blunder and no reason may be invented. Both get the moves really played and a saved mating line when there is one (on the first basis only the one after the move, as the one before is another search's and starts with the best move); a note naming a square, or a move in SAN, that isn't in its facts, on the board or legal there is dropped. A note is labelled a coach's note, never a principle: it makes no lesson, levels no opponent, and counts in neither practice nor progress. Quota: one coached game (D13), charged only when something in it was written, and not again for a game already coached this month (a lesson's explanation at its reveal counts). Clarified by William (17 Dec 2026): the server still runs no engine, and only the rule that kept the better move out of the coach's prompt changes, for a move's Explain why (§5.4), where the engine's choice it names is the saved `bestLines` move, the client's, which the server cannot check (D4); a note's prompt is unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D19 | **One resolver decides the coach's model and client**                                      | Routes never read the model or the API key themselves: they ask `resolveLlm` (`apps/api/src/llm-config.ts`) once per request and use its answer throughout, so a route's checks (is the coach on, can it retry) and its calls to the model agree. It answers, first match wins: a client a test injects (null for off), then the instance's settings an admin saves in the app (D21; no environment variable sets the coach, D23), then the fake client (`FAKE_LLM=1`, locally, built on first use and kept), else off. The instance's settings are read on every request, as an admin can change them at any moment on any of the server's instances, and their client is kept while they stay the same. The resolver takes the user a request is for, so a later source can depend on it without changing the routes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| D20 | **The coach's model sits behind a provider-neutral client**                                | `callModel` (`apps/api/src/explain.ts`) asks an `LlmClient` (`apps/api/src/llm-provider.ts`) for one structured answer (a prompt and a JSON schema) and gets back its text, why it stopped, the model and the tokens; a provider's refusals come back as one error type, so the results the routes see (`authentication`, `rate limited`, `API error <status>`) are the same whoever served them. Two adapters are built: Anthropic's (Anthropic's SDK, with low effort, structured outputs and, for the models that have it, the server-side refusal fallback) and one for any server that speaks OpenAI's chat completions, over plain `fetch` with a 60 s timeout, at a base URL with an API key as a bearer token if set. The provider, the admin's choice (D21), picks the adapter: `anthropic` takes Anthropic's; `openai`, `openrouter` and `ollama` are presets of the other (`LLM_PROVIDERS` and `LLM_DEFAULT_BASE_URLS` in the contract), whose base URL defaults to `https://api.openai.com/v1`, `https://openrouter.ai/api/v1` and `http://localhost:11434/v1`. OpenRouter needs a key, Ollama none, and `openai` a key unless its base URL is one of its own (LM Studio, vLLM...), as before the presets (`llmKeyRequired`); an `openai` setting saved before them stays what it was. The server has no default model for any provider: without the admin's the coach is off (the settings page fills in `claude-sonnet-5-5` for a new Anthropic choice, and nothing for the others). Each adapter also lists the models a key may use (`LlmClient.models`, 30 s timeout, at most 1,000, the same refusals): Anthropic's `GET /v1/models` (plain `fetch`, `x-api-key`, in Anthropic's order, the newest first) and the other's `GET {baseUrl}/models`, sorted; from `api.openai.com` alone, ids that are clearly not chat models (embeddings, speech, images...) are left out by part of their name, and nothing is filtered for any other server. It asks for the structure with `response_format` (`json_schema`, strict); a server that rejects that usually answers 400, which is reported as `API error 400`, not retried another way, and some ignore it and answer in free text, which is reported as `malformed response`. It caps the answer with `max_completion_tokens`, at 4 times the answer's budget to leave room for a reasoning model's hidden tokens, when the host is `api.openai.com` (whose reasoning models reject `max_tokens`), and with `max_tokens` for any other server; this follows the providers' documentation and is best effort, not checked against each server or model. The guardrail and the checks are the same for every model, but how good the explanations are, and how many coach's notes survive the checks, depends on the model; cost is counted only for the models priced in `explain.ts` (`PRICES`), and is 0 for any other. Choosing the provider, model and key in the app, per instance, with the key encrypted, is D21. Planned, not built: per player; a JSON-mode fallback for servers without structured outputs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D21 | **An instance has settings, and an admin: the first to sign up**                           | Built for self-hosting (D12): the admin sets the coach's model, with one API key every player shares, and the monthly coached games allowance (none for no limit), in `instance_settings`, one row (`apps/api/src/instance-settings.ts`). The first account created, by email or Google (Better Auth's `user.create.after` hook, which runs after the account is committed), becomes the admin in one conditional update: only while there is no admin, and only for the earliest account (by creation, then id), so of two first sign-ups only the earlier does, whichever hook runs first; the migration makes an instance's earliest account its admin. If the admin's account is deleted, no one becomes the admin by signing up, or a stranger could take the instance over: the server logs a warning, and the operator names the next admin in the database (`UPDATE instance_settings SET admin_user_id = '<user id>'`, README). The same holds if the first account's claim fails (its hook logs the error, with the update that names it): no later account is the earliest, so none becomes the admin. No environment variable sets either (D23). The key is write-only: encrypted with AES-256-GCM, its key derived by HKDF from `LLM_SETTINGS_SECRET` (else the auth secret; `apps/api/src/secret-box.ts`), and never sent back, only its last four characters. Saved under the public development secret (no `LLM_SETTINGS_SECRET` or `BETTER_AUTH_SECRET`), the server warns once and the settings say so (`secretIsDefault`). The stored key is sent only to the provider and base URL it was saved for: a request that changes either without a key is refused (400 `llm_key_required`), on saving and on trying, so an admin's session can't send the key to a server of its choosing; a new key sent with it replaces the stored one. A key that can't be decrypted (the secret changed) leaves the coach off, and the admin is told to enter it again. The settings are read once per request and that read gives the allowance (`coachedGamesLimit`: no limit, or the admin's number, else 30), the admin check and the resolver's model; `/config`, which anyone may ask, says whether the coach is on from the settings alone, decrypting nothing (a key that can't be decrypted still counts as on there). With no limit, coached games are still counted. An admin's base URL is trusted as the admin's choice: a server on the instance's own network (Ollama on localhost) is allowed. The base URL the key was saved for is the one given, else the provider's preset, so the preset's own URL written out is the same place, and another provider is always another place. The admin changes them on the instance settings page, the Instance area of the settings (`/app/settings/instance`, `apps/web/src/components/InstanceSettings.tsx`), listed in the settings' nav only to the admin's account: the coach and the allowance, each a form with its own Save, which applies from the next request; the model is chosen from the provider's own list (`POST /api/admin/instance/llm/models`, the key going only where it may, as for trying), read when the provider changes and needs no key typed, when a key typed is left or Load models pressed, and on Try again, never as a key is typed; "Other…" types one instead, and a text field takes its place whenever the list can't be read, with the reason; a saved model the list doesn't have stays chosen, and Save never waits for the list (Test connection checks the model); the key typed can be shown while it is typed, never a saved one; the key is a write-only field, the saved one shown only by its last four characters, and the form asks for it again where the server would refuse it. Who may sign up, and a new install's defaults, are D22. |
| D22 | **Who may sign up: anyone, or invite-only with an allowlist**                              | Built for self-hosting (D12, D21): `signup_mode` on `instance_settings` is `open` or `invite_only`. Invite-only, a new account is created only for an email on the allowlist (`signup_allowlist`: a full address, or a whole domain written `@club.org`, matched exactly and case-insensitively, never its subdomains, with no wildcards; trimmed, lower-cased and checked on write; at most 1000 entries, 50 a request), or as the instance's first account, so a new install can get its admin. One place on the server decides it, Better Auth's `user.create.before` hook (`mayCreateAccount`, `apps/api/src/instance-settings.ts`), for sign-up by email and by Google alike: refused, no user is made. By email the refusal is Better Auth's JSON error with code `signup_closed`; by Google, its callback sends the browser back to the app with `?error=signup_closed` (`errorCallbackURL`), which the sign-in screen words; that redirect is not under test, as it needs Google. It gates creating an account only: an account that exists signs in whatever the list says, and taking an entry off disables nothing. The first account is one created while no user exists, claimed in one conditional update (`first_account_claimed_at`): on Postgres a second sign-up at the same moment waits for the first's update and finds it claimed, and a claim whose account was never made lapses after a minute, so a failed first sign-up can't lock a new install out. If the first account's sign-up fails after its claim, a retry within that minute is refused as invite-only; once the claim lapses, the first-account path opens again. What remains: Better Auth inserts the user in a statement of its own (Neon's HTTP driver has no transactions), so the claim, not the insert, is atomic; and whoever reaches a new public install first becomes its admin, as before. Email addresses are not verified (nothing in the app enforces verification), so the list is a convenience gate on the address typed or given by Google, not proof of who someone is. The rule: open sign-ups never go with no limit on coached games, as an open door and no cap let strangers spend the admin's key. Each writer keeps it in its one update, whose condition reads the other setting from the row as the update finds it, so of two requests at once (one opening sign-ups, one lifting the limit) the second, on Postgres, waits for the first and is refused: 409 `open_signups_need_a_cap` and `unlimited_needs_invite_only`. A check on `instance_settings` (migration 0021) refuses the pair too, as a backstop for any other write; the writers' conditions keep the app's own requests from reaching it, so they answer with those 409s, never a failed write. The page shows the refusal with its reason rather than fixing the other setting itself. Who may sign up is the database's alone, with no environment variable: invite-only before the row exists. Defaults, set by migration 0020 from whether any user exists: a new install is invite-only with no limit; an instance that had users stays open, its allowance unchanged, so a hosted instance is left untouched, unless its stored allowance is no limit, which the rule allows only invite-only. `/config` says the mode alone, never the list nor whether any account exists yet (that would let anyone find unclaimed installs), so the sign-up screen says, before anyone types, that sign-ups are by invitation and that the first account made while setting the instance up becomes its admin. The admin changes them in the instance settings page's Sign-ups card: the mode with its own Save, the list's entries added and removed at once. Planned, not built: per-user invite links, and disabling of an account.                                     |
| D23 | **Instance settings are database-only**                                                    | The coach's model (provider, model, base URL, API key) and the monthly coached games allowance are set only on the instance settings page and stored in `instance_settings` (D21). No environment variable sets or overrides them: `ANTHROPIC_API_KEY`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL`, `LLM_API_KEY` and `FREE_COACHED_GAMES_PER_MONTH` were removed, with no alias and nothing imported into the database. Why: one place to set them is simpler, for an operator and in the code (no settings managed by the host); keeping the model out of an admin's reach protected little, as a stolen admin session swapping the model is a weak attack next to what that session already holds, and the stored key still goes only where it was saved for (D21); a working coach before the first sign-in isn't needed, as the admin sets it up in the app right after signing up, and the page says how while the coach is off; and moving to another model is easier from the page, which lists the models the provider itself offers. What stays in the environment: the secrets the key is encrypted with (`BETTER_AUTH_SECRET`, optional `LLM_SETTINGS_SECRET`), and `FAKE_LLM=1` for local development and the smoke, never on a hosted site. Upgrading: an instance that set its coach with environment variables has no coach until its admin enters the key on the page. The allowance becomes the one saved in the app: on an instance created invite-only that is no limit, so set it on the page. Migration 0021 makes an instance left open with no limit (reachable while `FREE_COACHED_GAMES_PER_MONTH` overrode a stored no limit) invite-only, the safe direction as in 0020, then adds a check that refuses that pair (D22).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## 3. Overview

```
 ┌──────────────────────── Player's device (browser now, app later) ───────────────────────┐
 │                                                                                         │
 │   UI (React)  ◄── events ──  Game session (core)  ── analyse ──►  Engine adapters       │
 │   board, reveal flow,        teaching opponent,                   Web Workers running   │
 │   side-by-side futures       lessons, triggers                    Stockfish WASM lite   │
 │                                     │                             and Maia-3 (ONNX)     │
 └─────────────────────────────────────┼───────────────────────────────────────────────────┘
                                       │ HTTPS (typed client, schemas from packages/contract)
                                       ▼
 ┌──────────── Vercel, or one self-hosted Node process ────────────┐      ┌──────────────┐
 │  Hono API on Vercel Functions, or in the self-hosted server     │      │  Claude API  │
 │   auth · save game state · write explanations · quotas          │ ───► │              │
 │   validates games with the same core package (no engine)        │      └──────────────┘
 └────────────────────────────────┬────────────────────────────────┘
                                  ▼
                Neon, any Postgres, or embedded PGlite
        Better Auth's tables · games (lessons in their state) ·
        explanations · coached_games · practice_items · ...
```

## 4. Repository layout

A pnpm workspace monorepo.

```
packages/
  board/     The board primitives of docs/spec/primitives.md: FEN parsing, pieces, attacks.
             No dependencies. Shared by core and pack.
  core/      Pure TypeScript teaching logic. Depends only on board and chess.js.
             features, principles, lesson detection and diagnosis, triggers, opponent
             policy, PGN reading, session state machine (state and a move in → new state
             and events out). Engines injected via the `Engine` interface it declares.
  engine/    Adapters behind core's `Engine`:
             - UciEngine, a UCI protocol parser over a UciTransport; the node transport
               spawns a native Stockfish or `node stockfish.js` (tests, simulations)
             - MaiaEngine: Maia-3's input encoding and move choice; running the network
               is the caller's (ONNX Runtime in a Web Worker on the web)
             - RecordedEngine, replaying recorded engine output (tests)
             - parseEvalTrace: Stockfish 11's classical breakdown (tools/sim only)
             - native module for React Native                            [later]
  contract/  Zod schemas for every API request and response, and the types clients use.
  lesson-text/ Lesson text in a given locale: renders what core returns as data
             (principles, details, triggers, hints, moves) with the message catalogue.
  pack/      Loads and evaluates principle packs (docs/spec/README.md); the web app judges
             each move with the built-in packs' rules through it (core's RuleJudge).
             Also loads the opening registry (`openings/`, docs/spec/openings.md).
tools/
  sim/       Simulation harness, recorded games and feature fixtures for tests.
  maia/      Converts Maia-3's weights to ONNX, once (Python); the model ships as a release.
apps/
  web/       Vite + React SPA: the game UI, and the Stockfish WASM and Maia-3 Web
             Workers (src/engine/).
  api/       Hono API: a Vercel Function, or one Node server that also serves the
             site (self-hosted, src/node.ts); a Node server locally.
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
  // up to `multipv` candidates, best first; `moves` limits the search to those moves
  analyse(
    fen: string,
    opts: { depth: number; multipv: number; moves?: readonly string[] },
  ): Promise<Candidate[]>;
  // a move to play; `history` is the positions before `fen`, which Maia reads
  play(fen: string, opts: { movetimeMs: number; history: readonly string[] }): Promise<string>;
}

interface Engines {
  analyst: Engine; // full-strength analysis; also the opponent's moves while it punishes a mistake (a rule lesson's comes from its rule)
  opponent: Engine; // the opponent's normal moves (Maia-3 on the web, D16)
  rules?: RuleJudge; // the principle packs' rules, judged on each of the player's moves
}

interface GameEvent {
  kind: "created" | "warning" | "triggered" | "chanceGone" | "fixed" | "expired"; // warning: easy mode only
  lessonId: number;
}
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
  modes: ("normal" | "levelled" | null)[]; // how the opponent chose each move; null for the player's
  analysis: { fen: string; candidates: Candidate[] } | null; // of the current position, if done
  scores: (number | null)[]; // the engine's evaluation after each move, from the player's side
  mateLines: (string[] | null)[]; // the engine's line where that evaluation is a mate to come
  bestLines: ({ move: string; line: string[]; score: number } | null)[]; // the engine's best move and line before each of the player's moves
  resigned: boolean;
  result?: RecordedResult; // how an imported game ended, when the board didn't decide it
  line: number; // the id of the line being played; each lesson records its line
  branches: Branch[]; // lines left behind by going back past a revealed lesson, each with
  // its id, moves, scores, mateLines, modes and bestLines
  rewinds: number; // how many times the player rewound; undoing a move doesn't count
  takebacks: number | null; // how many times the player undid a move; null (unknown) before version 17
  undone: { loss: number; judged: number } | null; // what the player's moves undone by either lost,
  // added up, and how many were judged; null (unknown) before version 17
}

// Each step takes a state and returns a new one with the events it produced.
type StepResult = { state: SessionState; events: GameEvent[] };
function startUserTurn(state: SessionState, engines: Engines, paced?: boolean): Promise<StepResult>;
function userMove(state: SessionState, move: string, engines: Engines): Promise<StepResult>;
function opponentMove(
  state: SessionState,
  engines: Engines,
): Promise<StepResult & { move: string; mode: OpponentMode }>;
// and, with no engine: openReveal, rewind, takeBack, resign, finish
```

The best lines come from the analysis `userMove` already runs before the player's move (its
first candidate), in a live game and an import alike, so they cost no engine time. Like `scores`
they are the device's analysis, which the server keeps as the client sent it: it checks their
shape, not their chess (D4). D18's coach's notes are picked from `scores` alone, and quote a
move's best line's score where it has one (§5.4).

Every step returns a new state, which the client saves to the server (one queued, coalesced
save at a time). Resuming is `load state → create engines → continue`. Rewind is a state
transition like any other, so it is saved and resumable too. Tests check that
save → load → continue ends in exactly the same state as never stopping.

Thresholds (eval gap, line length, expiry, cause window) live in a `TeachingConfig` object
so they can be tuned, and later served from the server for experiments, without an app
release.

Porting notes from the Python prototype:

- chess.js covers move generation, SAN/FEN and attackers. Mobility for the side _not_ to
  move is computed by generating moves from a copy of the position with the turn flipped
  in the FEN.
- python-chess's UCI handling is replaced by a small parser in `packages/engine`
  (`info ... multipv N score cp|mate ... pv ...` lines, `bestmove`).

### 5.1 Opening names and the book

The review names a game's opening and marks where it left the opening book, from Lichess's
table of named openings (`packages/core/data/openings`, CC0, about 3,900 lines with their ECO
code). The review works both out from the saved moves when it shows, so every save has them.
Only the name is also stored, so the list of games can show it and be narrowed by it (below).

- **The table.** `packages/core/scripts/record-openings.ts` replays every line once and records
  each position a line passes through into `src/openings-data.ts`: its key (the first four FEN
  fields, as repetition counts them), how many named lines pass through it, and the ECO code and
  name of a line that ends there. A test fails if the recording falls out of step with the TSVs.
  Positions, not move orders, so transpositions match. The core loads it with a dynamic import
  (`loadOpeningBook`); the web app fetches that chunk (about 90 KB gzipped) when the engines
  start, or when a review first needs it, never with the app.
- **The name** (`identifyOpening`): the last named position the game reaches within as many
  moves as the longest line has, so the deepest line it followed, shown as "B90 · Sicilian
  Defense: Najdorf Variation". Only for games from the standard start; nothing when no line is
  named. Names are the table's, in English.
- **Leaving the book** (`bookExit`): the first move, within the game's first 20, that goes from
  a position in the table to one that isn't, whoever played it, with at most three of the
  book's moves there instead, those more named lines go through first. Nothing when the game
  stays in the book that long, or plays on past where every line through its position ends (the
  book ran out; it wasn't left). The move list marks that one move (UX-107); the mark opens the
  book's moves, and the replay says the same under the board on that move. The mark is
  information only.
- **Having left the book** (`leftBook`): whether any move of the game landed on a position that
  isn't in the table, at any ply and including a line's end. Think time uses it (with `inBook`) so a
  transposition back into the book still waits (UX-122), where lessons use `inBook` alone and a
  transposition back is not taught.
- **No lessons in the book** (William's decision, Dec 2026). A move of the player's into a book
  position (`inBook`: any position a named line passes through, in a game from the standard
  start) is never taught: `userMove` records its evaluation and resolves the lessons it fixes,
  but runs neither `diagnose` nor the packs' rules on it. The first move out of the book is
  judged as any other, as is every move after it, a transposition back into the book aside. The
  book reaches the core with the engines (`Engines.book`): the web app loads it with them, so it
  is there before the first move, for a live game and an imported one alike. Without it (the
  chunk didn't load, or a caller such as `tools/sim` doesn't pass it) every move is judged as
  before. A game set up from a position has no book.
- **Stored for the list of games.** The server keeps the name on each game (`games.opening`),
  worked out with `identifyOpening` from the saved moves on every save (`POST /games`, played or
  imported, and `PUT /games/:id`), so a rewind or more moves name it again; the client sends
  nothing for it (D4). The server loads the table once per process (`loadOpeningBook`, which
  memoises it); when it doesn't load, or names nothing, the game keeps null and the save goes
  ahead, and the next save tries again. Games saved before the column are left with null: no
  backfill. `games.opening_family` is a Postgres generated column, the name's part before any
  ":" ("Sicilian Defense"), so `GET /games?family=` matches a family with all its variations by
  equality and `GET /games/openings` counts the families of the player's finished games. The
  table (about 750 KB of source) is part of the API's function in production, as
  `scripts/build-vercel.mjs` bundles the API whole, without splitting.

### 5.2 Starting from a chosen opening

The new-game screen offers an opening to start from, none by default: about a dozen for each
colour (`OPENING_CHOICES` in `packages/core/src/opening-choices.ts`), each a line of 2 to 8
moves from the standard position that ends with the player to move. A random colour offers
none, since the opening depends on the colour drawn. Each opening's name and its one-line idea
are the web app's, from the message catalogue; the core keeps the start of the opening book's
name for it, and a test holds the book to naming the line that way.

- **How it starts.** `newSession` takes the chosen opening and puts its line in `moves`, from
  the standard position, so the saved game, the move list, the review's name (`identifyOpening`)
  and where it left the book (`bookExit`) see ordinary moves. Nothing played them: no bot is
  asked for the opponent's moves in the line (`modes` are null), no lesson comes of them, and
  the first analysis is the player's first turn. The opponent then plays as Maia at the game's
  rating, as in any game; it doesn't follow the book.
- **What the state keeps.** `SessionState.opening` (`{ id, plies }`), optional, so the version
  stays the same and older saves need nothing. The line is the first `plies` moves of every
  line of play: undo (`takeBack`) stops there, and a rewind can't reach it (no lesson is made
  before it). The
  game screen names the opening and its idea above the move list from `id`.

### 5.3 The opening registry

A page for each opening the app explains, one YAML file each in `openings/`, in the format of
`docs/spec/openings.md`, loaded by `packages/pack` (`loadOpeningRegistry`). An entry gives the
opening's line, its text by locale in fixed short sections, the principles it teaches (none is
valid), related entries, its sources and how far its text has been checked. A game finds its
page from the opening table's name for what it played (`findOpeningPage`): the entry with the
longest `match` prefix of the name.

The web app shows each entry as a public page at `/openings/:id` (`OpeningPage.tsx`; it needs no
account, like the licences). The files' names are in the app, so the router knows an id at once;
their text and the loader are lazy chunks, fetched by `openingRegistryQuery`
(`apps/web/src/lib/opening-pages.ts`) when a page or a name that may have one is first shown.
Wherever the app shows an opening's name (the review, the game in progress, where a game left
the book, the opening picker), the name links to its page once the registry has loaded and
only if it has one (`OpeningPageLink`; in the game in progress, a `NewTabLink`, UX-112); the
review block is never read.

An author can bind words in an entry's text to a line of moves (`openings.md`, Text bound to a
line). The loader reads that markup and checks each line with chess.js, so a host gets the text
in segments and as plain text and never parses it; the page shows bound words as a button that
opens the line's board (`LineSpan` in `MoveButton.tsx`, the line popover `LineButton` uses).

### 5.4 Move verdicts

The verdicts on the player's moves in the review (concept §3, UX-115 to UX-121) are derived, not
stored: a pure function in the core (`moveVerdicts` in `packages/core/src/verdicts.ts`) reads the replayed
line's `bestLines` and `scores` (a `Branch`, from `lineOf`) each time the review opens. For each of
the player's moves with both, the cost is `winChance(bestLines[i].score) - winChance(scores[i])`
(`winChance` in `diagnose.ts`), clamped at 0, and 0 when the move played is `bestLines[i].move`. The
function returns each of the player's moves as one of four verdicts: best, when the move played is
`bestLines[i].move` (the same move, not one of equal value); not judged, a move with no
`bestLines[i]` or no `scores[i]` (below); costly, from 10 points, one named constant beside the
function (`COSTLY_THRESHOLD`); or silent, any other judged move (under 10 points and not the
engine's choice, including a move of equal value), which the table does not mark and no figure
is shown for, and which carries the engine's best line, so its panel can name the engine's choice
once the player selects it (UX-127). The two scores come from different searches at the device's
depth (the engine's top three before the move, its best line after it), so a small difference
between them is noise. The working hypothesis is that the clamp and the threshold absorb that noise
and nothing below the threshold is shown; PR 1 measures it (below). A player's move with no
`bestLines[i]` or no `scores[i]` (a null entry in a version 12 save; a game-ending move still has
its score) gets no cost: the function returns it as not judged, and the review shows no mark and no
panel for it (UX-116). A lesson's move shows no verdict: its lesson's own figures, from depth 16,
are in the lesson. `lessonLoss` gives a diagnosed lesson's figures and points only when the points
reach the threshold (a lesson from the missed-mate path can differ by about 1 point, and a lesson
from a pack's rule has no diagnosed figures); the review does not show it; the live lesson view does
(UX-125), and `tools/sim/src/verdict-rates.ts` measures with it. Mates go through `winChance` as any
score, so a slower mate costs next to nothing, as in diagnosis. Whether a move is costly is decided
on the exact difference; the points the panel and the comparison say are counted between the whole
percentages they show (`shownLoss`), as a lesson's are between the whole percentages its coach's
note is given, so "62% ... 44% ... 18 points" always adds up, and a costly move never says fewer
than 10.

A game saved before version 12 has no `bestLines`, so no verdicts: `moveCandidates`, beside
`moveVerdicts`, picks its candidates from `scores` alone, the player's moves where the score before
the move (after the opponent's last, which is the best move's score) against the score after it
lost 150 centipawns, a mate counted as 1000, and 10 points of winning chances: the rule D18's
coach's notes are picked by (`noteCandidates` in `apps/api/src/game-explanation.ts`). The core
repeats that rule's constants (`CANDIDATE_MIN_LOSS_CP`, `CANDIDATE_MIN_WIN_DROP`) rather than move
it, and a test in `apps/api/test` checks the two pick the same moves. A candidate has no verdict
until the player presses it: `checkMove` searches the position it was played from once, as the
game's own search before a move (the device's depth, the game's `analysisMultipv`), and gives the
verdict `moveVerdicts` would from that search's best line (`bestLineOf`, as a save keeps it) and
the saved score after the move: best only when the move played is the search's own, costly from
the threshold, silent otherwise.

The web app marks the player's moves in the review's move table (`MoveList`, its `verdicts` by
index): `shownVerdicts` and `verdictMarks` in `apps/web/src/lib/verdict-marks.ts` give each
move's mark from the verdicts and candidates, a candidate's taking its check's result once it has
one, and none on a lesson's move, which keeps its lesson's mark (UX-118). Under the table,
`VerdictPanel.tsx` says what the engine says of the move selected (the move the replay's board
has just played, `replay.step - 1`), and nothing for a move not judged or the opponent's (UX-117).
A silent move, a lesson's move that was not the engine's choice and has a stored line, and a
candidate checked and not costly name the engine's choice, with no figure, and its line as a
`BlockLineButton` (a `LineButton`'s popover and stepper with a full target). Its slot
(`VerdictSlot`) holds, when its panel shrinks, only the height that stops the review's scroll being
clamped (`heldHeight`: the old height less the room left to scroll below the view), recomputed by a
`ResizeObserver`, on each scroll and on window resize, so a shrinking panel never moves the table
and no blank space stays once the review is away from its end, and when
a move is pressed in the table it scrolls the review, at once, just enough to show the panel
without scrolling the move pressed out of view. The table itself stays a box of at most 20rem
that scrolls on its own, so the panel is at most that far under the move pressed. A costly move's
comparison is `Futures`, which takes two lines and their labels (`FuturesLines`, `FuturesText`)
and an optional last line said at the end; a lesson's futures are built by `lessonFutures`. The
comparison steps through what happened for as many plies as the engine's line. Where the stored
line ends before the difference shows on the board (`differenceShows`, the measure below, and not
at the game's end), it offers to extend the lines: `extendLine` asks the analyst for its line from
the end of the stored one, search after search, by up to `EXTEND_PLIES` (10) more plies (it fails
if the analyst adds none), and what happened is shown for as many plies as the game has. The
difference said at the end is unchanged, the two moves' (UX-119). The review's searches are tasks
by move (`analysis-tasks.ts` in `apps/web/src/lib`, keyed by `verdictTaskKey`, `useAnalysisTasks`):
running with their progress, failed, or done, in the review page's state only. Stop, selecting
another move (`runningElsewhere`, which stops a check and an extension alike), or leaving the page
aborts the task's signal, which interrupts the engine's search under way (UCI `stop`, sent only
while a search runs, and its `bestmove` waited for, so the next search's answer is its own:
`UciEngine.analyse`) and starts no further search. Stopping an imported game's analysis
interrupts its search the same way. A finished check's result shows whenever its move is selected again.

Stage 1 needs no new analysis, no schema or contract change and no server change: `bestLines`
(version 12) and `scores` are already saved with every game, and the server keeps them as the
client sent them, checking their shape, not their chess (D4). Nothing about verdicts is saved. A
verdict makes no lesson, levels no opponent and counts in neither practice nor progress.

Stage 2 analyses more on the device, never on the server (D4 is unchanged): the analyst
(`getAnalyst`, the analyst `getAnalysis` has, without starting the opponent) searches one move's positions when the player asks, for a line that ends before
the difference shows on the board (a stored line is at most 6 plies at depth 12) and for a game
saved before version 12, whose `bestLines` are all null. Per move on request, never the whole
game up front; anything long shows its progress and a Stop (UX-109). As built, stage 2 too needs
no schema, contract or server change: what its searches find is worked out again each time the
review opens and never saved, so a game's save and version are as they were.

The reason a costly move cost comes in stages too, because the server has no engine (D4) and the
coach's notes (D18) know no better move: first no reason at all (UX-104), then one line built
from diagnosis's probes on the device (the punishment line, the better line, the threat;
`lesson-core-design.md` §4.1) and worded from the catalogue as a lesson's claims are, and only
then, by a deliberate edit of D18, optional LLM wording of those checked facts.

| PR  | What ships                                                                                                                                                                                                                                                                                                                                                                                                                                             | Not in it                                    |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------- |
| 1   | The verdict function and its constant in the core, with tests on recorded games; the list (runs of best moves, costly rows, lesson rows, not-judged rows; no row for a silent move), the comparison in the futures' layout from the stored line (`Futures` takes two lines and their labels, a lesson's built by `lessonFutures`), the difference at its end, the costly mark in the move list and the legend. No list for a game without `bestLines`. | Any new engine search; old saves; any reason |
| 2   | Deeper lines on request from the device's analyst (`extendLine`, offered where `differenceShows` says the stored line ends too soon), and for games saved before version 12, candidates from `scores` alone by D18's rule (`moveCandidates`), each checked by one search when pressed (`checkMove`); none of it saved                                                                                                                                  | Any reason; saving what the searches find    |
| 3   | One engine-checked reason per costly move, from diagnosis's probes run on the device, worded from the catalogue                                                                                                                                                                                                                                                                                                                                        | LLM text                                     |
| 4   | Optional LLM wording of a costly move's checked reason, after William's edit of D18 (prompt, quota, guardrail)                                                                                                                                                                                                                                                                                                                                         |                                              |

Stage 3 was not built (William's decision, Dec 2026, in `decisions.md`), and Explain why, on
request, below, is planned instead of stage 4 (`decisions.md`).

Decided by William (Dec 2026), after trying PRs 1 and 2, and built after them: no separate list
of the player's moves. The verdict is a mark on the move in the move table (a star for best, an
arrow pointing down for costly), and what the engine says of a move shows in a panel under the
table when the move is selected. Runs of best moves, rows for moves not judged and the list's
heading went with the list, and with them the open question of the gap between two runs.

Decided by William (Dec 2026, option 1), once an open question here: a coach's note (D18) quotes
the same figures as its move's verdict, so one move has one number (UX-117). Notes were picked,
and still are, from `scores` alone, and quoted `winChance(scores[i-1])` against
`winChance(scores[i])`, where the verdict says `winChance(bestLines[i].score)` against the same
`winChance(scores[i])`. A note on a move with a usable `bestLines[i]` now quotes
`shownLoss(winChance(bestLines[i].score), winChance(scores[i]))`, the verdict's own figures, and
tells the coach that the first is what the engine's best move would have given, not the position
before the move (`noteCandidates`, `NoteBasis` in `apps/api/src/game-explanation.ts`, note prompt
version 2). In three cases the note keeps the old figures, `winChance(scores[i-1])` against
`winChance(scores[i])`, and so quotes a number its move's row does not show:

1. A game saved before version 12: no `bestLines` at all. A check on the device (`checkMove`,
   stage 2) compares that search's best line, so the checked row can show another figure.
2. A null `bestLines[i]` in a newer save: the row is not judged.
3. `bestLines[i].score` gives fewer winning chances than `scores[i]` (the client's analysis, D4):
   the cost would be negative, and the verdict is silent.

Decided by William (Dec 2026), once a known inconsistency here: a move the save's best line says
was the engine's own move (`bestLines[i].move` is the move played) is skipped, never noted. Its
verdict calls it best and shows no figure, and selection reads `scores`, so a note on it could say
winning chances fell. Only saves with best lines are affected: an old save, and a move with a null
`bestLines[i]`, are picked as before. A skipped move does not count towards the 5 notes.

Because selection reads `scores` and the figures read the best line, a noted move on the first
basis can quote a loss of 0 to 9 points, under the threshold, while its verdict is silent. That
basis's prompt tells the coach a small loss is not a blunder: say plainly that the move cost a
little, don't call it bad, and never invent a reason. Notes already stored in `game_explanations`
keep their text: no migration rewrites them, and they change only when the player regenerates the
game's explanation, a deliberate request limited to 3 writes per game as before.
`note_prompt_version` is the version current when the explanation was written; nothing reads it,
and it does not say which prompt wrote each note: a regeneration keeps a note it could not write
again (`mergeExplanation`), so a row stamped 2 can hold version 1 notes, and an old save's notes
come from the unchanged version 1 prompt. The note stays in the game's explanation, with its mark
in the move list.

Measured in PR 1 (`tools/sim/src/verdict-rates.ts`) on the eight recorded games in
`tools/sim/games`, where a weak Stockfish "student" plays the player's side, not a real player,
recorded at depth 10 and with no line left behind, so these are a first look, not settled figures.
Of the player's 320 moves, 107 were best (33%), 24 costly (8%), 189 silent (59%) and none not
judged. On none of the 107 best moves did the two searches disagree by 10 points or more, which
supports the hypothesis that the clamp and threshold absorb their noise. 9 of the 24 costly moves'
stored lines end before the difference shows on the board, taking "shows" to mean that the settled
material balance at the end of the engine's line is a pawn or more better for the player than after
as many plies of what was played, or either line ends in mate (the recordings keep no evaluation of
a line's last position). Of the 32 diagnosed lessons' moves, 10 are under the threshold by the
verdict's scores and 11 by the lesson's own deeper figures. Taking their best lines away, as a game
saved before version 12, the same games' scores make 16 candidates (PR 2, the same script): all 16
are costly by their verdicts, and 8 of the 24 costly moves are not candidates, as they lost under
150 centipawns. Still not measured: these figures on real players' games and at depth 12, and how
long the analyst takes per position on a phone.

**Explain why (planned).** Decided by William (17 Dec 2026), not built yet; the UI is UX-127. In
the review, each of the player's judged moves with a `bestLines[i]` (best, silent, costly or a
lesson's) offers "Explain why": the coach's text on what the engine's move pursued, and how it
differs from the move played (for a silent move the two may be equal in value), or, for a best
move, why it was best. The server still runs no engine
(D4): it works out the facts with chess.js and the core from what the save holds, the position
before the move (replayed from the moves), the saved line `bestLines[i].line`, and the move
played and the moves played after it, as a note's facts are. They are the line's captures,
checks, settled material at its end, pieces left hanging, and motifs through `judgeLine` and
`winFacts` (`packages/core/src/claims.ts`). The line is the client's and unverified, as a
lesson's facts are; the allowance bounds the cost of faking it. The prompt may name the engine's
move (the clarification in D18), tells the coach to say what the engine's line does and claim
nothing beyond it, and gives no figure: the panel shows the verdict's figure where it has one
(UX-117). A text that names a square, or a move in SAN, that is not in its facts or not legal
where it is played is dropped, as a note is (`checkNote`); no text is better than a wrong one.

- Storage: a new table, one row per explained move, keyed on the game and the move's ply index
  (`game_id` and the index, unique together; the exact key is the build PR's), with the user,
  status, the prompt version, locale, text, model, tokens, cost, error and attempts, as
  `explanations` has. It goes when its game does.
- Routes: `GET /api/games/:id/moves/:index/explanation` gives the stored text, or says none was
  asked for, and `POST` to the same path, with the locale, writes it once or returns the stored
  one: there is no regenerate. The line is named in the request; its shape is the build PR's.
  The server refuses a move that is not the player's on that line, or has no `bestLines[i]`
  and, in a game saved before version 12, no checked line sent with it (below).
- Quota: the starting assumption is one coached game per game (D13), charged when the first text
  in it is written and not again for a game already coached this month, as D18 does. A limit on
  explanations per move or per game is open, for the build PR to decide, and so is whether a
  dropped text can be asked for again.
- Prompt versioning: the prompt has its own version constant, beside `PROMPT_VERSION` and
  `NOTE_PROMPT_VERSION`, stored on each row. A new version does not rewrite stored texts.
- A game saved before version 12 has no stored line, and a check's line (`checkMove`) is found on
  the device and never saved. Its moves get Explain why once checked (William's decision, 17 Dec
  2026): the client sends the line its check found, which the server cannot check, as with
  `bestLines` (D4), and the allowance bounds the cost of faking it. An unchecked candidate gets
  none.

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
  through the server (§7), is read by the core (`parsePgn`) and analysed
  through the live game's code (`analyseGame`, ADR 0003) on the device, one game at a time,
  at the device's depth (12, or 10), with a visible progress and a Stop. Each game is saved as
  soon as it's analysed, so stopping keeps the ones already done. The opponent's moves are the
  game's own, so Maia isn't needed. The analysis isn't paced one lesson at a time as a live game
  is: a lesson still waiting when another is revealed stays waiting for the real opponent's
  later moves (`startUserTurn` and the reveal take a `paced` flag, which only `analyseGame`
  turns off).
- **Maia:** ONNX Runtime Web (WebAssembly, single-threaded) in its own Web Worker, behind the
  same `Engine` interface. The model and the runtime are hashed assets, cached for good: about
  9 MB to download the first time (5.3 MB model and 3.9 MB runtime, compressed), started as
  the app opens so it's usually ready by the time a game starts. Not yet measured on phones.

## 7. The server

A Hono API on Vercel Functions or in one self-hosted Node process, on Postgres via Drizzle
(Neon's HTTP driver for a Neon host, a standard connection pool for any other, embedded PGlite
without `DATABASE_URL`; `apps/api/src/db/client.ts`). Endpoints (`apps/api/src/app.ts`),
all but the first three for a signed-in player only:

```
GET  /api/health                                  { ok: true }
GET  /api/config                                  is Google sign-in / are AI explanations available;
                                                  who may sign up, and whether no account exists
GET|POST /api/auth/*                              Better Auth (sign up, sign in, Google, sign out)
GET  /api/me                                      user + allowance of coached games + whether
                                                  there is anything to practise + whether the
                                                  user is the instance's admin
GET  /api/me/progress                             lessons by principle, concept or rule across
                                                  the player's 50 most recent games, or as many
                                                  as `?games=` says: 10, 20, 50, 100 or 200, as
                                                  on `/me/progress/:source/:id` (never test
                                                  games, nor for /me and practice), and `trend`:
                                                  each finished one's average loss per judged move
                                                  (core's `gameLoss`, saves from version 12
                                                  only), oldest first, with its `source`,
                                                  `outcome` (won, lost, drawn or ended),
                                                  `rewinds`, `takebacks`, `lessons` shown,
                                                  `lessonsFixed`, and `lossWithUndone` (the loss
                                                  with undone moves); `takebacks` and
                                                  `lossWithUndone` are null before version 17
GET  /api/me/progress/:source/:id                 one principle, concept or rule (`source`:
                                                  features, diagnosis or rule): its counts, the
                                                  lessons behind them, and `perGame`: how many
                                                  each of those games has, 0 included, oldest
                                                  first, with its `outcome` (null while it is
                                                  being played)
GET  /api/me/player-names                         the names the player played under on other
                                                  sites, { service, name }[], oldest first
POST /api/me/player-names                         remember one { service, name }: trimmed, 1 to 100
                                                  characters, not "?"; says whether it is new (a
                                                  name known regardless of case, or the account's
                                                  own, isn't stored again, nor any past a
                                                  player's first 100)
DELETE /api/me/player-names?service=&name=        forget one, regardless of case
GET  /api/me/settings                             the player's own settings: { disabledLessons },
                                                  the lessons turned off, rules' and concepts'
                                                  (none at first)
PUT  /api/me/settings                             replace them; a lesson the app doesn't have, or
                                                  one twice, is 400. A game created after copies
                                                  them into its config (rules.md)
GET  /api/me/practice/summary                     how many positions are due; writes nothing, and
                                                  counts lessons not offered yet, due at once
GET  /api/me/practice/next                        a practice session: due positions, mixed
                                                  across principles (lesson-core-design §4.6),
                                                  less the lessons turned off now;
                                                  `?source=&id=` for one lesson's alone (one
                                                  without the other is 400)
POST /api/me/practice/:id/result                  how one went; says when it comes back
GET  /api/games?status=active                     recent unfinished games, newest first by game date
GET  /api/games?status=finished                   recent finished games by game date, with source, outcome, opponent rating, lesson count, rewind count, when played and opening
GET  /api/games?mode=                             narrowed to test games or standard ones
GET  /api/games?source=&outcome=&colour=&family= narrowed to games played here or imported, won,
                                                  lost or drawn, the player's colour, and an opening
                                                  family (with its variations; one with no games
                                                  matches none); outcome
                                                  is kept in its own column, which a game finished
                                                  before it was kept gets on the first such read
GET  /api/games/openings                          the opening families of the player's finished
                                                  games, { openings: { family, games }[] }, most
                                                  played first then by name, at most 50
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
POST /api/games/:id/lessons/:lessonId/explanation { locale }: generate it (from the *saved*
                                                  lesson), or return the stored one; the game's
                                                  first this month counts against the allowance
GET  /api/games/:id/explanation                   the game's explanation (D18): ready, pending, not
                                                  asked for yet (none), failed, quota or unavailable
                                                  (no coach, or the game isn't finished)
POST /api/games/:id/explanation                   { locale, regenerate? }: explain a finished game,
                                                  once (the stored one comes back unless
                                                  `regenerate`); one coached game, as above;
                                                  a failed regeneration keeps the ready one
                                                  and answers 502 coach_failed
PUT  /api/games/:id/lessons/:lessonId/feedback    "Did this lesson make sense?": { rating: 1|-1,
                                                  comment? }; rating again replaces it
GET  /api/admin/instance                          the instance's settings (D21), for its admin
                                                  only (403 forbidden otherwise): the coach's
                                                  model, with whether a key is set and its last
                                                  four characters, never the key; the allowance;
                                                  who may sign up (D22)
PUT  /api/admin/instance/llm                      { provider, model, baseUrl?, apiKey? }: set the
                                                  coach's model; no apiKey keeps the stored key
DELETE /api/admin/instance/llm/key                forget the stored key
POST /api/admin/instance/llm/test                 the same body: one small request to the model,
                                                  nothing saved; { ok, model } or { ok, error }
POST /api/admin/instance/llm/models               the same body without model: the provider's
                                                  models, nothing saved; { ok, models } or
                                                  { ok, error }, as the test words it
PUT  /api/admin/instance/coached-games            { limit }: the allowance; null for no limit,
                                                  409 unlimited_needs_invite_only while open
PUT  /api/admin/instance/signup                   { mode }: open or invite_only; open is 409
                                                  open_signups_need_a_cap with no limit
GET  /api/admin/instance/allowlist                the emails and domains invited, newest first
POST /api/admin/instance/allowlist                { entry }: one or several (up to 50); what was
                                                  added, and what was skipped, with why
DELETE /api/admin/instance/allowlist/:id          take an entry off; its accounts stay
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
Imported games count in progress and practice as played ones do; test games don't count in
either.

A test game (the state's `mode` is `test`; the new-game form's "Punish me for my mistakes" off)
is the player on their own, to see how they do: the opponent never levels up, nothing is shown
or taken back while it is played (no warnings, reveals, hints, undo or rewinds), and its lessons
are found silently, as an imported game's are (unpaced), for the review. The server keeps the
mode in `games.mode` when the game is created, refuses a save that changes it or an import that
claims it, and leaves test games out of progress, practice and `/me`'s `hasLessons` by that
column, never by what a request says. A state without `mode` is a standard game.

A pasted game says who won (its `Result`), not how: when the board didn't decide it, the import
records how it ended for the player in the state's `result` (won, drawn or lost: on time, by
either side resigning, by a draw agreed), and the lists and the review say Won, Lost or Drawn as
for a game played here, never that the player resigned (`resigned` is a live game's). A `Result`
of `*`, or none, reads as Ended. The server refuses a `result` on a played game, or on one over
on the board, whose result is the board's.

An imported game also keeps when it was played (`played_at`), as its PGN says (the core's
`playedAtOf`): Lichess's `UTCDate` and `UTCTime`; otherwise its `Date` with Chess.com's
`StartTime` (or `EndTime`), taken as UTC, as the PGN doesn't say whose clock it is; otherwise
the day alone, held at midnight UTC with `played_time_known` false, so the app shows a day and
no time. A date not whole (`2024.??.??`) or before the year 1000 is none. The server
drops one more than a day ahead of its clock, as the player's clock may be ahead of it: the game
still imports, with no date. A request without `playedAt` or `playedTimeKnown` (a tab open since
before imports sent them) is taken as having none. A game's date is `played_at` when there is one, otherwise
`updated_at`: the lists of games show it and are ordered by it, and so are the recent games
progress and practice count (50, or progress's zoom), so importing old games doesn't push out the games played lately.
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

**Validation.** The contract's schemas bound the state's shape and sizes, and a request that
saves a game is at most 512 KB. The server then reconstructs each game from its move list with
the same core package (no engine), on every line it holds, to check legality (`checkGame`);
checks that each line has its own id, the line being played the latest, and that every lesson is
on one of them; checks that each lesson's position, and the saved analysis's position, is one a
game can be in (the core's `isGameFen`); and refuses a `result` except on an imported game the
board didn't decide. It does not check a lesson's facts against the game. It cannot check the
engine's evaluations; quotas bound the cost of anyone faking them.

**Data model** (`apps/api/src/db/schema.ts`):

| Table                                        | Key columns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user`, `session`, `account`, `verification` | Better Auth's, with the names and columns it expects; `user` is id, name, email, email_verified, image, created_at, updated_at                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `games`                                      | id, user_id, source (played/pgn/lichess/chesscom), mode (standard/test: the state's `mode` when the game is created, never changed by a save), external_id, state (json, the latest `SessionState`, lessons included), state_version, opponent_rating, reveal (json), finished, outcome (won/lost/drawn/ended; null while unfinished, and for a game finished before it was kept until a list narrowed by outcome is read), opening (the opening table's name, worked out on every save; null when none is named, for a set-up game, and for a game saved before it was kept), opening_family (generated: the name before any ":"), created_at, updated_at, played_at, played_time_known, pgn |
| `player_names`                               | id, user_id, service (lichess/chesscom/other), name (unique per user and service, regardless of case), created_at                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `explanations`                               | id, user_id, game_id, lesson_id (one per game and lesson), status (pending/ready/rejected/error), model, prompt_version, locale, text, input_tokens, output_tokens, cost_usd, error, attempts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `game_explanations`                          | id, user_id, game_id (one per game), status (pending/ready/failed), prompt_version, note_prompt_version, locale, lessons (json: lesson id and parts), notes (json: coach's notes), model, input_tokens, output_tokens, cost_usd, error, attempts, reserved_at (while being written: when it took the game's place in the allowance)                                                                                                                                                                                                                                                                                                                                                           |
| `coached_games`                              | user_id, period, game_id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `lesson_feedback`                            | id, user_id, game_id, lesson_id (one per game and lesson), rating (1/-1), comment, feature, principle, kind                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `practice_items`                             | user_id, game_id, lesson_id, interval_days, due_at, attempts, first_try, last_result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

Practice items hold only scheduling: the position and its answer stay in the lesson, in its
game's state, so an item exists only while its game does (deleting the game deletes it). An
item is made the first time its lesson is offered, so there is nothing to backfill. The
client grades the answer with its own engine and reports the result; the server can't check
it, but it only moves that user's own schedule. Because grading happens on the device, each
practice item carries its whole lesson, better move included; the web app doesn't render
anything from it that names the principle or the moves until the answer is shown (practice of
one lesson, which the player chose, names that lesson).

Lessons are stored as data from day one, in their game's `state` (there is no lessons table):
they drive progress tracking, and the data is there for improving the teaching (which principles
players rarely find, which explanation versions work better, which thresholds feel nitpicky);
today only the explanation ratings in `lesson_feedback` are collected for that.

**Auth:** Better Auth (decided in MS3), on the same Postgres through Drizzle: email and
password, and Google when it is configured (`apps/api/src/auth.ts`). A session lasts 30 days from its last use (it is renewed daily).

### 7.1 Hosting layout

One domain, so sign-in uses a first-party session cookie with no cross-origin setup. On
Vercel that is one project; self-hosted, one Node process (`apps/api/src/node-server.ts`)
serves the same layout:

```
example.com/          static landing / pricing pages (prerendered HTML, search-friendly)  [MS3+]
example.com/app/...   the SPA: sign-in screen, Home, games, progress
example.com/api/...   the Hono API
```

Each page of the app has its own URL (`/app/`, which is Home (UX-132), `/app/new` (the new game
form), `/app/play` (the board: the game in progress, or the one just finished), `/app/games`, `/app/games/:id`,
`/app/progress`, `/app/practice`, `/app/practice/concept/:id` (one lesson's, as on its progress page), `/app/import`, `/app/licences`, `/app/settings/:area`, which `/app/settings` opens on its first; `apps/web/src/lib/router.ts`), so a refresh stays put and
the browser's back and forward work; the build rewrites every `/app/*` path to the SPA.
Visiting `/app` signed out redirects to `/app/sign-in`; the marketing pages' "Sign in" and
"Start learning" buttons link there. Mobile apps call the same API with token-based
sessions. If marketing grows (blog, SEO content), an Astro site can take over `/` through
Vercel rewrites, or move the app to `app.example.com`; neither changes the app or the API.

## 8. LLM explanations

- Generated server-side only; the API key never reaches a client.
- Which client and model write it is decided in one place, `resolveLlm` (D19), asked once per
  request.
- Written when the reveal asks for it (D5): the client posts for it as the lesson is revealed,
  and the request waits while the coach writes it from the saved lesson's facts and the moves
  played since. Stored in `explanations`, one per lesson, with the prompt version and the
  locale; once it is ready, asking again returns the stored one.
- Only the structured facts are sent, and for a diagnosed lesson the position before the
  move (concept §5.5). The guardrail rejects any output that mentions a square not in the
  facts (for a diagnosed lesson, or one with a piece on it in that position); it is written
  again, up to a limit (D5). A pack rule's lesson is never sent.
- A game's explanation (D18) is written only when the player asks for it, from the review. Its
  lessons are written as at the reveal, from the saved lesson's facts and the moves played since.
  Its coach's notes (`apps/api/src/game-explanation.ts`) pick the player's moves on the line
  being played that lost at least 1.5 pawns (a mate counted as 10) and 10 points of winning
  chances by the saved `scores`, with no lesson on them, the biggest five. The server runs no
  engine, so a note knows only what the save has: the score of the engine's best move before the
  move where its best line is usable, as the move's verdict compares (§5.4), otherwise the score
  before the move, and the score after it; never the best move, and no line but a saved mating
  line. They are the client's, unverified like a lesson's facts; the allowance bounds the cost
  of faking them, and a best line that gives fewer winning chances than the move played is not
  used, so a note never quotes a negative loss. A note whose text names a square not in its facts
  or occupied before or after the move, or a move that is neither in its facts nor legal there,
  is dropped.
- A game's explanation takes the game's place in the allowance before the model is asked, and
  gives it back if nothing gets written. The place is inserted first and then every place this
  month counted, this one among them: over the allowance, it is given back. Under Postgres's READ
  COMMITTED a count before the insert, even in the same statement, can miss a place taken at the
  same moment, so two games could both take the last one; a place inserted first is seen by every
  count that starts after it commits. Two games taking the last place at the same moment can each
  count the other's and both give theirs back, so neither is written: that fails safe, and the
  player can ask again. The allowance is never gone over. A place isn't given back while a ready
  explanation of one of the game's lessons this month counts on it.
  When it took the place is kept on the row (`reserved_at`), not by the request, so a request
  that takes over a stalled one gives back the place the stalled one took if it writes nothing.
  So is whether it was ready before (`was_ready`), so one given up on stays ready.
- A move's Explain why (planned, §5.4) is written only when the player asks for it on a move
  they selected, from facts the server works out from the saved engine line, once per move, and
  checked as a note is.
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
compatible. chess.js is BSD-2-Clause; react-chessboard and React are MIT. The opening names
are Lichess's chess-openings table, CC0 (public domain). Worth a proper
legal check before charging money, particularly for the app stores.

## 11. Milestone 1 (done)

1. This document.
2. Monorepo scaffold: pnpm workspaces, TypeScript 6 (strict), Vitest, ESLint (with the
   `core` platform-independence rule), Prettier.
3. `packages/engine`: UCI parser, replay engine for tests, Node process adapter.
4. `packages/core`: features, principles, lesson detection, triggers, teaching opponent,
   explanations and the session state machine, ported from the Python prototype.
5. **Parity tests** on recorded engine output: 268 positions × 11 features, and 8 whole
   games (moves, events at every step, lessons, facts and explanation text), matched the
   Python prototype exactly when they were recorded (by the project's history, not something
   the recordings now show), both straight through and with the state saved
   and reloaded as JSON after every step. Only the feature values are still the prototype's
   recording (`tools/sim/fixtures/features.json`: each feature's value and detail, the
   hanging pieces and the settled material, for both colours). The 8 games have since been
   re-recorded and hold only their steps and engine calls (`RecordedGame`), no lessons or
   text: replaying them pins that saving and reloading changes nothing, rewind, take back
   and the scores, not what a lesson says or when it fires.
6. `tools/sim`: the simulation harness in TypeScript against real Stockfish. First run
   (6 games per configuration): 90% of predicted consequences landed with the teaching
   opponent vs 61% without, consistent with the Python results; ~64 ms per user move
   including the engine at depth 10 (native Stockfish).
7. The Python prototype moved to `prototype/` (removed once the TypeScript core had
   moved on from it).

Performance note: the teaching code itself costs a few milliseconds per move. The one hot
spot (resolving exchanges for the material count) was rewritten from chess.js move
generation to a dedicated capture generator: 20.7 → 0.3 ms per position.

Known gaps carried forward: the recorded games pin steps and engine calls, not lessons, so
nothing replays a checkmate or endgame king-activity _lesson_ (those features are covered by the
per-position feature test).

## 12. Milestone 2 (done)

A playable web app (`apps/web`), deployable to Vercel from `vercel.json`:

- Vite + React SPA under `/app/`; Stockfish 19 WASM lite (single-threaded, 1.8 MB) in two
  Web Workers: full strength for analysis, weakened for the opponent's normal moves (since
  D16, Maia-3 plays those, in its own worker, and Stockfish runs in one).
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

5. **Open-source ready.** Licence and CLA, contributor guide, hosted/self-hosted mode (D12),
   bring-your-own API key. The Docker image and the self-hosting docs (README) are done.
6. **Coached games and payments.** Ledger (D13), monthly free coached games, Stripe
   Checkout for bundles, per-game cap on AI explanations, "ask the coach".
7. **Mobile app.** Expo, sharing the core and API client; native Stockfish; in-app
   purchases feeding the same ledger.
