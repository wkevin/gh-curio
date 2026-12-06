/** @type {import('next').NextConfig} */
// Mirror of `lib/llm-config.ts:loadClaudeSettings()` — read the `env` block
// from `~/.claude/settings.json` so `NEXT_PUBLIC_LLM_ENABLED` reflects the
// same auto-discovery surface the server's `providerHasKey()` checks at
// runtime. Inlined here because `next.config.mjs` is loaded before any user
// module and importing `@/lib/llm-config` would drag in process.env merge
// side effects + the codex TOML parser at build time. Keep the path and the
// env-key names in sync with `lib/llm-config.ts`.
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function readClaudeSettingsEnv() {
  try {
    const p = join(homedir(), '.claude', 'settings.json');
    if (!existsSync(p)) return {};
    const raw = JSON.parse(readFileSync(p, 'utf-8'));
    return (raw && typeof raw === 'object' && raw.env) || {};
  } catch {
    return {};
  }
}

const _claudeEnv = readClaudeSettingsEnv();

/**
 * Resolve the client-visible "LLM is configured" flag.
 *
 * Precedence:
 *   1. An explicit `NEXT_PUBLIC_LLM_ENABLED` ('true' / 'false') wins. This
 *      is how the Docker image bakes the flag in: the build context excludes
 *      `.env` (see `.dockerignore`), so the key-based auto-detection below
 *      can never see `ANTHROPIC_API_KEY` during `next build` and would
 *      bake the flag as `false`. The deployer passes
 *      `--build-arg NEXT_PUBLIC_LLM_ENABLED=true`.
 *   2. Otherwise auto-detect from the key names.
 */
function resolveLlmEnabledFlag() {
  const explicit = process.env.NEXT_PUBLIC_LLM_ENABLED;
  if (explicit === 'true' || explicit === 'false') return explicit;
  return process.env.ANTHROPIC_API_KEY ||
    process.env.ANTHROPIC_AUTH_TOKEN ||
    _claudeEnv.ANTHROPIC_API_KEY ||
    _claudeEnv.ANTHROPIC_AUTH_TOKEN
    ? 'true'
    : 'false';
}

const nextConfig = {
  // IF-08-05 — emit a self-contained server bundle (`.next/standalone`) so the
  // Docker `runner` stage can ship just that + static assets in a < 200MB
  // image (no full node_modules copy). Harmless for `next start` too.
  output: 'standalone',
  // Server Actions are enabled by default in Next 15; reserved block for future tuning.
  experimental: {},
  // Trace .md content + taxonomy.yml + versioned system prompts into the
  // server bundle. `lib/prompts/system.v1.md` is read at runtime by
  // `getSystemPrompt()` (see `lib/prompts/index.ts`) — without this trace,
  // the standalone build wouldn't ship the prompt file and the LLM tagger
  // would fail with ENOENT at the first call.
  outputFileTracingIncludes: {
    '/': ['./content/**/*', './data/**/*', './lib/prompts/**/*'],
  },
  // Expose whether the LLM is configured to client bundles so the UI can
  // decide whether to show the "Suggest with AI" affordances. The actual
  // API key is NEVER exposed to the client.
  //
  // Both `ANTHROPIC_AUTH_TOKEN` (the newer name, used by ~/.claude/settings.json
  // and most proxies) and `ANTHROPIC_API_KEY` (the legacy name) are accepted —
  // must stay in sync with `lib/llm.ts:providerHasKey()` so the client banner
  // doesn't say "LLM disabled" when only the alias is set.
  env: {
    NEXT_PUBLIC_LLM_ENABLED: resolveLlmEnabledFlag(),
  },
  // Don't fail `next build` on ESLint errors. Lint still runs as a separate
  // step in `.github/workflows/test.yml` so PRs are gated; local builds just
  // shouldn't block on warnings from M2-M10 features that ship with pre-existing
  // lint debt (mostly `no-explicit-any` in test fixtures + `no-html-link-for-pages`
  // in freshly added components). Re-enable once that debt is cleared.
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
