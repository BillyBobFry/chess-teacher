/** What the server makes of its environment variables, from fake environments only. */

import { describe, expect, it } from "vitest";
import { readDatabaseEnv, readEnv, validateEnv } from "../src/env.ts";

const SECRET = "a-long-production-secret-for-tests-0123456789";

describe("readEnv", () => {
  it("with nothing set, runs locally on embedded Postgres with the default model, leaving the allowance to the instance", () => {
    const env = readEnv({});
    expect(env.local).toBe(true);
    expect(env.databaseUrl).toBeUndefined();
    expect(env.databaseDriver).toBeUndefined();
    expect(env.pgliteDir).toBeUndefined();
    expect(env.publicUrl).toBeUndefined();
    expect(env.trustedOrigins).toEqual([]);
    expect(env.google).toBeUndefined();
    expect(env.llmProvider).toBe("anthropic");
    expect(env.anthropicApiKey).toBeUndefined();
    expect(env.llmModel).toBe("claude-opus-5-5");
    expect(env.coachedGamesPerMonth).toBeUndefined();
    expect(env.authSecret.length).toBeGreaterThan(0);
    expect(env.llmSettingsSecret).toBe(env.authSecret);
  });

  it("treats an empty DATABASE_URL, DATABASE_DRIVER or LLM_MODEL as unset", () => {
    const env = readEnv({ DATABASE_URL: "", DATABASE_DRIVER: "", LLM_MODEL: "" });
    expect(env.databaseUrl).toBeUndefined();
    expect(env.databaseDriver).toBeUndefined();
    expect(env.llmModel).toBe("claude-opus-5-5");
  });

  it("takes the database, model and allowance from the environment when set", () => {
    const env = readEnv({
      DATABASE_URL: "postgres://user@db.invalid/chess",
      DATABASE_DRIVER: "postgres",
      PGLITE_DIR: ".pglite",
      LLM_MODEL: "claude-sonnet-5",
      FREE_COACHED_GAMES_PER_MONTH: "5",
    });
    expect(env.databaseUrl).toBe("postgres://user@db.invalid/chess");
    expect(env.databaseDriver).toBe("postgres");
    expect(env.pgliteDir).toBe(".pglite");
    expect(env.llmModel).toBe("claude-sonnet-5");
    expect(env.coachedGamesPerMonth).toBe(5);
  });

  it("for an OpenAI-compatible server, takes its URL without a trailing slash, its key and its model", () => {
    const env = readEnv({
      LLM_PROVIDER: "openai",
      LLM_BASE_URL: "http://localhost:11434/v1/",
      LLM_API_KEY: "sk-not-a-real-key",
      LLM_MODEL: "llama3.3",
    });
    expect(env.llmProvider).toBe("openai");
    expect(env.llmBaseUrl).toBe("http://localhost:11434/v1");
    expect(env.llmApiKey).toBe("sk-not-a-real-key");
    expect(env.llmModel).toBe("llama3.3");
  });

  it("for an OpenAI-compatible server, has no default model, and treats empty settings as unset", () => {
    const env = readEnv({ LLM_PROVIDER: "openai", LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" });
    expect(env.llmModel).toBeUndefined();
    expect(env.llmBaseUrl).toBeUndefined();
    expect(env.llmApiKey).toBeUndefined();
    expect(readEnv({ LLM_PROVIDER: "" }).llmProvider).toBe("anthropic");
  });

  it("takes OpenRouter and Ollama as providers, with no default model", () => {
    for (const provider of ["openrouter", "ollama"] as const) {
      const env = readEnv({ LLM_PROVIDER: provider });
      expect([env.llmProvider, env.llmModel]).toEqual([provider, undefined]);
      expect(validateEnv({ LLM_PROVIDER: provider })).toEqual([]);
    }
  });

  it("refuses an LLM_PROVIDER it doesn't know, or an LLM_BASE_URL that isn't http or https, naming the variable", () => {
    for (const [name, value] of [
      ["LLM_PROVIDER", "gemini"],
      ["LLM_PROVIDER", "OpenAI"],
      ["LLM_BASE_URL", "localhost:11434/v1"],
      ["LLM_BASE_URL", "ftp://llm.example.com"],
    ] as const) {
      expect(validateEnv({ [name]: value })).toEqual([expect.stringContaining(name)]);
      expect(() => readEnv({ [name]: value })).toThrow(name);
    }
  });

  it("in production, refuses to start without BETTER_AUTH_SECRET", () => {
    expect(() => readEnv({ NODE_ENV: "production" })).toThrow("BETTER_AUTH_SECRET");
    expect(() => readEnv({ VERCEL: "1", VERCEL_ENV: "production" })).toThrow("BETTER_AUTH_SECRET");
  });

  it("in production, uses the configured secret and is not local", () => {
    const env = readEnv({ NODE_ENV: "production", BETTER_AUTH_SECRET: SECRET });
    expect(env.authSecret).toBe(SECRET);
    expect(env.local).toBe(false);
  });

  it("with PUBLIC_URL set, refuses to start without BETTER_AUTH_SECRET, as in production", () => {
    expect(() => readEnv({ PUBLIC_URL: "https://chess.example.com" })).toThrow("BETTER_AUTH_SECRET");
  });

  it("with PUBLIC_URL set, uses the configured secret and is not local, even without NODE_ENV", () => {
    const env = readEnv({ PUBLIC_URL: "https://chess.example.com", BETTER_AUTH_SECRET: SECRET });
    expect(env.authSecret).toBe(SECRET);
    expect(env.local).toBe(false);
  });

  it("with BETTER_AUTH_URL set, as a developer may, is still local", () => {
    expect(readEnv({ BETTER_AUTH_URL: "http://localhost:5173" }).local).toBe(true);
  });

  it("on a Vercel preview, starts without a secret but is not local", () => {
    const env = readEnv({ VERCEL: "1", VERCEL_ENV: "preview" });
    expect(env.local).toBe(false);
    expect(env.authSecret).toBe(readEnv({}).authSecret);
  });

  it("on Vercel, trusts the deployment and branch URLs, and prefers BETTER_AUTH_URL as the site", () => {
    const preview = readEnv({
      VERCEL: "1",
      VERCEL_URL: "app-abc.vercel.app",
      VERCEL_BRANCH_URL: "app-git-x.vercel.app",
    });
    expect(preview.publicUrl).toBe("https://app-abc.vercel.app");
    expect(new Set(preview.trustedOrigins)).toEqual(
      new Set(["https://app-abc.vercel.app", "https://app-git-x.vercel.app"]),
    );

    const configured = readEnv({
      VERCEL: "1",
      VERCEL_URL: "app-abc.vercel.app",
      BETTER_AUTH_URL: "https://chess.example.com",
    });
    expect(configured.publicUrl).toBe("https://chess.example.com");
    expect(new Set(configured.trustedOrigins)).toEqual(
      new Set(["https://chess.example.com", "https://app-abc.vercel.app"]),
    );
  });

  it("uses the fake LLM for FAKE_LLM=1 only when local", () => {
    expect(readEnv({ FAKE_LLM: "1" }).fakeLlm).toBe(true);
    expect(readEnv({}).fakeLlm).toBe(false);
    expect(readEnv({ FAKE_LLM: "1", NODE_ENV: "production", BETTER_AUTH_SECRET: SECRET }).fakeLlm).toBe(
      false,
    );
    expect(
      readEnv({ FAKE_LLM: "1", PUBLIC_URL: "https://chess.example.com", BETTER_AUTH_SECRET: SECRET }).fakeLlm,
    ).toBe(false);
    expect(readEnv({ FAKE_LLM: "1", VERCEL: "1", VERCEL_ENV: "preview" }).fakeLlm).toBe(false);
  });

  it("takes the site from PUBLIC_URL anywhere, trusting it, before Vercel's URL and after BETTER_AUTH_URL", () => {
    const hosted = readEnv({ PUBLIC_URL: "https://chess.example.com/", BETTER_AUTH_SECRET: SECRET });
    expect(hosted.publicUrl).toBe("https://chess.example.com");
    expect(hosted.trustedOrigins).toEqual(["https://chess.example.com"]);

    const onVercel = readEnv({
      VERCEL: "1",
      VERCEL_URL: "app-abc.vercel.app",
      PUBLIC_URL: "https://chess.example.com",
      BETTER_AUTH_SECRET: SECRET,
    });
    expect(onVercel.publicUrl).toBe("https://chess.example.com");
    expect(new Set(onVercel.trustedOrigins)).toEqual(
      new Set(["https://chess.example.com", "https://app-abc.vercel.app"]),
    );

    const auth = readEnv({
      PUBLIC_URL: "https://chess.example.com",
      BETTER_AUTH_SECRET: SECRET,
      BETTER_AUTH_URL: "https://auth.example.com",
    });
    expect(auth.publicUrl).toBe("https://auth.example.com");
    expect(new Set(auth.trustedOrigins)).toEqual(
      new Set(["https://auth.example.com", "https://chess.example.com"]),
    );
  });

  it("takes PUBLIC_URL only as an http or https URL, naming the variable otherwise", () => {
    expect(validateEnv({ PUBLIC_URL: "" })).toEqual([]);
    expect(readEnv({ PUBLIC_URL: "" }).publicUrl).toBeUndefined();
    for (const value of ["chess.example.com", "ftp://chess.example.com"])
      expect(validateEnv({ PUBLIC_URL: value })).toEqual([expect.stringContaining("PUBLIC_URL")]);
  });

  it("offers Google sign-in only when both the client id and secret are set", () => {
    expect(readEnv({ GOOGLE_CLIENT_ID: "id" }).google).toBeUndefined();
    expect(readEnv({ GOOGLE_CLIENT_SECRET: "secret" }).google).toBeUndefined();
    expect(readEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" }).google).toEqual({
      clientId: "id",
      clientSecret: "secret",
    });
  });

  it("reads the coached-games allowance as a whole number, unset when unset or empty", () => {
    const allowance = (value: string | undefined) =>
      readEnv({ FREE_COACHED_GAMES_PER_MONTH: value }).coachedGamesPerMonth;
    expect(allowance(undefined)).toBeUndefined();
    expect(allowance("")).toBeUndefined();
    expect(allowance("12")).toBe(12);
    expect(allowance("0")).toBe(0);
  });

  it("still starts with a bad allowance, on the default of 30, still set by the host (the build rejects it)", () => {
    for (const value of ["abc", "-1", "1.5", "1e2", " "]) {
      expect(readEnv({ FREE_COACHED_GAMES_PER_MONTH: value }).coachedGamesPerMonth).toBe(30);
    }
  });
});

describe("the sites games are fetched from", () => {
  it("are Lichess and Chess.com, unless the environment points elsewhere (tests, the smoke)", () => {
    expect(readEnv({})).toMatchObject({
      lichessApiUrl: "https://lichess.org",
      chesscomApiUrl: "https://api.chess.com",
    });
    const env = readEnv({
      LICHESS_API_URL: "http://127.0.0.1:4100",
      CHESSCOM_API_URL: "http://127.0.0.1:4101/",
    });
    expect(env).toMatchObject({
      lichessApiUrl: "http://127.0.0.1:4100",
      chesscomApiUrl: "http://127.0.0.1:4101",
    });
  });

  it("take only an http or https URL, naming the variable otherwise", () => {
    expect(validateEnv({ LICHESS_API_URL: "", CHESSCOM_API_URL: "https://api.chess.com" })).toEqual([]);
    for (const value of ["lichess.org", "ftp://lichess.org", "javascript:alert(1)"])
      expect(validateEnv({ LICHESS_API_URL: value, CHESSCOM_API_URL: value })).toEqual([
        expect.stringContaining("LICHESS_API_URL"),
        expect.stringContaining("CHESSCOM_API_URL"),
      ]);
  });
});

describe("validateEnv", () => {
  it("finds nothing wrong with an unset, empty or whole-number allowance", () => {
    expect(validateEnv({})).toEqual([]);
    for (const value of ["", "0", "12"]) {
      expect(validateEnv({ FREE_COACHED_GAMES_PER_MONTH: value })).toEqual([]);
    }
  });

  it("reports a DATABASE_DRIVER other than neon or postgres, and refuses to start on one", () => {
    expect(validateEnv({ DATABASE_DRIVER: "neon" })).toEqual([]);
    expect(validateEnv({ DATABASE_DRIVER: "postgres" })).toEqual([]);
    for (const value of ["mysql", "Neon", "pglite", " "]) {
      expect(validateEnv({ DATABASE_DRIVER: value })).toEqual([expect.stringContaining("DATABASE_DRIVER")]);
      expect(() => readEnv({ DATABASE_DRIVER: value })).toThrow("DATABASE_DRIVER");
    }
  });

  it("reports an allowance that is not a whole number of 0 or more, naming the variable", () => {
    for (const value of ["abc", "-1", "1.5", "1e2", " ", " 7 ", "0x10", "Infinity", "9".repeat(400)]) {
      expect(validateEnv({ FREE_COACHED_GAMES_PER_MONTH: value })).toEqual([
        expect.stringContaining("FREE_COACHED_GAMES_PER_MONTH"),
      ]);
    }
  });
});

describe("readDatabaseEnv", () => {
  it("reads the database settings in production without asking for BETTER_AUTH_SECRET", () => {
    expect(
      readDatabaseEnv({
        NODE_ENV: "production",
        DATABASE_URL: "postgres://user@db.invalid/chess",
        DATABASE_DRIVER: "neon",
        PGLITE_DIR: ".pglite",
      }),
    ).toEqual({
      databaseUrl: "postgres://user@db.invalid/chess",
      databaseDriver: "neon",
      pgliteDir: ".pglite",
    });
  });

  it("treats an empty DATABASE_DRIVER as unset", () => {
    expect(readDatabaseEnv({ DATABASE_DRIVER: "" }).databaseDriver).toBeUndefined();
  });

  it("refuses a DATABASE_DRIVER other than neon or postgres, naming the variable", () => {
    for (const value of ["mysql", "Neon", "pglite"])
      expect(() =>
        readDatabaseEnv({ DATABASE_URL: "postgres://user@db.invalid/chess", DATABASE_DRIVER: value }),
      ).toThrow("DATABASE_DRIVER");
  });
});

describe("the secret the instance's API key is encrypted with", () => {
  it("is LLM_SETTINGS_SECRET when set, else the auth secret", () => {
    expect(readEnv({ BETTER_AUTH_SECRET: SECRET }).llmSettingsSecret).toBe(SECRET);
    expect(
      readEnv({ BETTER_AUTH_SECRET: SECRET, LLM_SETTINGS_SECRET: "another-secret" }).llmSettingsSecret,
    ).toBe("another-secret");
  });
});
