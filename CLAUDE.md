# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

`gh-curio` — personal GitHub repo knowledge base. Multi-dimensional tags (5 fixed dimensions) + private Markdown notes per repo / per tag. Single-user, single-device, **no DB** — every entity is a `.md` file under `~/.gh-curio/` so the whole knowledge base is git-portable. LLM (Claude or GPT) auto-suggests tags on add. v1 is feature-complete; M14 (AI-rename + tag-editor integration) is the only remaining milestone.

If you need product context, read `README.md` first, then `docs/prd.md` (vision / scope) and `docs/tasks.md` (M*-T* backlog). For code-level architecture and decision anchors, `DEVELOPMENT.md` is the canonical reference — this file is the short, opinionated version.

## Commands

| Task | Command |
|---|---|
| Dev server (HMR, port 3636) | `pnpm dev` |
| Production build | `pnpm build` |
| Production server | `pnpm start` |
| Type check | `pnpm typecheck` |
| Lint (ESLint, next config) | `pnpm lint` / `pnpm lint:fix` |
| Format | `pnpm format` / `pnpm format:check` |
| Unit tests (one-shot, CI) | `pnpm test` |
| Unit tests (watch) | `pnpm test:watch` |
| Single test file | `pnpm test lib/__tests__/<name>.test.ts` |
| E2E (Playwright, port 3636) | `pnpm exec playwright test` |

CI (`.github/workflows/test.yml`) gates every PR with `pnpm typecheck && pnpm test && pnpm lint && pnpm audit --prod --audit-level=moderate`.

Toolchain: **Node ≥ 22** (Next 15.5.x build crashes on Node 20 — see Dockerfile header comment), **pnpm 9.x** (lockfile is `pnpm-lock.yaml`; do not use npm/yarn). Path alias `@/*` → repo root (`tsconfig.json`).

## Big-picture architecture

```
   Browser (Next.js 15 RSC + client components)
        │  read: direct import of lib/*
        │  write: Server Actions only  (server/actions/*)
        ▼
   lib/*  ── pure logic, no DB, runs in both runtimes
        │
        ├── repo-store / tag-store / taxonomy  →  $USER_ROOT/<entity>.md  (atomic write + file lock)
        ├── github  (Octokit, 7d on-disk cache in $USER_ROOT/.cache)
        ├── llm  (suggestTags → provider)  +  llm-provider (Anthropic / OpenAI abstraction)
        ├── fs-watcher (chokidar)  →  app/api/events (SSE)  →  router.refresh()
        └── frontmatter / path / lock / cache / taxonomy / llm-config / tracer / logger
```

Three things to internalize before changing anything:

1. **Reads are free; writes are gated.** RSC pages can `import` `lib/*` directly. All write paths (add / update / delete repo or tag, edit taxonomy) **must** go through a `server/actions/*` function — that boundary is where `LlmUserError` → friendly Chinese message mapping, `withFileLock`, and `atomicWrite` are enforced. Don't call `repo-store` / `tag-store` mutators directly from a route.

2. **Two roots, two fates.** `$ROOT` (project root, in git) holds `data/taxonomy.yml`, `data/config.json`, content templates. `$USER_ROOT` (default `~/.gh-curio`, env override `CURIO_USER_DIR`, **gitignored**) holds `repos/<owner>__<name>/{info.json,notes.md,readme.md}`, `tags/<dim>/<slug>.md`, `.locks/`, `.trash/`, `.cache/`. Tests use `setRoot(tmpdir)` (sets both) or `setUserRoot(tmpdir)`. Never write user data into `$ROOT`.

3. **Field ownership is a contract.** `repo-store.refreshMeta()` must **only** overwrite GitHub-sourced keys (`stars` / `forks` / `watchers` / `openIssues` / `language` / `languages` / `license` / `topics` / `readme` / `fetchedAt` / `pushedAt` / `createdAt` / `defaultBranch` / `sizeKB`); user-owned fields (`slug` / `url` / `title` / `description` / `tags` / `reviewStatus` / `priority` / `confidence` / `personalRating` / `relatedRepos` / `references` / `body`) and LLM-suggested fields (`llmSuggestedTags` / `llmNeedsReview`) must be preserved. When adding a GitHub field, update `RepoMeta`, `RepoFrontmatterSchema`, `GitHubSourcedKeys`, and `mergeGitHubMeta` together.

Tag dimensions are a closed set of 5 — `shape` / `modality` / `task` / `domain` / `industry` (`data/taxonomy.yml` + `lib/tag-types.ts` `Dimension` + `lib/frontmatter.ts` `TagBucketsSchema`, three places must stay in sync).

## Conventions to follow

- **Single responsibility per lib module.** Storage in `lib/*-store.ts`, external IO in `lib/github.ts` / `lib/scraper.ts` / `lib/llm*`, schema in `lib/frontmatter.ts` + `lib/ai-schemas.ts`, UI bridges in `lib/repo-filter.ts` / `lib/debounce.ts`.
- **Cross-platform pure-Node tests.** Vitest defaults to node env; opt into jsdom only when needed with `// @vitest-environment jsdom` at the top of the file. Each test file uses its own tmpdir; never touch the real `~/.gh-curio`. Mock `lib/llm-provider` (and HTTP) rather than making real network calls.
- **Server-only code must not leak into client bundles.** `lib/llm-status.ts` exists because `lib/llm.ts:isLlmEnabled()` reads env + filesystem and cannot be imported from a client component — the client twin only reads `NEXT_PUBLIC_LLM_ENABLED` (which `next.config.mjs` derives from `ANTHROPIC_API_KEY` at build time). If you need another piece of "is feature X available" logic, follow that two-implementation pattern.
- **Server Actions map errors to user-visible messages.** Throw `LlmUserError` (or wrap upstream errors) so `lib/friendly-error.ts` can render Chinese copy. Raw SDK errors from Anthropic / Octokit / scraper must not reach the UI. `lib/log-sanitizer.ts` scrubs tokens / API keys out of structured logs (`ghp_*`, `sk-*`, `Authorization`, `api_key`, `token`, etc.).
- **Commit messages** are `<type>(<scope>): <subject>` where `scope` is the M*-T* topic (e.g. `fix(M2-T1)`, `feat(M14-T2)`). PR titles follow the same shape. Claude-generated commits must add `Co-Authored-By: Claude <noreply@anthropic.com>` as a second `-m` arg. **Do not** commit without confirming with the user first (see global memory `git-requires-confirmation`).
- **Admin / write actions.** Pages default to `uiVisibility` ("read-only" mode that hides destructive buttons). The `/admin` route is gated by `middleware.ts` using an HMAC-signed httpOnly cookie (`lib/admin-auth.ts`); the token source is `CURIO_ADMIN_TOKEN` (single shared password, generate with `openssl rand -hex 32`). Without it `/admin/login` refuses everything — there is no recovery path other than editing `.env`.

## Where to look first when…

| You need to… | Start here |
|---|---|
| Add a new write path | `server/actions/<scope>.ts` (template: `repos.ts`), then the matching `lib/*-store.ts` |
| Add a new GitHub field | `lib/github.ts` (`RepoMeta`) → `lib/frontmatter.ts` (`RepoFrontmatterSchema`) → `lib/repo-store.ts` (`GitHubSourcedKeys` + `mergeGitHubMeta`) |
| Add a new LLM provider | `lib/llm-provider.ts` (`LlmProvider` impl + `getProvider` switch + `CURIO_LLM_MODEL` prefix) |
| Add a new tag dimension | `data/taxonomy.yml` + `lib/tag-types.ts` (`Dimension`) + `lib/frontmatter.ts` (`TagBucketsSchema`) + UI in `components/tag-*` |
| Change the data model | `lib/frontmatter.ts` first (Zod schema), then `lib/repo-store.ts` (merge logic), then add a migration step in `docs/tasks.md` |
| Understand LLM logging / observability | `lib/logger.ts` (pino) + `lib/tracer.ts` (W3C trace-context) — every line on stderr is JSON; `CURIO_LLM_LOG=silent` silences per-call lines |
| Reset user data for a clean test | `CURIO_USER_DIR=/tmp/foo pnpm dev`, or `rm -rf ~/.gh-curio` (warns: drops everything) |

## Gotchas

- `lib/repo-store.ts` is ~1400 lines and the load-bearing file for almost every flow — read it before "simplifying."
- `next.config.mjs` deliberately **disables** ESLint during `next build` (lint runs as a separate CI step) so PRs aren't blocked by pre-existing `no-explicit-any` debt in tests. Don't re-enable it without sweeping that debt first.
- The file-storage layout was reshaped at M11-T1 to per-repo directories with three files (`info.json` / `notes.md` / `readme.md`); old single-file `repos/<owner>__<name>.md` paths are still readable through a lazy migration. New code should target the directory layout.
- `ANTHROPIC_AUTH_TOKEN` is accepted as an alias for `ANTHROPIC_API_KEY` (auto-loaded from `~/.claude/settings.json`); `BUB_MODEL` is a legacy alias for `CURIO_LLM_MODEL` — keep both backward-compatible.
- `FallbackLlmProvider` only retries on transient errors (HTTP 5xx / 429 / `ECONNRESET` / `ETIMEDOUT` / `fetch failed`). Auth (401/403), context-length (413), and parse failures surface immediately — don't paper over them.