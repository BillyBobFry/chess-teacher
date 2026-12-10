/** What every route file of the API shares: the app's type, and how a request is refused. */

import type { ApiError, ApiErrorCode } from "@chess-teacher/contract";
import { zValidator as validator } from "@hono/zod-validator";
import type { Hono } from "hono";
import type { BlankSchema } from "hono/types";

export type Vars = { Variables: { userId: string; user: { id: string; name: string; email: string } } };

/** The app `createApp` builds, under /api, that each route file adds its routes to. */
export type ApiApp = Hono<Vars, BlankSchema, "/api">;

/** Errors are codes; the client words them in the player's language. */
export const failure = (error: ApiErrorCode, extra: Omit<ApiError, "error"> = {}): ApiError => ({
  error,
  ...extra,
});

/** Request validation that answers with an error code, not Zod's English issues. */
export const zValidator = <T extends Parameters<typeof validator>[1]>(target: "json" | "query", schema: T) =>
  validator(target, schema, (result, c) => {
    if (!result.success) return c.json(failure("invalid_request"), 400);
  });
