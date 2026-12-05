/**
 * A player's most recent rated games, fetched from Lichess or Chess.com by their name there.
 * Always by the server, never the browser: one place talks to the sites, and a site added later
 * may need a key. Only the configured hosts are asked (`Env.lichessApiUrl`, `chesscomApiUrl`),
 * one request at a time, and nothing the sites say is passed on except the games' PGN.
 */

import type { FetchGamesBody, FetchGamesResponse } from "@chess-teacher/contract";
import { PGN_LIMITS } from "@chess-teacher/core";
import { z } from "zod";

/** Both sites ask callers to say who they are. Names the app, and no one's address. */
export const USER_AGENT = "ChessTeacher/1.0 (imports a player's own recent games to practise from)";

/** How long one request, and a whole fetch, may take: well inside the function's 60 s. */
export interface FetchLimits {
  requestMs: number;
  totalMs: number;
}
export const FETCH_LIMITS: FetchLimits = { requestMs: 15_000, totalMs: 45_000 };

/** How many of a Chess.com player's monthly archives are read at most, newest first. */
export const CHESSCOM_MONTHS = 6;
/** The most read of one answer: a busy month on Chess.com is megabytes. */
const MAX_BODY_BYTES = 16 * 1024 * 1024;
/** Lichess asks for a full minute's wait after a 429. */
const LICHESS_RETRY_SECONDS = 60;

/** A site that couldn't give the games: its status for our answer, and why, for our logs only. */
export class SiteError extends Error {
  constructor(
    readonly code: "user_not_found" | "upstream_rate_limited" | "upstream_unavailable",
    readonly status: 404 | 429 | 502 | 504,
    detail: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(detail);
  }
}

const unavailable = (detail: string) => new SiteError("upstream_unavailable", 502, detail);

/** The longest wait passed on: a site's answer past it is more likely wrong than meant. */
const MAX_RETRY_SECONDS = 3600;

/**
 * Retry-After in seconds, or as a date, kept between a second and `MAX_RETRY_SECONDS`;
 * undefined when there is none that reads.
 */
function retryAfter(header: string | null): number | undefined {
  if (header === null) return undefined;
  const value = header.trim();
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isNaN(seconds) ? undefined : Math.min(MAX_RETRY_SECONDS, Math.max(1, seconds));
}

const isTimeout = (error: unknown) => error instanceof DOMException && error.name === "TimeoutError";

/** The body as text, refusing one past `MAX_BODY_BYTES`. */
async function readText(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw unavailable("answer too large");
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * GETs `url` from a site, by `deadline` and within one request's time. A 404 is the player not
 * found when `notFound` says so; a 429 is the site asking us to wait, for as long as it says
 * (else `retrySeconds`); any other failure is the site being unavailable.
 */
async function get(
  url: string,
  opts: { accept: string; deadline: number; limits: FetchLimits; notFound: boolean; retrySeconds?: number },
): Promise<string> {
  const left = opts.deadline - Date.now();
  if (left <= 0) throw new SiteError("upstream_unavailable", 504, "out of time");
  try {
    const res = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept: opts.accept },
      // Never somewhere else than asked: a redirect is a failure, not a new host to call.
      redirect: "error",
      signal: AbortSignal.timeout(Math.min(opts.limits.requestMs, left)),
    });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 404 && opts.notFound) throw new SiteError("user_not_found", 404, "no such player");
      if (res.status === 429)
        throw new SiteError(
          "upstream_rate_limited",
          429,
          "rate limited",
          retryAfter(res.headers.get("retry-after")) ?? opts.retrySeconds,
        );
      throw unavailable(`HTTP ${res.status}`);
    }
    return await readText(res);
  } catch (error) {
    if (error instanceof SiteError) throw error;
    if (isTimeout(error)) throw new SiteError("upstream_unavailable", 504, "timed out");
    throw unavailable(error instanceof Error ? error.message : "request failed");
  }
}

/** Games newest first, no more than a paste may hold, saying there's more when any were left. */
function within(games: string[], more: boolean): FetchGamesResponse {
  let size = 0;
  const kept: string[] = [];
  for (const game of games) {
    size += game.length + 2;
    if (size > PGN_LIMITS.characters) return { games: kept, more: true };
    kept.push(game);
  }
  return { games: kept, more };
}

/**
 * Lichess's export of a player's games, newest first, in one request: rated rapid and classical,
 * as PGN with the moves and headers and nothing else. Each game starts with its `Event` header.
 */
async function fromLichess(
  base: string,
  { username, count }: FetchGamesBody,
  deadline: number,
  limits: FetchLimits,
): Promise<FetchGamesResponse> {
  const query = new URLSearchParams({
    max: String(count),
    rated: "true",
    perfType: "rapid,classical",
    moves: "true",
    tags: "true",
    clocks: "false",
    evals: "false",
    opening: "false",
    literate: "false",
  });
  const text = await get(`${base}/api/games/user/${encodeURIComponent(username)}?${query}`, {
    accept: "application/x-chess-pgn",
    deadline,
    limits,
    notFound: true,
    retrySeconds: LICHESS_RETRY_SECONDS,
  });
  const games = text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n(?=\[Event )/)
    .map((game) => game.trim())
    .filter((game) => game !== "");
  return within(games.slice(0, count), games.length >= count);
}

const ChesscomArchives = z.object({ archives: z.array(z.string()) });
const ChesscomMonth = z.object({ games: z.array(z.unknown()) });
/** What is read of one of a month's games; a game that doesn't read so is skipped. */
const ChesscomGame = z.object({
  pgn: z.string().min(1),
  time_class: z.literal("rapid"),
  rated: z.literal(true),
  rules: z.literal("chess"),
  end_time: z.number().optional(),
});

function parsed<T>(schema: z.ZodType<T>, text: string): T {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw unavailable("answer isn't JSON");
  }
  const result = schema.safeParse(json);
  if (!result.success) throw unavailable("answer isn't as documented");
  return result.data;
}

/**
 * Chess.com's monthly archives of a player's games, read one month at a time from the newest,
 * keeping its rated standard rapid games (Chess.com has no classical), newest first, until
 * `count` are found or `CHESSCOM_MONTHS` months are read. Only the month is read from an
 * archive's address: the request goes to the configured host, whatever the address says.
 */
async function fromChesscom(
  base: string,
  { username, count }: FetchGamesBody,
  deadline: number,
  limits: FetchLimits,
): Promise<FetchGamesResponse> {
  // Chess.com's names don't depend on case; its API wants them in lower case.
  const player = `${base}/pub/player/${encodeURIComponent(username.toLowerCase())}/games`;
  const json = { accept: "application/json", deadline, limits };
  const { archives } = parsed(ChesscomArchives, await get(`${player}/archives`, { ...json, notFound: true }));
  const months = [
    ...new Set(
      archives.flatMap((url) => {
        const match = /\/(\d{4})\/(\d{2})\/?$/.exec(url);
        return match ? [`${match[1]}/${match[2]}`] : [];
      }),
    ),
  ].sort((a, b) => b.localeCompare(a));

  const games: string[] = [];
  for (const [i, month] of months.entries()) {
    if (i >= CHESSCOM_MONTHS) return within(games, true);
    let page;
    try {
      page = parsed(ChesscomMonth, await get(`${player}/${month}`, { ...json, notFound: false }));
    } catch (error) {
      // The months already read stand: the rest can be asked for again.
      if (games.length > 0) return within(games, true);
      throw error;
    }
    // A month lists its games oldest first.
    const rapid = page.games
      .flatMap((game) => {
        const read = ChesscomGame.safeParse(game);
        return read.success ? [read.data] : [];
      })
      .reverse()
      .sort((a, b) => (b.end_time ?? 0) - (a.end_time ?? 0));
    const room = count - games.length;
    games.push(...rapid.slice(0, room).map((game) => game.pgn));
    if (rapid.length > room) return within(games, true);
    if (games.length >= count) return within(games, i + 1 < months.length);
  }
  return within(games, false);
}

/** The player's most recent rated games on the site, newest first; a `SiteError` when it can't say. */
export function fetchRecentGames(
  sites: { lichess: string; chesscom: string },
  request: FetchGamesBody,
  limits: FetchLimits,
): Promise<FetchGamesResponse> {
  const deadline = Date.now() + limits.totalMs;
  return request.service === "lichess"
    ? fromLichess(sites.lichess, request, deadline, limits)
    : fromChesscom(sites.chesscom, request, deadline, limits);
}
