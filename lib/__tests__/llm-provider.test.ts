import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  FallbackLlmProvider,
  isTransient,
  getProvider,
  DEFAULT_FALLBACK_MODEL,
  __resetLlmProviderCache,
  type LlmProvider,
  type StructuredCallOptions,
  type StructuredCallResult,
} from '../llm-provider';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Test doubles                                                               */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Build a fake `LlmProvider` whose `structuredCall` resolves / rejects per
 * the supplied `result`. Tracks every call so tests can assert call shape.
 */
function makeFakeProvider(
  name: string,
  result: StructuredCallResult | Error,
): LlmProvider & { calls: StructuredCallOptions[] } {
  const calls: StructuredCallOptions[] = [];
  return {
    name,
    get calls() {
      return calls;
    },
    async structuredCall(opts: StructuredCallOptions) {
      calls.push(opts);
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

const OK: StructuredCallResult = {
  text: 'ok',
  usage: {
    inputTokens: 1,
    outputTokens: 2,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  },
};

/* ────────────────────────────────────────────────────────────────────────── */
/*  isTransient                                                                */
/* ────────────────────────────────────────────────────────────────────────── */

describe('isTransient', () => {
  it('classifies 5xx as transient', () => {
    expect(isTransient({ status: 500 })).toBe(true);
    expect(isTransient({ status: 502 })).toBe(true);
    expect(isTransient({ status: 503 })).toBe(true);
    expect(isTransient({ status: 599 })).toBe(true);
  });

  it('classifies 429 as transient', () => {
    expect(isTransient({ status: 429 })).toBe(true);
  });

  it('classifies network codes as transient', () => {
    expect(isTransient({ code: 'ECONNRESET' })).toBe(true);
    expect(isTransient({ code: 'ETIMEDOUT' })).toBe(true);
  });

  it('classifies "fetch failed" (no status, no code) as transient', () => {
    expect(isTransient({ message: 'fetch failed' })).toBe(true);
  });

  it('does NOT classify auth (401/403) as transient', () => {
    expect(isTransient({ status: 401 })).toBe(false);
    expect(isTransient({ status: 403 })).toBe(false);
  });

  it('does NOT classify context_too_long (413) as transient', () => {
    expect(isTransient({ status: 413 })).toBe(false);
  });

  it('does NOT classify context_length_exceeded (body code) as transient', () => {
    expect(isTransient({ error: { code: 'context_length_exceeded' } })).toBe(false);
    expect(isTransient({ code: 'context_length_exceeded' })).toBe(false);
  });

  it('does NOT classify other client errors as transient', () => {
    expect(isTransient({ status: 400 })).toBe(false);
    expect(isTransient({ status: 404 })).toBe(false);
  });

  it('does NOT classify unknown errors as transient', () => {
    expect(isTransient({ message: 'something weird' })).toBe(false);
    expect(isTransient(null)).toBe(false);
    expect(isTransient(undefined)).toBe(false);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  FallbackLlmProvider.structuredCall                                        */
/* ────────────────────────────────────────────────────────────────────────── */

describe('FallbackLlmProvider.structuredCall', () => {
  const opt: StructuredCallOptions = {
    model: 'claude-haiku-4-5',
    system: 'sys',
    user: 'usr',
    jsonSchema: { type: 'object' },
  };

  it('returns primary result on primary success (fallback untouched)', async () => {
    const primary = makeFakeProvider('anthropic', OK);
    const fallback = makeFakeProvider('openai', OK);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {}); // silence stderr

    const fb = new FallbackLlmProvider(primary, fallback, 'anthropic', 'openai');
    const out = await fb.structuredCall(opt);

    expect(out).toBe(OK);
    expect(primary.calls).toHaveLength(1);
    expect(fallback.calls).toHaveLength(0);
    expect(fb.name).toBe('anthropic');
    spy.mockRestore();
  });

  it('retries on fallback when primary throws a 429 (transient)', async () => {
    const transientErr = Object.assign(new Error('Rate limit exceeded'), { status: 429 });
    const primary = makeFakeProvider('anthropic', transientErr);
    const fallbackResult: StructuredCallResult = {
      text: 'fallback-ok',
      usage: {
        inputTokens: 3,
        outputTokens: 4,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    };
    const fallback = makeFakeProvider('openai', fallbackResult);

    const fb = new FallbackLlmProvider(primary, fallback, 'anthropic', 'openai');
    const out = await fb.structuredCall(opt);

    expect(out).toBe(fallbackResult);
    expect(primary.calls).toHaveLength(1);
    expect(fallback.calls).toHaveLength(1);
    // Same options forwarded to fallback (idempotent retry).
    expect(fallback.calls[0]).toBe(opt);
  });

  it('retries on fallback when primary throws ECONNRESET', async () => {
    const netErr = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    const primary = makeFakeProvider('anthropic', netErr);
    const fallback = makeFakeProvider('openai', OK);

    const fb = new FallbackLlmProvider(primary, fallback, 'anthropic', 'openai');
    const out = await fb.structuredCall(opt);

    expect(out).toBe(OK);
    expect(primary.calls).toHaveLength(1);
    expect(fallback.calls).toHaveLength(1);
  });

  it('retries on fallback when primary throws ETIMEDOUT', async () => {
    const tErr = Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
    const primary = makeFakeProvider('anthropic', tErr);
    const fallback = makeFakeProvider('openai', OK);

    const fb = new FallbackLlmProvider(primary, fallback, 'anthropic', 'openai');
    const out = await fb.structuredCall(opt);

    expect(out).toBe(OK);
    expect(fallback.calls).toHaveLength(1);
  });

  it('does NOT retry on fallback for non-transient errors (auth 401)', async () => {
    const authErr = Object.assign(new Error('Invalid API key'), { status: 401 });
    const primary = makeFakeProvider('anthropic', authErr);
    const fallback = makeFakeProvider('openai', OK);

    const fb = new FallbackLlmProvider(primary, fallback, 'anthropic', 'openai');

    await expect(fb.structuredCall(opt)).rejects.toBe(authErr);
    expect(primary.calls).toHaveLength(1);
    expect(fallback.calls).toHaveLength(0);
  });

  it('does NOT retry on fallback for context_too_long (413)', async () => {
    const ctxErr = Object.assign(new Error('context_length_exceeded'), { status: 413 });
    const primary = makeFakeProvider('anthropic', ctxErr);
    const fallback = makeFakeProvider('openai', OK);

    const fb = new FallbackLlmProvider(primary, fallback, 'anthropic', 'openai');

    await expect(fb.structuredCall(opt)).rejects.toBe(ctxErr);
    expect(fallback.calls).toHaveLength(0);
  });

  it('does NOT retry on fallback for invalid_response-shaped errors', async () => {
    // invalid_response manifests as a plain Error (no status, no network code) —
    // the LLM module throws this itself BEFORE we hit fallback; verify our
    // transport-level classifier doesn't accidentally trip it.
    const parseErr = Object.assign(new Error('LLM returned invalid JSON despite structured outputs'), {});
    const primary = makeFakeProvider('anthropic', parseErr);
    const fallback = makeFakeProvider('openai', OK);

    const fb = new FallbackLlmProvider(primary, fallback, 'anthropic', 'openai');

    await expect(fb.structuredCall(opt)).rejects.toBe(parseErr);
    expect(fallback.calls).toHaveLength(0);
  });

  it('propagates the fallback error when fallback ALSO fails (does not swallow)', async () => {
    const transientErr = Object.assign(new Error('Rate limit'), { status: 429 });
    const primary = makeFakeProvider('anthropic', transientErr);
    const fallbackErr = Object.assign(new Error('openai 500'), { status: 500 });
    const fallback = makeFakeProvider('openai', fallbackErr);

    const fb = new FallbackLlmProvider(primary, fallback, 'anthropic', 'openai');

    await expect(fb.structuredCall(opt)).rejects.toBe(fallbackErr);
    expect(primary.calls).toHaveLength(1);
    expect(fallback.calls).toHaveLength(1);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  FallbackLlmProvider — logging                                              */
/* ────────────────────────────────────────────────────────────────────────── */

describe('FallbackLlmProvider logging', () => {
  beforeEach(() => {
    // Ensure logs are emitted.
    delete process.env.CURIO_LLM_LOG;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.CURIO_FALLBACK_MODEL;
  });

  it('writes a "fallback-triggered" JSON line to stderr on transient failure', async () => {
    const writes: string[] = [];
    const origWrite = process.stderr.write.bind(process.stderr);
    // Capture without using vi.spyOn so we don't depend on console mocking.
    process.stderr.write = ((chunk: string | Uint8Array) => {
      writes.push(typeof chunk === 'string' ? chunk : chunk.toString());
      return true;
    }) as typeof process.stderr.write;

    try {
      const transientErr = Object.assign(new Error('Rate limit exceeded'), { status: 429 });
      const primary = makeFakeProvider('anthropic', transientErr);
      const fallback = makeFakeProvider('openai', {
        text: 'ok',
        usage: {
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
      });
      const fb = new FallbackLlmProvider(primary, fallback, 'anthropic', 'openai');
      await fb.structuredCall({
        model: 'claude-haiku-4-5',
        system: 's',
        user: 'u',
        jsonSchema: {},
      });

      const fallbackLine = writes
        .map((w) => w.trim())
        .filter((w) => w.length > 0)
        .map((w) => {
          try {
            return JSON.parse(w);
          } catch {
            return null;
          }
        })
        .filter((p): p is Record<string, unknown> => p !== null && p.status === 'fallback-triggered')
        .pop();

      expect(fallbackLine).toBeDefined();
      expect(fallbackLine?.provider).toBe('anthropic');
      expect(fallbackLine?.status).toBe('fallback-triggered');
      expect(typeof fallbackLine?.ts).toBe('string');
    } finally {
      process.stderr.write = origWrite;
    }
  });

  it('does NOT log when CURIO_LLM_LOG=silent', async () => {
    process.env.CURIO_LLM_LOG = 'silent';

    const writes: string[] = [];
    const origWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string | Uint8Array) => {
      writes.push(typeof chunk === 'string' ? chunk : chunk.toString());
      return true;
    }) as typeof process.stderr.write;

    try {
      const transientErr = Object.assign(new Error('429'), { status: 429 });
      const primary = makeFakeProvider('anthropic', transientErr);
      const fallback = makeFakeProvider('openai', {
        text: 'ok',
        usage: {
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
      });
      const fb = new FallbackLlmProvider(primary, fallback, 'anthropic', 'openai');
      await fb.structuredCall({
        model: 'claude-haiku-4-5',
        system: 's',
        user: 'u',
        jsonSchema: {},
      });

      const fallbackWrites = writes.filter((w) => w.includes('fallback-triggered'));
      expect(fallbackWrites).toHaveLength(0);
    } finally {
      process.stderr.write = origWrite;
    }
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  getProvider() auto-wrap                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

describe('getProvider auto-wrap', () => {
  let savedOpenAi: string | undefined;
  let savedAnthropic: string | undefined;
  let savedFallback: string | undefined;

  beforeEach(() => {
    savedOpenAi = process.env.OPENAI_API_KEY;
    savedAnthropic = process.env.ANTHROPIC_API_KEY;
    savedFallback = process.env.CURIO_FALLBACK_MODEL;
    // Force-anthropic by default in case the host env has OPENAI_API_KEY.
    process.env.ANTHROPIC_API_KEY = 'test-anthropic';
    // `getProvider()` caches per-model on globalThis; drop the cache so a
    // previous test's OPENAI_API_KEY state doesn't leak in (or out).
    __resetLlmProviderCache();
  });

  afterEach(() => {
    if (savedOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = savedOpenAi;
    if (savedAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = savedAnthropic;
    if (savedFallback === undefined) delete process.env.CURIO_FALLBACK_MODEL;
    else process.env.CURIO_FALLBACK_MODEL = savedFallback;
  });

  it('returns a plain AnthropicProvider when OPENAI_API_KEY is unset', () => {
    delete process.env.OPENAI_API_KEY;
    const p = getProvider('anthropic:claude-haiku-4-5');
    expect(p).not.toBeInstanceOf(FallbackLlmProvider);
    expect(p.name).toBe('anthropic');
  });

  it('wraps with FallbackLlmProvider when OPENAI_API_KEY is set and primary is anthropic', () => {
    process.env.OPENAI_API_KEY = 'test-openai';
    const p = getProvider('anthropic:claude-haiku-4-5');
    expect(p).toBeInstanceOf(FallbackLlmProvider);
    // Reported name stays "anthropic" so logs read like before.
    expect(p.name).toBe('anthropic');
  });

  it('does NOT wrap when primary is already openai (would just hit the same wall)', () => {
    process.env.OPENAI_API_KEY = 'test-openai';
    const p = getProvider('openai:gpt-4o-mini');
    expect(p).not.toBeInstanceOf(FallbackLlmProvider);
    expect(p.name).toBe('openai');
  });

  it('honors CURIO_FALLBACK_MODEL (a non-default model string)', () => {
    process.env.OPENAI_API_KEY = 'test-openai';
    process.env.CURIO_FALLBACK_MODEL = 'openai:gpt-4o';
    const p = getProvider('anthropic:claude-haiku-4-5');
    expect(p).toBeInstanceOf(FallbackLlmProvider);
    // The wrapper's internal fallback should be the OpenAI provider.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fb = (p as any).fallback as LlmProvider;
    expect(fb.name).toBe('openai');
  });

  it('default fallback model constant matches openai:gpt-4o-mini', () => {
    expect(DEFAULT_FALLBACK_MODEL).toBe('openai:gpt-4o-mini');
  });

  it('caches the provider per-model string and returns the SAME instance on repeat calls', () => {
    // Caching is the whole point of the globalThis-backed cache: a fresh
    // request (and a fresh module load after HMR) gets a stable, reusable
    // provider instance keyed by model string.
    process.env.OPENAI_API_KEY = 'test-openai';
    const p1 = getProvider('anthropic:claude-haiku-4-5');
    const p2 = getProvider('anthropic:claude-haiku-4-5');
    expect(p1).toBe(p2);
  });

  it('different model strings produce different cached instances', () => {
    process.env.OPENAI_API_KEY = 'test-openai';
    const anthropic = getProvider('anthropic:claude-haiku-4-5');
    process.env.CURIO_FALLBACK_MODEL = 'anthropic:claude-haiku-4-5';
    // Without a real API key for the fallback we'd normally throw, so
    // just compare two distinct keys that both produce the anthropic wrap.
    const fallback = getProvider('openai:gpt-4o-mini');
    expect(anthropic).not.toBe(fallback);
    expect(fallback.name).toBe('openai');
  });

  it('__resetLlmProviderCache forces a fresh provider on the next call', () => {
    process.env.OPENAI_API_KEY = 'test-openai';
    const before = getProvider('anthropic:claude-haiku-4-5');
    __resetLlmProviderCache();
    const after = getProvider('anthropic:claude-haiku-4-5');
    expect(before).not.toBe(after);
    expect(before.name).toBe(after.name);
  });
});
