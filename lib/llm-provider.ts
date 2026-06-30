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
        // OpenAI SDK exposes a `fetch` override.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (opts as any).fetch = buildProxiedFetch(proxyUrl);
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
 */
export function getProvider(model: string): LlmProvider {
  const colon = model.indexOf(':');
  if (colon > 0) {
    const prefix = model.slice(0, colon).toLowerCase();
    if (prefix === 'anthropic') return new AnthropicProvider();
    if (prefix === 'openai') return new OpenAiProvider();
    throw new Error(
      `getProvider: unknown model prefix "${prefix}" in "${model}" (expected "anthropic:" or "openai:")`,
    );
  }
  // No prefix → default to Anthropic (back-compat with `GALLAY_LLM_MODEL=claude-haiku-4-5`).
  return new AnthropicProvider();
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
