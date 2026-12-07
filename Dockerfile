# The self-hosted Chess Teacher (D12): one Node process serving the landing page, the app and
# the API. Build: docker build -t chess-teacher .
# Run:   docker run -p 8787:8787 -v chess-teacher-data:/data \
#          -e BETTER_AUTH_SECRET=... -e BETTER_AUTH_URL=http://localhost:8787 chess-teacher
# With no DATABASE_URL the games are kept in an embedded Postgres in the /data volume.

# Node 22: the version CI and the Vercel function run.
FROM node:22-bookworm-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /src
# The manifests first, so the install layer is reused until a dependency changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/board/package.json packages/board/
COPY packages/contract/package.json packages/contract/
COPY packages/core/package.json packages/core/
COPY packages/engine/package.json packages/engine/
COPY packages/lesson-text/package.json packages/lesson-text/
COPY packages/pack/package.json packages/pack/
COPY tools/sim/package.json tools/sim/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build:node

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=8787 \
    PGLITE_DIR=/data/pglite
WORKDIR /app
COPY --from=build --chown=root:root /src/dist-node ./
# The database lives in the volume, owned by the user the server runs as; the code stays read-only to it.
# A named volume starts as a copy of this folder, so it is the node user's (uid 1000). A bind mount
# (-v /host/path:/data) keeps the host folder's owner instead: make it writable by uid 1000, or
# the server can't create its database there.
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.mjs"]
