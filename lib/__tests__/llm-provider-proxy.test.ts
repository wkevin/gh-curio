import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Sanity-check tests: when HTTPS_PROXY is set, constructing an
 * `AnthropicProvider` or `OpenAiProvider` must wire a `ProxyAgent`
 * dispatcher into the underlying SDK client. We mock `undici` (so we can
 * verify `ProxyAgent` was called with the right URI) and the vendor SDKs
 * (so we can inspect the constructor options).
 *
 * `vi.mock` factories are hoisted to the top of the file, so they cannot
 * reference top-level `const`s. Use `vi.hoisted` to share state.
 */
const mocks = vi.hoisted(() => {
  // Each ProxyAgent instance is just an object we can return from the
  // mock factory; tests assert on its `.uri`.
  const lastDispatcher: { uri: string } = { uri: '' };
  const proxyAgentCtor = vi.fn().mockImplementation((opts: { uri: string }) => {
    lastDispatcher.uri = opts.uri;
    return lastDispatcher;
  });
  const fetchMock = vi.fn();
  return { lastDispatcher, proxyAgentCtor, fetchMock };
});

vi.mock('undici', () => ({
  ProxyAgent: mocks.proxyAgentCtor,
  fetch: mocks.fetchMock,
}));

vi.mock('@anthropic-ai/sdk', () => {
  const Anthropic = vi.fn().mockImplementation((opts: unknown) => ({ __opts: opts }));
  return { default: Anthropic, Anthropic };
});

vi.mock('openai', () => {
  const OpenAI = vi.fn().mockImplementation((opts: unknown) => ({ __opts: opts }));
  return { default: OpenAI, OpenAI };
});

import { ProxyAgent } from 'undici';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import {
  AnthropicProvider,
  OpenAiProvider,
  pickProxyUrl,
} from '../llm-provider';

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.lastDispatcher.uri = '';
  // Clear all proxy env vars + API keys by default.
  delete process.env.HTTPS_PROXY;
  delete process.env.https_proxy;
  delete process.env.HTTP_PROXY;
  delete process.env.http_proxy;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_BASE_URL;
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  pickProxyUrl()                                                             */
/* ────────────────────────────────────────────────────────────────────────── */

describe('pickProxyUrl', () => {
  it('returns null when no proxy env is set', () => {
    expect(pickProxyUrl()).toBeNull();
  });

  it('reads HTTPS_PROXY first', () => {
    process.env.HTTPS_PROXY = 'http://h:1';
    process.env.HTTP_PROXY = 'http://plain:2';
    expect(pickProxyUrl()).toBe('http://h:1');
  });

  it('falls back to lowercase https_proxy', () => {
    process.env.https_proxy = 'http://lc:3';
    expect(pickProxyUrl()).toBe('http://lc:3');
  });

  it('falls back to HTTP_PROXY when no https variant is set', () => {
    process.env.HTTP_PROXY = 'http://plain:4';
    expect(pickProxyUrl()).toBe('http://plain:4');
  });

  it('falls back to lowercase http_proxy', () => {
    process.env.http_proxy = 'http://lc-plain:5';
    expect(pickProxyUrl()).toBe('http://lc-plain:5');
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  AnthropicProvider — proxy wiring                                           */
/* ────────────────────────────────────────────────────────────────────────── */

describe('AnthropicProvider proxy wiring', () => {
  it('does NOT create a ProxyAgent when no proxy env is set', () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const provider = new AnthropicProvider();
    provider.getClient();

    expect(mocks.proxyAgentCtor).not.toHaveBeenCalled();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts = vi.mocked(Anthropic).mock.calls[0]?.[0] as any;
    expect(opts?.fetch).toBeUndefined();
  });

  it('wraps fetch with a ProxyAgent dispatcher when HTTPS_PROXY is set', () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.HTTPS_PROXY = 'http://proxy.example.com:8080';

    const provider = new AnthropicProvider();
    provider.getClient();

    expect(mocks.proxyAgentCtor).toHaveBeenCalledTimes(1);
    expect(mocks.proxyAgentCtor).toHaveBeenCalledWith({
      uri: 'http://proxy.example.com:8080',
    });
    expect(mocks.lastDispatcher.uri).toBe('http://proxy.example.com:8080');

    // The SDK must receive a `fetch` option so its outbound HTTP goes
    // through the proxy.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts = vi.mocked(Anthropic).mock.calls[0]?.[0] as any;
    expect(typeof opts?.fetch).toBe('function');
  });

  it('the wired fetch delegates to undici fetch with the dispatcher', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.HTTPS_PROXY = 'http://proxy:8080';
    mocks.fetchMock.mockResolvedValue({ ok: true } as never);

    const provider = new AnthropicProvider();
    provider.getClient();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts = vi.mocked(Anthropic).mock.calls[0]?.[0] as any;
    const wrappedFetch = opts?.fetch;
    expect(wrappedFetch).toBeDefined();

    await wrappedFetch('https://api.anthropic.com/v1/messages', { method: 'POST' });
    expect(mocks.fetchMock).toHaveBeenCalledTimes(1);
    const init = mocks.fetchMock.mock.calls[0]?.[1] as { dispatcher?: unknown };
    expect(init?.dispatcher).toBe(mocks.lastDispatcher);
  });

  it('re-reads env on a fresh instance (no leaked state across providers)', () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';

    // First instance: no proxy.
    const p1 = new AnthropicProvider();
    p1.getClient();
    expect(mocks.proxyAgentCtor).not.toHaveBeenCalled();

    // Second instance: now env is set, must pick it up.
    process.env.HTTPS_PROXY = 'http://late-proxy:9';
    const p2 = new AnthropicProvider();
    p2.getClient();
    expect(mocks.proxyAgentCtor).toHaveBeenCalledWith({ uri: 'http://late-proxy:9' });
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  OpenAiProvider — proxy wiring                                              */
/* ────────────────────────────────────────────────────────────────────────── */

describe('OpenAiProvider proxy wiring', () => {
  it('does NOT create a ProxyAgent when no proxy env is set', () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const provider = new OpenAiProvider();
    provider.getClient();

    expect(mocks.proxyAgentCtor).not.toHaveBeenCalled();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts = vi.mocked(OpenAI).mock.calls[0]?.[0] as any;
    expect(opts?.fetch).toBeUndefined();
  });

  it('wraps fetch with a ProxyAgent dispatcher when HTTPS_PROXY is set', () => {
    // Verified at integration-time: the OpenAI SDK (4.x) uses node-fetch
    // and does NOT auto-read HTTPS_PROXY. So we explicitly inject an
    // undici-fetch wired to a ProxyAgent dispatcher (same trick as
    // AnthropicProvider).
    process.env.OPENAI_API_KEY = 'test-key';
    process.env.HTTPS_PROXY = 'http://openai-proxy:8080';

    const provider = new OpenAiProvider();
    provider.getClient();

    expect(mocks.proxyAgentCtor).toHaveBeenCalledTimes(1);
    expect(mocks.proxyAgentCtor).toHaveBeenCalledWith({
      uri: 'http://openai-proxy:8080',
    });
    expect(mocks.lastDispatcher.uri).toBe('http://openai-proxy:8080');

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts = vi.mocked(OpenAI).mock.calls[0]?.[0] as any;
    expect(typeof opts?.fetch).toBe('function');
  });

  it('keeps OPENAI_BASE_URL working alongside proxy wiring', () => {
    process.env.OPENAI_API_KEY = 'test-key';
    process.env.OPENAI_BASE_URL = 'https://my-gateway.example.com/v1';
    process.env.HTTPS_PROXY = 'http://proxy:8080';

    const provider = new OpenAiProvider();
    provider.getClient();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts = vi.mocked(OpenAI).mock.calls[0]?.[0] as any;
    expect(opts?.baseURL).toBe('https://my-gateway.example.com/v1');
    expect(mocks.proxyAgentCtor).toHaveBeenCalledWith({
      uri: 'http://proxy:8080',
    });
    expect(typeof opts?.fetch).toBe('function');
  });

  it('the wired fetch delegates to undici fetch with the dispatcher', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    process.env.HTTPS_PROXY = 'http://proxy:8080';
    mocks.fetchMock.mockResolvedValue({ ok: true } as never);

    const provider = new OpenAiProvider();
    provider.getClient();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts = vi.mocked(OpenAI).mock.calls[0]?.[0] as any;
    const wrappedFetch = opts?.fetch;
    expect(wrappedFetch).toBeDefined();

    await wrappedFetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
    });
    expect(mocks.fetchMock).toHaveBeenCalledTimes(1);
    const init = mocks.fetchMock.mock.calls[0]?.[1] as { dispatcher?: unknown };
    expect(init?.dispatcher).toBe(mocks.lastDispatcher);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  ProxyAgent mock is wired through the real `undici` import                  */
/* ────────────────────────────────────────────────────────────────────────── */

describe('ProxyAgent mock integration', () => {
  it('exposes the same constructor the providers use', () => {
    // Sanity check that `vi.mock('undici')` correctly intercepts the
    // `ProxyAgent` symbol that `llm-provider.ts` imports. If this ever
    // stops being true, the assertions above would silently pass against
    // the real undici module.
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.HTTPS_PROXY = 'http://sanity:1';
    new AnthropicProvider().getClient();
    expect(vi.mocked(ProxyAgent)).toHaveBeenCalled();
  });
});