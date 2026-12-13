/** Errors from the server and the engines, worded in the player's language (UX-32). */

import { PASSWORD_MIN_LENGTH } from "@chess-teacher/contract";
import { m } from "../paraglide/messages.js";
import { OpponentLoadError } from "../engine/maia.ts";
import { HttpError } from "./client.ts";

/** What to tell the player about a failed request or step. */
export function errorText(err: unknown): string {
  if (err instanceof HttpError) {
    switch (err.body.error) {
      case "internal":
        return m.error_api_internal();
      case "not_signed_in":
        return m.error_api_not_signed_in();
      case "invalid_request":
        return m.error_api_invalid_request();
      case "game_too_large":
        return m.error_api_game_too_large();
      case "illegal_move":
        return m.error_api_illegal_move();
      case "not_found":
        return m.error_api_not_found();
      case "conflict":
        return m.error_conflict();
      case "already_imported":
        return m.error_api_already_imported();
      case "malformed_lesson":
        return m.error_api_malformed_lesson();
      case "user_not_found":
        return m.error_api_user_not_found();
      case "upstream_rate_limited":
        return m.error_api_upstream_rate_limited();
      case "upstream_unavailable":
        return m.error_api_upstream_unavailable();
      case "coach_failed":
        return m.error_api_coach_failed();
      case "forbidden":
        return m.error_api_forbidden();
      case "managed_by_host":
        return m.error_api_managed_by_host();
      case "llm_key_required":
        return m.error_api_llm_key_required();
      case "signup_closed":
        return m.error_api_signup_closed();
      case "open_signups_need_a_cap":
        return m.error_api_open_signups_need_a_cap();
      case "unlimited_needs_invite_only":
        return m.error_api_unlimited_needs_invite_only();
      case "allowlist_entry_invalid":
        return m.error_api_allowlist_entry_invalid();
    }
    return m.error_generic();
  }
  if (err instanceof OpponentLoadError) return m.error_opponent_load();
  // fetch() rejects with a TypeError when the server can't be reached.
  if (err instanceof TypeError) return m.error_network();
  return m.error_generic();
}

/** Better Auth's error codes (better-auth/core BASE_ERROR_CODES), worded for the player. */
export function authErrorText(error: { code?: string; status: number }): string {
  if (error.status === 429) return m.auth_error_rate_limited();
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return m.auth_error_invalid_credentials();
    case "INVALID_EMAIL":
      return m.auth_error_invalid_email();
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return m.auth_error_email_taken();
    case "PASSWORD_TOO_SHORT":
      return m.auth_error_password_too_short({ min: PASSWORD_MIN_LENGTH });
    case "PASSWORD_TOO_LONG":
      return m.auth_error_password_too_long();
    // The instance is invite-only and the email isn't on its list (D22): the API's own code.
    case "signup_closed":
      return m.auth_error_signup_closed();
  }
  return m.error_generic();
}

/**
 * Why signing in with Google failed, from the `error` Better Auth's callback sends the browser
 * back with: an invite-only instance's refusal, or anything else, which only trying again or
 * signing in by email can get past.
 */
export const googleErrorText = (code: string): string =>
  code === "signup_closed" ? m.auth_error_signup_closed() : m.auth_error_google_failed();
