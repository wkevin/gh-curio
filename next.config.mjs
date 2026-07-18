/** @type {import('next').NextConfig} */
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
    NEXT_PUBLIC_LLM_ENABLED:
      process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN
        ? 'true'
        : 'false',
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
