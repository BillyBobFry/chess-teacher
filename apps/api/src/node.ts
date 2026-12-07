/**
 * Self-hosted entry point (D12), bundled by scripts/build-node.mjs into dist-node/server.mjs,
 * next to the built site (static/) and the migrations (drizzle/). Migrates on start unless
 * MIGRATE=0. With no DATABASE_URL it uses an embedded Postgres in PGLITE_DIR.
 */

// Production unless told otherwise (see nodeServerOptions), set before the server's modules
// load so the libraries that read NODE_ENV see it too.
process.env.NODE_ENV ||= "production";
const { nodeServerOptions, startNodeServer } = await import("./node-server.ts");

// A long-running server reads its environment once, here, so a bad value stops it starting.
const result = nodeServerOptions(process.env, import.meta.dirname);
if (!result.ok) {
  console.error(`Bad environment variables:\n${result.problems.map((p) => `  ${p}`).join("\n")}`);
  process.exit(1);
}

const server = await startNodeServer(result.options);
console.log(`Listening on port ${server.port}`);
console.log(
  `  database: ${server.env.databaseUrl ? "DATABASE_URL" : `embedded Postgres in ${server.env.pgliteDir ?? "memory"}`}`,
);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    console.log(`${signal}: shutting down`);
    server.close().then(
      () => process.exit(0),
      (err: unknown) => {
        console.error(err);
        process.exit(1);
      },
    );
  });
}
