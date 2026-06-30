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
 * `process.env.GALLAY_LLM_MODEL` (or a hard-coded default).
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
   */
  getClient(): Anthropic | null {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return null;
    if (!this.client) {
      const opts: ConstructorParameters<typeof Anthropic>[0] = {
        apiKey,
        maxRetries: 5,
      };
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
 */
export class OpenAiProvider implements LlmProvider {
  readonly name = 'openai';
  private client: OpenAI | null = null;

  getClient(): OpenAI | null {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return null;
    if (!this.client) {
      const opts: ConstructorParameters<typeof OpenAI>[0] = {
        apiKey,
        maxRetries: 5,
      };
      // OPENAI_BASE_URL is supported by the SDK directly, so we set it before
      // proxy overrides.
      if (process.env.OPENAI_BASE_URL) {
        opts.baseURL = process.env.OPENAI_BASE_URL;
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
 * `GALLAY_FALLBACK_MODEL` is unset. Keeping this as `openai:` so a default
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
 * Emit one JSON line per fallback trigger to stderr. Kept dependency-free
 * (no shared logger across `lib/llm-provider.ts` and `lib/llm.ts`) because
 * the wrapper may run before the rest of `llm.ts` is wired up, and the cost
 * of duplicating the 3-line JSON-line write here is much smaller than the
 * cost of a module-level cycle.
 *
 * Respects `GALLAY_LLM_LOG=silent` for parity with `logLlmCall` in
 * `lib/llm.ts`.
 */
function logFallbackTriggered(primaryName: string, err: unknown): void {
  if (process.env.GALLAY_LLM_LOG === 'silent') return;
  const e = err as { status?: number; code?: string; message?: string };
  process.stderr.write(
    JSON.stringify({
      ts: new Date().toISOString(),
      provider: primaryName,
      status: 'fallback-triggered',
      error:
        e?.message
          ? `primary failed: ${e.message}${typeof e.status === 'number' ? ` (status=${e.status})` : ''}${
              e.code ? ` (code=${e.code})` : ''
            }`
          : String(err),
    }) + '\n',
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Factory                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Pick a provider for a given model string. The model string may carry a
 * `vendor:` prefix; if absent, defaults to Anthropic (the original provider).
 *
 *   getProvider('anthropic:claude-haiku-4-5')  → AnthropicProvider
 *   getProvider('openai:gpt-4o-mini')          → OpenAiProvider
 *   getProvider('claude-haiku-4-5')            → AnthropicProvider
 *
 * Throws on any other prefix / shape.
 *
 * ## Fallback wrapping
 *
 * When `OPENAI_API_KEY` is set, the primary is automatically wrapped in a
 * `FallbackLlmProvider` that retries once on OpenAI for transient failures
 * (network / 429 / 5xx). The fallback model comes from
 * `GALLAY_FALLBACK_MODEL` (default `openai:gpt-4o-mini`).
 *
 * Rationale: callers want the primary they configured but automatic safety
 * net on flaky infra. Configuration is opt-in via `OPENAI_API_KEY` (most
 * devs already have one for evaluation tooling) and only kicks in for
 * transient errors — auth / context-length / parse failures still surface
 * immediately so we don't hide real bugs behind a silent retry.
 */
export function getProvider(model: string): LlmProvider {
  const colon = model.indexOf(':');
  let primary: LlmProvider;
  let primaryName: string;
  if (colon > 0) {
    const prefix = model.slice(0, colon).toLowerCase();
    if (prefix === 'anthropic') {
      primary = new AnthropicProvider();
      primaryName = 'anthropic';
    } else if (prefix === 'openai') {
      primary = new OpenAiProvider();
      primaryName = 'openai';
    } else {
      throw new Error(
        `getProvider: unknown model prefix "${prefix}" in "${model}" (expected "anthropic:" or "openai:")`,
      );
    }
  } else {
    // No prefix → default to Anthropic (back-compat with `GALLAY_LLM_MODEL=claude-haiku-4-5`).
    primary = new AnthropicProvider();
    primaryName = 'anthropic';
  }

  // Opt-in fallback: only when an OpenAI key is configured, and the primary
  // is NOT already openai (no point in chaining openai → openai; that would
  // just hit the same wall twice).
  if (process.env.OPENAI_API_KEY && primaryName !== 'openai') {
    const fallbackModel =
      process.env.GALLAY_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL;
    const fallback = getProvider(fallbackModel);
    return new FallbackLlmProvider(primary, fallback, primaryName, fallback.name);
  }
  return primary;
}

/**
 * Strip the `vendor:` prefix from a model string so the vendor SDK gets the
 * bare model id.
 */
export function stripModelPrefix(model: string): string {
  const colon = model.indexOf(':');
  if (colon > 0) return model.slice(colon + 1);
  return model;
}
