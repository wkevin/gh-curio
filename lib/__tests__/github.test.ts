import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * Tests for `fetchRepoMetaById` / `summarizeGitHubError` / `fetchRepoReadme`.
 * We mock the entire `@octokit/rest` surface because that's where 404 / 403 /
 * 429 originate, and the `undici` surface so the dispatcher plumbing stays
 * quiet (we don't want to hit the network in unit tests).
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
  fetchRepoReadme,
  fetchRepoMeta,
  GitHubNotFoundError,
  GitHubRateLimitError,
  GitHubServerError,
  summarizeGitHubError,
  MAX_README_BYTES,
  README_TRUNCATED_MARKER,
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

  it('throws GitHubServerError on 5xx with a Retry-After header (IF-02-01)', async () => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
    mocks.reposGet.mockRejectedValue(
      makeOctokitError(503, 'Service Unavailable', { 'retry-after': '120' }),
    );

    const before = Date.now();
    try {
      await fetchRepoMetaById({ owner: 'facebook', name: 'react' });
      throw new Error('expected throw');
    } catch (err) {
      expect(err).toBeInstanceOf(GitHubServerError);
      if (err instanceof GitHubServerError) {
        expect(err.status).toBe(503);
        // Retry-After: 120 → retryAfter ≈ now + 120s
        const offset = err.retryAfter.getTime() - before;
        expect(offset).toBeGreaterThanOrEqual(119_000);
        expect(offset).toBeLessThanOrEqual(125_000);
      }
    }
  });

  it('falls back to +60s when a 5xx has no Retry-After header (IF-02-01)', async () => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
    mocks.reposGet.mockRejectedValue(makeOctokitError(500, 'Internal Server Error'));

    const before = Date.now();
    try {
      await fetchRepoMetaById({ owner: 'facebook', name: 'react' });
      throw new Error('expected throw');
    } catch (err) {
      expect(err).toBeInstanceOf(GitHubServerError);
      if (err instanceof GitHubServerError) {
        expect(err.status).toBe(500);
        const offset = err.retryAfter.getTime() - before;
        expect(offset).toBeGreaterThanOrEqual(59_000);
        expect(offset).toBeLessThanOrEqual(65_000);
      }
    }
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

/* ────────────────────────────────────────────────────────────────────────── */
/*  M11-T2 — fetchRepoReadme (independent endpoint) + readme cap               */
/* ────────────────────────────────────────────────────────────────────────── */

describe('fetchRepoReadme (M11-T2) — independent endpoint', () => {
  function makeReadmeResponse(b64: string) {
    // `getReadme` returns a `data` envelope with a base64 `content` field
    // and metadata (`name`, `path`, `encoding`, etc.). We only need
    // `content` for the read path, but mirroring the real shape keeps
    // the test honest if the consumer ever inspects other fields.
    return {
      data: {
        name: 'README.md',
        path: 'README.md',
        sha: 'abc',
        size: b64.length,
        url: 'https://api.github.com/repos/foo/bar/readme',
        html_url: 'https://github.com/foo/bar/blob/main/README.md',
        download_url: 'https://raw.githubusercontent.com/foo/bar/main/README.md',
        type: 'file',
        content: b64,
        encoding: 'base64',
        _links: { self: '', git: '', html: '' },
      },
    };
  }

  beforeEach(() => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
  });

  it('uses the getReadme endpoint directly, not via fetchRepoMeta', async () => {
    // The whole point of the M11-T2 split is that fetchRepoReadme is
    // a STANDALONE API call. We assert that `repos.get` /
    // `repos.listLanguages` are NEVER called — the readme path is
    // one API call, period. This is the contract that lets the
    // server action fire both calls in parallel.
    const b64 = Buffer.from('# Hello\nA library', 'utf8').toString('base64');
    mocks.reposGetReadme.mockResolvedValue(makeReadmeResponse(b64));

    const out = await fetchRepoReadme('facebook', 'react');
    expect(out).toBe('# Hello\nA library');
    // The readme-only call must NOT touch the meta or languages endpoints.
    expect(mocks.reposGet).not.toHaveBeenCalled();
    expect(mocks.reposListLanguages).not.toHaveBeenCalled();
    // And it does touch the readme endpoint exactly once.
    expect(mocks.reposGetReadme).toHaveBeenCalledTimes(1);
    expect(mocks.reposGetReadme).toHaveBeenCalledWith({
      owner: 'facebook',
      repo: 'react',
    });
  });

  it('returns an empty string when the repo has no README (404)', async () => {
    // `safeCall` swallows 404 and returns null — `fetchRepoReadme`
    // translates that to "" (NOT null) so the caller can treat
    // "missing README" and "empty README" identically.
    mocks.reposGetReadme.mockRejectedValue(makeOctokitError(404, 'Not Found'));
    const out = await fetchRepoReadme('facebook', 'no-readme');
    expect(out).toBe('');
  });

  it('returns the full decoded README, no 2KB cap', async () => {
    // A 50KB README — the legacy ≤2KB seed would clip it. M11-T2
    // returns the full content (subject only to the MAX_README_BYTES
    // safety net, which 50KB is well under).
    const full = 'A'.repeat(50 * 1024);
    const b64 = Buffer.from(full, 'utf8').toString('base64');
    mocks.reposGetReadme.mockResolvedValue(makeReadmeResponse(b64));

    const out = await fetchRepoReadme('facebook', 'react');
    expect(out.length).toBe(full.length);
    expect(out).toBe(full);
  });

  it('truncates at MAX_README_BYTES with a <!-- truncated --> marker', async () => {
    // 600KB README — over the 512KB cap. The safety net clips and
    // appends a marker so the LLM tagger can tell the input is
    // incomplete. The marker is part of the public contract.
    const oversize = 'x'.repeat(600 * 1024);
    const b64 = Buffer.from(oversize, 'utf8').toString('base64');
    mocks.reposGetReadme.mockResolvedValue(makeReadmeResponse(b64));

    const out = await fetchRepoReadme('facebook', 'react');
    expect(out).toContain(README_TRUNCATED_MARKER);
    // Cap is in characters (UTF-16 code units), with the marker added
    // on top. 600KB > 512KB so the cap MUST have triggered.
    expect(out.length).toBeLessThan(MAX_README_BYTES + 100);
    // And the head of the body must be the original payload — no
    // garbage was prepended.
    expect(out.startsWith('x'.repeat(1024))).toBe(true);
  });
});

describe('fetchRepoMetaById (M11-T2) — readme is no longer truncated to 2KB', () => {
  beforeEach(() => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
  });

  it('returns the full readme on the meta payload (no 2KB clip)', async () => {
    // Mock the standard 3-call meta flow: `get` (core), `listLanguages`,
    // and `getReadme` (with the readme field).
    mocks.reposGet.mockResolvedValue({
      data: {
        name: 'react',
        full_name: 'facebook/react',
        html_url: 'https://github.com/facebook/react',
        description: 'A library for building UIs',
        stargazers_count: 1000,
        forks_count: 200,
        subscribers_count: 50,
        open_issues_count: 5,
        language: 'JavaScript',
        license: { spdx_id: 'MIT' },
        created_at: '2013-05-24T00:00:00Z',
        pushed_at: '2025-01-01T00:00:00Z',
        default_branch: 'main',
        topics: ['ui'],
        size: 0,
      },
    });
    mocks.reposListLanguages.mockResolvedValue({ data: { JavaScript: 1000 } });
    // 50KB readme — the legacy `slice(0, 2000)` would have left the
    // first 2KB only. The M11-T2 contract is "full file", so the
    // returned meta must carry all 50KB.
    const full = 'A'.repeat(50 * 1024);
    const b64 = Buffer.from(full, 'utf8').toString('base64');
    mocks.reposGetReadme.mockResolvedValue({
      data: { name: 'README.md', content: b64, encoding: 'base64' },
    });

    const meta = await fetchRepoMetaById({ owner: 'facebook', name: 'react' });
    expect(meta.readme.length).toBe(full.length);
    expect(meta.readme).toBe(full);
  });
});

describe('fetchRepoMeta — skipReadme option (M11-T2)', () => {
  beforeEach(() => {
    mocks.reposGet.mockReset();
    mocks.reposListLanguages.mockReset();
    mocks.reposGetReadme.mockReset();
  });

  it('skips the getReadme call when skipReadme=true', async () => {
    // The server action uses skipReadme=true for the parallel-fetch
    // path: it does NOT want fetchRepoMeta to also fetch the readme
    // (that's the job of the parallel fetchRepoReadme call).
    mocks.reposGet.mockResolvedValue({
      data: {
        name: 'react',
        full_name: 'facebook/react',
        html_url: 'https://github.com/facebook/react',
        description: 'A library',
        stargazers_count: 0,
        forks_count: 0,
        subscribers_count: 0,
        open_issues_count: 0,
        language: 'JavaScript',
        license: { spdx_id: 'MIT' },
        created_at: '',
        pushed_at: '',
        default_branch: 'main',
        topics: [],
        size: 0,
      },
    });
    mocks.reposListLanguages.mockResolvedValue({ data: { JavaScript: 1 } });

    const meta = await fetchRepoMeta('facebook/react', { skipReadme: true });
    // readme field is empty (the fetch was skipped), and the readme
    // endpoint was NOT called.
    expect(meta.readme).toBe('');
    expect(mocks.reposGetReadme).not.toHaveBeenCalled();
  });
});
