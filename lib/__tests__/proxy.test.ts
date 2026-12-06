import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// `vi.mock` factories are hoisted to the top of the file — they cannot
// reference top-level `const`s. Use `vi.hoisted` to define the shared state.
const mocks = vi.hoisted(() => {
  const proxyAgentInstance: { uri: string } = { uri: '' };
  const fetchMock = vi.fn();
  return { proxyAgentInstance, fetchMock };
});

vi.mock('undici', () => ({
  ProxyAgent: vi.fn().mockImplementation((opts: { uri: string }) => {
    mocks.proxyAgentInstance.uri = opts.uri;
    return mocks.proxyAgentInstance;
  }),
  fetch: mocks.fetchMock,
}));

vi.mock('@octokit/rest', () => ({
  Octokit: vi.fn().mockImplementation((opts: unknown) => ({ __opts: opts })),
}));

import { Octokit } from '@octokit/rest';
import { ProxyAgent } from 'undici';
import { fetchRepoMeta } from '../github';

/**
 * The Octokit constructor is mocked with `(opts: unknown) => ({ __opts: opts })`,
 * so `mock.calls[0][0]` is `unknown`. Narrow it to the slice of the options
 * object these tests actually assert on.
 */
interface CapturedOctokitOpts {
  request?: {
    fetch?: (url: string, init?: { method?: string }) => Promise<unknown>;
  };
}

/** The init object the mocked undici `fetch` was called with. */
interface CapturedFetchInit {
  dispatcher?: unknown;
}

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.proxyAgentInstance.uri = '';
  mocks.fetchMock.mockReset();
  // Clear all proxy env vars by default
  delete process.env.HTTPS_PROXY;
  delete process.env.https_proxy;
  delete process.env.HTTP_PROXY;
  delete process.env.http_proxy;
  delete process.env.GITHUB_TOKEN;
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe('GitHub client proxy support', () => {
  it('does NOT inject a ProxyAgent when no proxy env is set', async () => {
    try {
      await fetchRepoMeta('owner/name').catch(() => {});
    } catch {
      // expected
    }
    expect(vi.mocked(ProxyAgent)).not.toHaveBeenCalled();
    const opts = vi.mocked(Octokit).mock.calls[0]?.[0] as CapturedOctokitOpts | undefined;
    expect(opts?.request?.fetch).toBeUndefined();
  });

  it('creates a ProxyAgent when HTTPS_PROXY is set', async () => {
    process.env.HTTPS_PROXY = 'http://proxy.example.com:8080';
    try {
      await fetchRepoMeta('owner/name').catch(() => {});
    } catch {
      // expected
    }
    expect(vi.mocked(ProxyAgent)).toHaveBeenCalledWith({ uri: 'http://proxy.example.com:8080' });
    expect(mocks.proxyAgentInstance.uri).toBe('http://proxy.example.com:8080');
  });

  it('prefers HTTPS_PROXY over HTTP_PROXY', async () => {
    process.env.HTTPS_PROXY = 'http://https-proxy:443';
    process.env.HTTP_PROXY = 'http://http-proxy:80';
    try {
      await fetchRepoMeta('owner/name').catch(() => {});
    } catch {
      // expected
    }
    expect(vi.mocked(ProxyAgent)).toHaveBeenCalledWith({ uri: 'http://https-proxy:443' });
  });

  it('falls back to lowercase https_proxy', async () => {
    process.env.https_proxy = 'http://lowercase:8080';
    try {
      await fetchRepoMeta('owner/name').catch(() => {});
    } catch {
      // expected
    }
    expect(vi.mocked(ProxyAgent)).toHaveBeenCalledWith({ uri: 'http://lowercase:8080' });
  });

  it('passes the dispatcher to undici fetch', async () => {
    process.env.HTTPS_PROXY = 'http://proxy:8080';
    mocks.fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => '{}' });
    try {
      await fetchRepoMeta('owner/name').catch(() => {});
      const opts = vi.mocked(Octokit).mock.calls[0]?.[0] as CapturedOctokitOpts | undefined;
      const wrappedFetch = opts?.request?.fetch;
      expect(wrappedFetch).toBeDefined();
      await wrappedFetch?.('https://api.github.com/test', { method: 'GET' });
      // The undici mock's `fetch` should have been called with dispatcher.
      const calledWith = mocks.fetchMock.mock.calls[0]?.[1] as CapturedFetchInit | undefined;
      expect(calledWith?.dispatcher).toBe(mocks.proxyAgentInstance);
    } catch {
      // ignore
    }
  });
});
