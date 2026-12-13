/** Sign-in with Better Auth: email + password, and Google when configured. */

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import type { Db } from "./db/client.ts";
import { account, session, user, verification } from "./db/schema.ts";
import { PASSWORD_MIN_LENGTH } from "@chess-teacher/contract";
import { isLocalOrigin, type Env } from "./env.ts";
import { claimAdmin, mayCreateAccount } from "./instance-settings.ts";

export function createAuth(db: Db, env: Env) {
  return betterAuth({
    baseURL: env.publicUrl,
    basePath: "/api/auth",
    secret: env.authSecret,
    // Locally, the web dev server may be on any port (Vite picks the next free one), so
    // any localhost origin is trusted. Never on Vercel or in production.
    trustedOrigins: env.local
      ? (request) => {
          const origin = request?.headers.get("origin");
          return [...env.trustedOrigins, origin && isLocalOrigin(origin) ? origin : null];
        }
      : env.trustedOrigins,
    // Neon's HTTP driver has no interactive transactions.
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification },
      transaction: false,
    }),
    emailAndPassword: { enabled: true, minPasswordLength: PASSWORD_MIN_LENGTH, autoSignIn: true },
    socialProviders: env.google ? { google: env.google } : {},
    databaseHooks: {
      user: {
        create: {
          // Who may create an account (D22), by email or Google: refused, no user is made. By email
          // the refusal is the sign-up's JSON error; by Google, the callback sends the browser to
          // its error page with `?error=signup_closed`.
          before: async (created) => {
            if (!(await mayCreateAccount(db, created.email)))
              throw new APIError("FORBIDDEN", {
                code: "signup_closed",
                message: "This instance is invite-only. Ask its admin to add your email.",
              });
          },
          // The first user to sign up, by email or Google, becomes the instance's admin (D21).
          after: async (created) => {
            try {
              await claimAdmin(db, created.id);
            } catch (error) {
              // The account stands. If it was the first, the instance has no admin, and no later
              // sign-up becomes it (no one later is the earliest user): the operator names one.
              console.error(
                `Making the first user the admin: ${error instanceof Error ? error.message : String(error)}. ` +
                  `If the instance has no admin, make this user it: UPDATE instance_settings SET admin_user_id = '${created.id}';`,
              );
            }
          },
        },
      },
    },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    telemetry: { enabled: false },
    // Explicit, so these checks also run under test (Better Auth turns them off when
    // NODE_ENV=test by default), and tests see the same behaviour as production.
    advanced: { disableOriginCheck: false, disableCSRFCheck: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;
