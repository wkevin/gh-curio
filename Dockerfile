# syntax=docker/dockerfile:1

# ─────────────────────────────────────────────────────────────────────────────
# IF-08-05 — official Docker image for gh-curio.
#
# Multi-stage build: deps → builder → runner. The runner ships only the
# Next.js standalone output (`.next/standalone`) + static assets, so the final
# image stays small (< 200MB) and contains no build toolchain.
#
# Data ($USER_ROOT) lives on a mounted volume (see docker-compose.yml), NOT in
# the image, so it persists across container rebuilds / restarts.
# ─────────────────────────────────────────────────────────────────────────────

# Node 22+ is required for `worker_threads.markAsUncloneable` — Next 15.5.x's
# bundled @edge-runtime/primitives/load.js does
#   `webidl.util.markAsUncloneable = markAsUncloneable`
# (no `|| (() => {})` fallback) and crashes during "Collecting page data"
# on Node 20 with `TypeError: e.util.markAsUncloneable is not a function`.
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH="/pnpm:$PATH"
RUN corepack enable

# ── deps: install with a cached pnpm store ───────────────────────────────────
FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ── builder: compile the Next.js standalone bundle ───────────────────────────
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1

# Client-visible "LLM is configured" flag. Next.js inlines NEXT_PUBLIC_* at
# BUILD time, and this build context excludes `.env` (see .dockerignore) —
# so `next.config.mjs` cannot auto-detect ANTHROPIC_API_KEY here and would
# bake the flag as `false`, leaving the UI claiming the LLM is disabled
# even though the runtime key works. Pure boolean; the key never enters the image.
#
# Deployers opt in with `--build-arg NEXT_PUBLIC_LLM_ENABLED=true`
# (docker-compose.yml does this for the gh-curio service).
ARG NEXT_PUBLIC_LLM_ENABLED=false
ENV NEXT_PUBLIC_LLM_ENABLED=$NEXT_PUBLIC_LLM_ENABLED

RUN pnpm build

# ── runner: minimal runtime image ────────────────────────────────────────────
FROM base AS runner
WORKDIR /app

# Production port. Defaults to 3636 (matches the dev server). Override at
# build time with `--build-arg PORT=80`, or at run time via the `PORT` env
# in docker-compose.yml / `docker run -e PORT=...`.
# The runner image also grants `node` `cap_net_bind_service` (see below),
# so a non-root process can still bind port 80 if you choose to remap.
ARG PORT=3636
# Same flag as the builder stage, carried into the runtime image. The client
# bundle has it inlined already; this copy is what the SERVER reads when it
# renders the client component during SSR — without it the server-rendered
# HTML would say "LLM disabled" and then flip on hydration.
ARG NEXT_PUBLIC_LLM_ENABLED=false
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    CURIO_USER_DIR=/home/node/.gh-curio \
    PORT=$PORT \
    NEXT_PUBLIC_LLM_ENABLED=$NEXT_PUBLIC_LLM_ENABLED \
    # Bind dual-stack (IPv4 + IPv6). Two reasons:
    #   1) Docker publishes both `0.0.0.0:80` AND `[::]:80`, so the
    #      container should accept either family from the outside.
    #   2) `server.address()` then reports `::` instead of `0.0.0.0`,
    #      which lets Next.js compute `appUrl = http://[::1]:${PORT}`
    #      (see `next/dist/server/lib/start-server.js`). Without this,
    #      HOSTNAME=0.0.0.0 makes Next.js fall back to
    #      `appUrl = http://localhost:${PORT}` — and `getaddrinfo("localhost")`
    #      on Debian resolves to `::1` first, so self-fetch (Server
    #      Actions / RSC) hits `::1:80` which isn't bound and dies with
    #      `channel N: open failed: connect failed: Connection refused`.
    HOSTNAME=::

# Allow the unprivileged `node` user to bind low ports (< 1024) by giving
# the node binary `cap_net_bind_service`. Done at image build time so the
# capability is encoded in the file's xattrs and survives `USER node` —
# no need to run as root at runtime. `libcap2-bin` is purged afterwards
# to keep the runner image slim.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libcap2-bin \
    && setcap cap_net_bind_service=+ep /usr/local/bin/node \
    && apt-get purge -y --auto-remove libcap2-bin \
    && rm -rf /var/lib/apt/lists/*

# The standalone output already contains a pruned node_modules + the traced
# content/ + data/ + prompt files (see `outputFileTracingIncludes` in
# next.config.mjs). Static assets and public/ are copied alongside.
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# The volume mount point must be writable by the unprivileged `node` user.
RUN mkdir -p /home/node/.gh-curio && chown -R node:node /home/node/.gh-curio /app
USER node

EXPOSE 3636

# Node 22 ships a global fetch, so no curl/wget needed in the slim image.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+ (process.env.PORT||3636) +'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
