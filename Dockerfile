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

FROM node:20-bookworm-slim AS base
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
RUN pnpm build

# ── runner: minimal runtime image ────────────────────────────────────────────
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3636 \
    HOSTNAME=0.0.0.0 \
    CURIO_USER_DIR=/home/node/.gh-curio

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

# Node 20 ships a global fetch, so no curl/wget needed in the slim image.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+ (process.env.PORT||3636) +'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
