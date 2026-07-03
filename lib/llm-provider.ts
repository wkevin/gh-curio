/**
 * Provider abstraction for LLM calls.
 *
 * The app supports multiple LLM vendors (Anthropic, OpenAI, ...). This module
 * hides vendor-specific plumbing (proxy setup, structured-output encoding,
 * prompt caching, usage normalization) behind a single `LlmProvider`
 * interface so the rest of the codebase can stay vendor-agnostic.
 *
 * ## Routing
 *
 * A model string MAY carry a `vendor:` prefix to pick the provider:
 *
 *   - `anthropic:claude-haiku-4-5`  → `AnthropicProvider`
 *   - `openai:gpt-4o-mini`           → `OpenAiProvider`
 *   - `claude-haiku-4-5`             → `AnthropicProvider` (default)
 *
 * Anything else throws. This keeps the routing decision in one place — the
 * caller only passes the model string it already gets from
 * `process.env.CURIO_LLM_MODEL` (or a hard-coded default).
 *
 * ## Structured outputs
 *
 * Both providers take a JSON Schema and a `cacheControl` flag. The wrapper
 * translates both into the vendor-specific shape:
 *
 *   - Anthropic: `output_config.format` + `cache_control: { type: 'ephemeral' }`
 *     on the system block (prompt caching).
 *   - OpenAI:    `response_format = { type: 'json_schema', json_schema: { ... } }`.
 *     No prompt-cache control (OpenAI's caching is automatic for prompts > 1024
 *     tokens; we just report `cached_tokens` from the usage payload if present).
 *
 * ## Usage reporting
 *
 * Both providers normalize their usage payload to:
 *
 *   { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }
 *
 * For OpenAI the cache fields are 0 (the SDK doesn't surface them at the
 * `chat.completions` level for this use case).
 */

import Anthropic from '@anthropic-ai/sdk';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import OpenAI from 'openai';
import { getCodexProvider, getCodexProviderKey, listCodexProviders } from './llm-config';
import { childLogger } from './logger';
import { withSpan } from './tracer';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Public interface                                                          */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Options for a single LLM call.
 *
 * `system` is the full system prompt (taxonomy + rules). The provider may
 * apply a cache-control marker to it; we don't fragment it here.
 *
 * `jsonSchema` is a JSON Schema object describing the expected response shape.
 * The provider is responsible for translating it into its vendor-specific
 * "structured outputs" envelope.
 */
export interface StructuredCallOptions {
  model: string;
  system: string;
  user: string;
  maxTokens?: number;
  /**
   * JSON Schema describing the expected response object. Providers turn this
   * into `output_config.format` (Anthropic) or `response_format.json_schema`
   * (OpenAI).
   */
  jsonSchema: Record<string, unknown>;
  /**
   * When true, the provider should mark the system prompt as cacheable
   * (Anthropic: `cache_control: { type: 'ephemeral' }`). OpenAI ignores this
   * — its caching is automatic and has no per-call toggle.
   */
  cacheControl?: boolean;
}

/** Normalized token usage across vendors. */
export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface StructuredCallResult {
  text: string;
  usage: LlmUsage;
}

export interface LlmProvider {
  /** Human-readable name for logs / errors. */
  readonly name: string;
  structuredCall(opts: StructuredCallOptions): Promise<StructuredCallResult>;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Proxy helpers (shared by both providers)                                  */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Read the first proxy URL we recognize from env, or null if none. Mirrors
 * the helper in `lib/github.ts` so both code paths honour the same env vars.
 */
export function pickProxyUrl(): string | null {
  return (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    null
  );
}

/**
 * Build an undici-routed `fetch` that respects the standard proxy env vars.
 * Used to wrap vendor SDKs that accept a `fetch` option.
 */
function buildProxiedFetch(proxyUrl: string): typeof undiciFetch {
  const dispatcher = new ProxyAgent({ uri: proxyUrl });
  return ((url: Parameters<typeof undiciFetch>[0], init: Parameters<typeof undiciFetch>[1] = {}) =>
    undiciFetch(url, { ...(init as object), dispatcher } as never)) as unknown as typeof undiciFetch;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Anthropic provider                                                        */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Routes a call through the Anthropic Messages API.
 *
 * - Uses `output_config.format` for structured outputs (closed-vocabulary
 *   slugs come from the schema's `enum`s).
 * - Marks the system prompt with `cache_control: { type: 'ephemeral' }` when
 *   `cacheControl: true`. The taxonomy is the stable prefix so the cache hit
 *   rate is high; reads cost 0.10x input tokens.
 * - `maxRetries: 5` handles 429/5xx with exponential backoff.
 */
export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';
  private client: Anthropic | null = null;

  /**
   * Returns the singleton client, or null when no API key is configured.
   * Callers should treat null-client as "LLM disabled".
   *
   * API key resolution order:
   *   1. ANTHROPIC_AUTH_TOKEN  (matches the convention in ~/.claude/settings.json)
   *   2. ANTHROPIC_API_KEY     (the more common name)
   *
   * Optional `ANTHROPIC_BASE_URL` (also from ~/.claude/settings.json) is
   * forwarded as the SDK's baseURL so users with a private gateway / proxy
   * don't need to fork the code.
   */
  getClient(): Anthropic | null {
    const apiKey = process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return null;
    if (!this.client) {
      const opts: ConstructorParameters<typeof Anthropic>[0] = {
        apiKey,
        maxRetries: 5,
      };
      if (process.env.ANTHROPIC_BASE_URL) {
        opts.baseURL = process.env.ANTHROPIC_BASE_URL;
      }
      const proxyUrl = pickProxyUrl();
      if (proxyUrl) {
        // The Anthropic SDK's `Fetch` type is a bit stricter than undici's.
        // Cast through `unknown` so the two slightly different RequestInfo
        // shapes (Request.duplex property) don't cause a type error.
        opts.fetch = buildProxiedFetch(proxyUrl) as unknown as typeof opts.fetch;
      }
      this.client = new Anthropic(opts);
    }
    return this.client;
  }

  async structuredCall(opts: StructuredCallOptions): Promise<StructuredCallResult> {
    const client = this.getClient();
    if (!client) {
      throw new Error('AnthropicProvider: ANTHROPIC_API_KEY is not set');
    }
    // Cast the params object to `any` because the SDK's TypeScript types
    // for `output_config.format` and `cache_control` on system blocks
    // haven't caught up with the runtime; the API accepts both as-is.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await client.messages.create({
      model: opts.model,
      max_tokens: opts.maxTokens ?? 1024,
      system: [
        {
          type: 'text',
          text: opts.system,
          ...(opts.cacheControl ? { cache_control: { type: 'ephemeral' } } : {}),
        },
      ],
      messages: [{ role: 'user', content: opts.user }],
      output_config: { format: opts.jsonSchema },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const text = res.content
      .map((block) => ('text' in block ? block.text : ''))
      .join('')
      .trim();

    // Anthropic usage: input_tokens / output_tokens are the baseline.
    // cache_creation_input_tokens = tokens written to cache on this call.
    // cache_read_input_tokens      = tokens read back from cache.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const u = (res.usage ?? {}) as any;
    return {
      text,
      usage: {
        inputTokens: u.input_tokens ?? 0,
        outputTokens: u.output_tokens ?? 0,
        cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
        cacheReadTokens: u.cache_read_input_tokens ?? 0,
      },
    };
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  OpenAI provider                                                           */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Routes a call through the OpenAI Chat Completions API.
 *
 * - Uses `response_format: { type: 'json_schema', json_schema: { ... } }`
 *   for structured outputs. OpenAI's strict-schema mode requires a `name`
 *   and `strict: true`; we synthesize a stable name from the schema's `title`
 *   (or fall back to `gallay_response`).
 * - `cacheControl` is accepted for API symmetry with `AnthropicProvider` but
 *   is ignored — OpenAI's automatic prompt caching has no per-call toggle.
 * - `cached_tokens` is not reliably surfaced by the SDK on chat.completions,
 *   so we report 0 for the cache fields.
 *
 * Endpoint resolution:
 *   1. The `codexProvider` arg passed by `getProvider()` when the user writes
 *      `CURIO_LLM_MODEL=openai:<provider>:<model>`. Looked up in
 *      `~/.codex/config.toml` — gives us `base_url` + the API key from the
 *      provider's `env_key`.
 *   2. `OPENAI_BASE_URL` env var (manually set, or derived from the codex
 *      file's first provider when `getProvider()` couldn't identify a
 *      specific provider).
 *   3. SDK default (https://api.openai.com/v1).
 *
 * API key resolution:
 *   1. The codex provider's `env_key` (e.g. `ZTE_API_KEY`).
 *   2. `OPENAI_API_KEY` env var.
 */
export class OpenAiProvider implements LlmProvider {
  readonly name = 'openai';
  private client: OpenAI | null = null;
  private readonly codexProviderName: string | null;

  constructor(opts: { codexProvider?: string } = {}) {
    this.codexProviderName = opts.codexProvider ?? null;
  }

  getClient(): OpenAI | null {
    let apiKey: string | undefined = process.env.OPENAI_API_KEY;
    let baseURL: string | undefined = process.env.OPENAI_BASE_URL;

    // If constructed with a codex provider name, prefer that endpoint's
    // base_url + env_key over the loose env vars. The codex file is the
    // single source of truth for which vendor / URL to hit.
    if (this.codexProviderName) {
      const codex = getCodexProvider(this.codexProviderName);
      if (codex) {
        baseURL = codex.base_url;
        const codexKey = getCodexProviderKey(codex);
        if (codexKey) apiKey = codexKey;
      } else {
        const known = listCodexProviders();
        throw new Error(
          `OpenAiProvider: codex provider "${this.codexProviderName}" not found in ~/.codex/config.toml ` +
            `(known: ${known.join(', ') || '<none>'}). Either fix the model string or remove the codex:<name>:`,
        );
      }
    }

    if (!apiKey) return null;
    if (!this.client) {
      const opts: ConstructorParameters<typeof OpenAI>[0] = {
        apiKey,
        maxRetries: 5,
      };
      // OPENAI_BASE_URL is supported by the SDK directly, so we set it before
      // proxy overrides.
      if (baseURL) {
        opts.baseURL = baseURL;
      }
      const proxyUrl = pickProxyUrl();
      if (proxyUrl) {
        // The OpenAI SDK (4.x) is built on node-fetch + node's http/https
        // agents, which do NOT auto-detect HTTPS_PROXY/HTTP_PROXY. We override
        // `opts.fetch` with an undici-fetch wired to a ProxyAgent dispatcher,
        // so all requests route through the proxy. Same trick as
        // `AnthropicProvider` above — kept symmetric.
        opts.fetch = buildProxiedFetch(proxyUrl) as unknown as typeof opts.fetch;
      }
      this.client = new OpenAI(opts);
    }
    return this.client;
  }

  async structuredCall(opts: StructuredCallOptions): Promise<StructuredCallResult> {
    const client = this.getClient();
    if (!client) {
      throw new Error('OpenAiProvider: OPENAI_API_KEY is not set');
    }
    const schemaName =
      (typeof opts.jsonSchema.title === 'string' && opts.jsonSchema.title) ||
      'gallay_response';

    const res = await client.chat.completions.create({
      model: opts.model,
      max_tokens: opts.maxTokens ?? 1024,
      messages: [
        { role: 'system', content: opts.system },
        { role: 'user', content: opts.user },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: schemaName.slice(0, 64),
          schema: opts.jsonSchema,
          strict: true,
        },
      },
    });

    const text = (res.choices?.[0]?.message?.content ?? '').trim();
    // OpenAI's chat.completions usage:
    //   prompt_tokens     = total input
    //   completion_tokens = output
    //   prompt_tokens_details.cached_tokens = cache reads (when present)
    // The SDK doesn't surface cache *writes* per call, so we report 0 there.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const u: any = res.usage ?? {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const details: any = u.prompt_tokens_details ?? {};
    return {
      text,
      usage: {
        inputTokens: u.prompt_tokens ?? 0,
        outputTokens: u.completion_tokens ?? 0,
        cacheReadTokens: details.cached_tokens ?? 0,
        cacheWriteTokens: 0,
      },
    };
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Fallback wrapper                                                          */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Default model used when the primary provider fails on a transient error and
 * `CURIO_FALLBACK_MODEL` is unset. Keeping this as `openai:` so a default
 * Anthropic-primary deployment gets a different vendor on fallback (rather
 * than just a different Anthropic model).
 */
export const DEFAULT_FALLBACK_MODEL = 'openai:gpt-4o-mini';

/**
 * Wrap two providers so the wrapper tries `primary` first, and if the call
 * fails with a *transient* error (network / rate limit / 5xx — see
 * `isTransient()`), the wrapper retries once on `fallback`. Non-transient
 * errors (auth, context too long, invalid response — i.e. user-config or
 * data-shape problems) bubble up immediately so we don't paper over real
 * issues with a quiet retry on a different model.
 *
 * The wrapper keeps the `LlmProvider` interface (`name` + `structuredCall`)
 * so callers stay vendor-agnostic and don't need to know they're going
 * through a fallback path. `name` reports the *primary* so logs read the
 * same as before.
 */
export class FallbackLlmProvider implements LlmProvider {
  readonly name: string;

  constructor(
    private readonly primary: LlmProvider,
    private readonly fallback: LlmProvider,
    private readonly primaryName: string,
    private readonly fallbackName: string,
  ) {
    this.name = primaryName;
  }

  async structuredCall(opts: StructuredCallOptions): Promise<StructuredCallResult> {
    // Wrap each fallback-wrapper invocation in its own span so ELK /
    // Datadog can distinguish "primary succeeded" vs "primary failed,
    // fallback succeeded" — the latter produces two child spans under the
    // parent's trace.
    return withSpan(
      {
        name: 'llm.fallback',
        attributes: {
          'llm.primary': this.primaryName,
          'llm.fallback': this.fallbackName,
          'llm.model': opts.model,
        },
      },
      async () => {
        try {
          return await this.primary.structuredCall(opts);
        } catch (err) {
          if (!isTransient(err)) throw err;
          // Surface the primary's failure in logs (don't lose it). The fallback
          // call will either succeed or throw its own error — we let the caller
          // see that one cleanly.
          logFallbackTriggered(this.primaryName, err);
          return await this.fallback.structuredCall(opts);
        }
      },
    );
  }
}

/**
 * Decide whether an error thrown by a provider's `structuredCall()` is the
 * kind of failure that justifies a fallback retry on a different vendor.
 *
 * Transient (retry on fallback):
 *   - HTTP 5xx        — provider outage / internal error
 *   - HTTP 429        — rate-limited (a different vendor's quota is fresh)
 *   - `ECONNRESET`,
 *     `ETIMEDOUT`,
 *     `fetch failed`  — transport failures the next provider may dodge
 *
 * NOT transient (let the error bubble up so the caller sees the real cause):
 *   - `auth`             (401/403)        — wrong key, wrong model access
 *   - `context_too_long` (413 / `context_length_exceeded`) — wrong model for prompt
 *   - `invalid_response` (parse failure)  — bug / schema mismatch, not transient
 */
export function isTransient(err: unknown): boolean {
  const e = err as {
    status?: number;
    code?: string;
    error?: { code?: string; type?: string };
    message?: string;
  };
  const status = typeof e?.status === 'number' ? e.status : undefined;
  const code = e?.code ?? e?.error?.code;
  const lowerMsg = (e?.message ?? '').toLowerCase();

  if (typeof status === 'number') {
    if (status >= 500) return true;
    if (status === 429) return true;
  }
  if (code === 'ECONNRESET' || code === 'ETIMEDOUT') return true;
  if (lowerMsg.includes('fetch failed')) return true;
  return false;
}

/**
 * Module-scoped pino child logger for provider events (fallback triggers,
 * structured-call telemetry). Tagged `module: llm-provider` so a log
 * filter can isolate vendor-routing chatter from `module: llm` (which is
 * the higher-level call site).
 */
const providerLog = childLogger('llm-provider');

/**
 * Emit one structured log line per fallback trigger. Backed by pino via
 * `lib/logger.ts`, so:
 *  - the line is one JSON object on stderr (ELK / Datadog parse directly);
 *  - the active trace_id / span_id (set by `withSpan`) are attached;
 *  - credential scrubbing runs over every string field.
 *
 * Respects `CURIO_LLM_LOG=silent` for parity with `logLlmCall` in
 * `lib/llm.ts`. The legacy `ts` field name is preserved so log scrapers
 * that grep for `ts` keep working.
 */
function logFallbackTriggered(primaryName: string, err: unknown): void {
  if (process.env.CURIO_LLM_LOG === 'silent') return;
  const e = err as { status?: number; code?: string; message?: string };
  const errorText = e?.message
    ? `primary failed: ${e.message}${typeof e.status === 'number' ? ` (status=${e.status})` : ''}${
        e.code ? ` (code=${e.code})` : ''
      }`
    : String(err);
  providerLog.info(
    {
      ts: new Date().toISOString(),
      provider: primaryName,
      status: 'fallback-triggered',
      error: errorText,
    },
    'llm.fallback_triggered',
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Factory                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Module-level provider cache, attached to `globalThis` so it survives
 * `next dev` HMR module reloads.
 *
 * Why this matters: in `next dev`, server modules are re-evaluated when the
 * developer edits `lib/llm-provider.ts` (or anything it transitively
 * imports). If `getProvider()` created a fresh `AnthropicProvider` /
 * `OpenAiProvider` on every call, the OLD provider instance — already
 * holding a connected SDK client from before the edit — would keep being
 * referenced by code that imported the OLD `getProvider` and the new code
 * would see a new provider with no client. That split state is the source
 * of the "改了代码怎么旧行为还在跑" confusion.
 *
 * The fix: one shared cache on `globalThis`, keyed by the model string. On
 * HMR we register a `module.hot.dispose()` hook that clears the cache, so
 * the next `getProvider()` call rebuilds the providers from the freshly-
 * edited module. The HMR hook is a no-op in production builds (where
 * webpack doesn't expose `module.hot`).
 *
 * We also expose `__resetLlmProviderCache()` so tests can force a clean
 * slate without depending on the HMR runtime.
 */
interface ProviderGlobalCache {
  __curioLlmProviders?: Map<string, LlmProvider>;
}
const providerG = globalThis as unknown as ProviderGlobalCache;

function getProviderCache(): Map<string, LlmProvider> {
  if (!providerG.__curioLlmProviders) {
    providerG.__curioLlmProviders = new Map();
  }
  return providerG.__curioLlmProviders;
}

/**
 * Drop every cached provider. The next `getProvider()` call rebuilds the
 * SDK clients from current env. Tests call this between cases; the HMR
 * hook calls it on module dispose.
 */
export function __resetLlmProviderCache(): void {
  providerG.__curioLlmProviders?.clear();
}

// HMR integration: when webpack/turbopack reloads this module in `next dev`,
// drop the stale provider cache so the new code's `getProvider()` rebuilds
// fresh SDK clients (which pick up the new `process.env` / proxy / etc.).
// No-op in production where `module.hot` is undefined.
// Use a typed check via `globalThis`-style property access to keep the
// `import.meta`-vs-`module`-vs-CJS paths compatible with Next.js' bundler.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const hot = (typeof (globalThis as any).module !== 'undefined' ? (globalThis as any).module?.hot : undefined) as
  | { dispose: (cb: () => void) => void }
  | undefined;
if (hot) {
  hot.dispose(() => {
    __resetLlmProviderCache();
  });
}

/**
 * Pick a provider for a given model string. The model string may carry a
 * `vendor:` prefix to pick the provider, and for OpenAI an additional
 * `<provider>:` to pick a specific `~/.codex/config.toml` entry:
 *
 *   getProvider('anthropic:claude-haiku-4-5')           → AnthropicProvider
 *   getProvider('openai:gpt-4o-mini')                   → OpenAiProvider (first codex provider / OPENAI_BASE_URL)
 *   getProvider('openai:zte:gpt-4o-mini')               → OpenAiProvider (named codex provider `zte`)
 *   getProvider('claude-haiku-4-5')                     → AnthropicProvider (default)
 *
 * Throws on any other prefix / shape, or on `openai:<unknown>:<model>` when
 * `<unknown>` is not in `~/.codex/config.toml`.
 *
 * ## Fallback wrapping
 *
 * When `OPENAI_API_KEY` is set, the primary is automatically wrapped in a
 * `FallbackLlmProvider` that retries once on OpenAI for transient failures
 * (network / 429 / 5xx). The fallback model comes from
 * `CURIO_FALLBACK_MODEL` (default `openai:gpt-4o-mini`).
 *
 * Rationale: callers want the primary they configured but automatic safety
 * net on flaky infra. Configuration is opt-in via `OPENAI_API_KEY` (most
 * devs already have one for evaluation tooling) and only kicks in for
 * transient errors — auth / context-length / parse failures still surface
 * immediately so we don't hide real bugs behind a silent retry.
 */
export function getProvider(model: string): LlmProvider {
  const cache = getProviderCache();
  const hit = cache.get(model);
  if (hit) return hit;

  const { vendor, codexProvider, modelName } = parseModelString(model);
  let primary: LlmProvider;
  let primaryName: string;
  if (vendor === 'anthropic') {
    primary = new AnthropicProvider();
    primaryName = 'anthropic';
  } else if (vendor === 'openai') {
    primary = new OpenAiProvider({ codexProvider: codexProvider ?? undefined });
    primaryName = 'openai';
  } else {
    throw new Error(
      `getProvider: unknown model prefix "${vendor}" in "${model}" (expected "anthropic:" or "openai:")`,
    );
  }

  // Opt-in fallback: only when an OpenAI key is configured, and the primary
  // is NOT already openai (no point in chaining openai → openai; that would
  // just hit the same wall twice).
  let final: LlmProvider = primary;
  if (process.env.OPENAI_API_KEY && primaryName !== 'openai') {
    const fallbackModel =
      process.env.CURIO_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL;
    const fallback = getProvider(fallbackModel);
    final = new FallbackLlmProvider(primary, fallback, primaryName, fallback.name);
  }

  cache.set(model, final);
  return final;
}

/**
 * Parse a model string like `anthropic:claude-haiku-4-5` or
 * `openai:zte:gpt-4o-mini` into:
 *   - vendor: 'anthropic' | 'openai'
 *   - codexProvider: 'zte' | undefined
 *   - modelName: 'claude-haiku-4-5' | 'gpt-4o-mini'
 *
 * Heuristic: if `openai:<x>:<y>` and `<x>` has no slash, treat it as a
 * codex provider name. Otherwise the whole remainder after `vendor:` is the
 * model name.
 *
 * Examples:
 *   anthropic:claude-haiku-4-5  → { vendor: 'anthropic', modelName: 'claude-haiku-4-5' }
 *   openai:gpt-4o-mini          → { vendor: 'openai',    modelName: 'gpt-4o-mini' }
 *   openai:zte:gpt-4o-mini      → { vendor: 'openai', codexProvider: 'zte', modelName: 'gpt-4o-mini' }
 *   openai:anthropic/claude-3.5 → { vendor: 'openai',    modelName: 'anthropic/claude-3.5' }
 *   claude-haiku-4-5            → { vendor: 'anthropic', modelName: 'claude-haiku-4-5' }
 */
export function parseModelString(model: string): {
  vendor: 'anthropic' | 'openai' | string;
  codexProvider?: string;
  modelName: string;
} {
  const colon = model.indexOf(':');
  if (colon <= 0) {
    return { vendor: 'anthropic', modelName: model };
  }
  const prefix = model.slice(0, colon).toLowerCase();
  const rest = model.slice(colon + 1);
  if (prefix === 'anthropic') {
    return { vendor: 'anthropic', modelName: rest };
  }
  if (prefix === 'openai') {
    // openai:<provider>:<model>? heuristic: provider has no slash.
    const firstColon = rest.indexOf(':');
    if (firstColon > 0 && !rest.slice(0, firstColon).includes('/')) {
      return {
        vendor: 'openai',
        codexProvider: rest.slice(0, firstColon),
        modelName: rest.slice(firstColon + 1),
      };
    }
    return { vendor: 'openai', modelName: rest };
  }
  return { vendor: prefix, modelName: rest };
}

/**
 * Strip the `vendor:` (and optional `<provider>:`) prefix from a model string
 * so the vendor SDK gets the bare model id.
 */
export function stripModelPrefix(model: string): string {
  const parsed = parseModelString(model);
  return parsed.modelName;
}
