import { describe, it, expect, vi } from 'vitest';

/**
 * Tests for `fetchRepoMetaById` / `summarizeGitHubError`. We mock the entire
 * `@octokit/rest` surface because that's where 404 / 403 / 429 originate, and
 * the `undici` surface so the dispatcher plumbing stays quiet (we don't want
 * to hit the network in unit tests).
 */

const mocks = vi.hoisted(() => {
  return {
    reposGet: vi.fn(),
    reposListLanguages: vi.fn(),
    reposGetReadme: vi.fn(),
  };
});

vi.mock('undici', () => ({
  ProxyAgent: vi.fn().mockImplementation(() => ({ uri: '' })),
  fetch: vi.fn(),
}));

vi.mock('@octokit/rest', () => ({
  Octokit: vi.fn().mockImplementation(() => ({
    repos: {
      get: mocks.reposGet,
      listLanguages: mocks.reposListLanguages,
      getReadme: mocks.reposGetReadme,
    },
  })),
}));

import {
  fetchRepoMetaById,
  GitHubNotFoundError,
  GitHubRateLimitError,
  summarizeGitHubError,
  type RepoMeta,
} from '../github';

function makeRepoMeta(over: Partial<RepoMeta> = {}): RepoMeta {
  return {
    title: 'react',
    description: 'A JS library',
    url: 'https://github.com/facebook/react',
    stars: 100,
    forks: 10,
    watchers: 5,
    openIssues: 1,
    language: 'JavaScript',
    languages: { JavaScript: 100 },
    license: 'MIT',
    createdAt: '2013-05-24T18:30:00Z',
    pushedAt: '2025-01-01T00:00:00Z',
    defaultBranch: 'main',
    topics: ['react'],
    sizeKB: 0,
    readme: '# React',
    ...over,
  };
}

function makeOctokitError(status: number, message: string, headers: Record<string, string> = {}): Error {
  const err = new Error(message) as Error & {
    status: number;
    name: string;
    headers: Record<string, string>;
  };
  err.status = status;
  err.name = 'RequestError';
  err.headers = headers;
  return err;
}

describe('fetchRepoMetaById — error paths', () => {
  it('throws GitHubNotFoundError on 404', async () => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
    mocks.reposGet.mockRejectedValue(makeOctokitError(404, 'Not Found'));

    await expect(
      fetchRepoMetaById({ owner: 'facebook', name: 'no-such-repo' }),
    ).rejects.toBeInstanceOf(GitHubNotFoundError);

    // The NotFoundError carries the id so callers can log/show it.
    try {
      await fetchRepoMetaById({ owner: 'facebook', name: 'no-such-repo' });
    } catch (err) {
      expect(err).toBeInstanceOf(GitHubNotFoundError);
      if (err instanceof GitHubNotFoundError) {
        expect(err.id.owner).toBe('facebook');
        expect(err.id.name).toBe('no-such-repo');
        expect(err.message).toContain('facebook/no-such-repo');
      }
    }
  });

  it('throws GitHubRateLimitError on 429 with x-ratelimit-reset header', async () => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
    const resetEpoch = Math.floor(Date.now() / 1000) + 3600; // 1h from now
    mocks.reposGet.mockRejectedValue(
      makeOctokitError(429, 'Rate limit exceeded', {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(resetEpoch),
      }),
    );

    await expect(
      fetchRepoMetaById({ owner: 'facebook', name: 'react' }),
    ).rejects.toBeInstanceOf(GitHubRateLimitError);

    try {
      await fetchRepoMetaById({ owner: 'facebook', name: 'react' });
    } catch (err) {
      expect(err).toBeInstanceOf(GitHubRateLimitError);
      if (err instanceof GitHubRateLimitError) {
        // resetAt should be ~1h from now (epoch ms)
        const diff = Math.abs(err.resetAt.getTime() - resetEpoch * 1000);
        expect(diff).toBeLessThan(2_000); // within 2s tolerance
        expect(err.message).toContain('rate limit');
      }
    }
  });

  it('throws GitHubRateLimitError on 403 (also a rate-limit signal)', async () => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
    mocks.reposGet.mockRejectedValue(
      makeOctokitError(403, 'API rate limit exceeded'),
    );

    await expect(
      fetchRepoMetaById({ owner: 'facebook', name: 'react' }),
    ).rejects.toBeInstanceOf(GitHubRateLimitError);
  });

  it('falls back to +60s reset when x-ratelimit-reset header is missing', async () => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
    mocks.reposGet.mockRejectedValue(
      makeOctokitError(429, 'Rate limit exceeded', { 'x-ratelimit-remaining': '0' }),
    );

    const before = Date.now();
    try {
      await fetchRepoMetaById({ owner: 'facebook', name: 'react' });
      throw new Error('expected throw');
    } catch (err) {
      expect(err).toBeInstanceOf(GitHubRateLimitError);
      if (err instanceof GitHubRateLimitError) {
        // Header was missing → reset is "now + 60s".
        const offset = err.resetAt.getTime() - before;
        expect(offset).toBeGreaterThanOrEqual(59_000);
        expect(offset).toBeLessThanOrEqual(65_000);
      }
    }
  });

  it('rethrows non-rate-limit errors verbatim (5xx, network)', async () => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
    const err500 = makeOctokitError(500, 'Internal Server Error');
    mocks.reposGet.mockRejectedValue(err500);

    await expect(
      fetchRepoMetaById({ owner: 'facebook', name: 'react' }),
    ).rejects.toBe(err500);
  });

  it('rethrows non-Octokit errors verbatim', async () => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
    const boom = new Error('boom');
    mocks.reposGet.mockRejectedValue(boom);

    await expect(
      fetchRepoMetaById({ owner: 'facebook', name: 'react' }),
    ).rejects.toBe(boom);
  });
});

describe('summarizeGitHubError', () => {
  it('includes status, name, and sanitized message', () => {
    const err = makeOctokitError(
      401,
      'Bad credentials: Authorization: Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    );
    const out = summarizeGitHubError(err, { owner: 'foo', name: 'bar' });
    expect(out).toMatch(/401/);
    expect(out).toContain('foo/bar');
    expect(out).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(out).toContain('[REDACTED');
  });

  it('handles errors without a status field', () => {
    const out = summarizeGitHubError(new Error('boom'));
    expect(out).toContain('boom');
    expect(out).not.toMatch(/status=/);
  });

  it('handles non-Error throwables (string, number)', () => {
    expect(summarizeGitHubError('just a string')).toContain('just a string');
    expect(summarizeGitHubError(42)).toContain('42');
  });

  it('omits the id suffix when none is provided', () => {
    const err = makeOctokitError(500, 'oops');
    expect(summarizeGitHubError(err)).not.toContain('for ');
  });
});
