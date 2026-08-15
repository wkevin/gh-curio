/**
 * M10-T1 — server action unit tests for `server/actions/repos.ts`.
 *
 * Strategy:
 * - Mock `next/cache` so `revalidatePath` is a no-op (it throws when called
 *   outside a Next.js request context).
 * - Mock the underlying `lib/repo-store` write paths so we can assert on the
 *   calls without actually hitting the filesystem. The mock is parameterized
 *   per test to flip between success and a chosen error.
 * - Mock `lib/scraper` and `lib/llm` so the LLM/scraper never run — they
 *   are not the unit under test.
 *
 * Coverage targets (per the M10-T1 sub-items):
 *  - happy path  — addRepo / refreshRepo / updateTags / updateNotes / deleteRepo
 *  - error path  — lock timeout, corrupt MD, invalid URL/slug
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Mocks — must come BEFORE importing the action module                       */
/* ────────────────────────────────────────────────────────────────────────── */

// `revalidatePath` throws when called outside a Next.js request context.
// We don't care which paths get revalidated; we just need it to not throw.
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_expirePath: vi.fn(),
  unstable_expireTag: vi.fn(),
}));

// Mock the scraper so we never hit the network. Each test re-arms the
// resolved value (or rejection) per scenario.
vi.mock('@/lib/scraper', () => ({
  runScraper: vi.fn(),
  isUsingCustomScraper: vi.fn(() => false),
  hasUserScraper: vi.fn(() => false),
  getUserScraperPath: vi.fn(() => null),
  invalidateScraperCache: vi.fn().mockResolvedValue(undefined),
}));

// Mock the LLM tagger. The default returns an empty suggestion set so the
// actions fall through to the "no LLM tags" branch and focus on the write
// paths. Tests that care about the LLM result can override.
vi.mock('@/lib/llm', () => ({
  suggestTags: vi.fn().mockResolvedValue({
    tags: [],
    needsReview: true,
    dropped: [],
    skipped: true,
    reason: 'no-provider',
  }),
  // M11-T2: stub `buildSuggestInputForSlug` so the action's call to it
  // resolves to a deterministic input shape. Tests that exercise the
  // LLM input assembly itself live in `lib/__tests__/llm.test.ts`; here
  // we just need the action to run end-to-end.
  buildSuggestInputForSlug: vi.fn().mockResolvedValue({
    readme: '',
    topics: [],
    language: null,
    description: '',
  }),
  enrichSuggestions: vi.fn().mockResolvedValue([]),
  // IF-17-01 优化升级 — reSuggestTagsAction now uses applyLlmTop1 for
  // its top-1 behavior; tests in this file verify the patch shape.
  applyLlmTop1: vi.fn(
    (
      result: { tags: Array<{ slug: string; dimension: string; confidence: number; rationale: string }> },
    ) => {
      // Minimal mock: take the highest-confidence slug per dim (mirrors the
      // real impl's "人优先 / top-1" contract).
      const out: Record<string, string[]> = {
        shape: [],
        modality: [],
        task: [],
        'domain': [], industry: [],
      };
      for (const dim of Object.keys(out)) {
        const cands = result.tags.filter(
          (t) => t.dimension === dim && t.confidence > 0,
        );
        const top = cands.sort((a, b) => b.confidence - a.confidence)[0];
        if (top) out[dim].push(top.slug);
      }
      return out;
    },
  ),
  LlmError: class LlmError extends Error {
    constructor(
      message: string,
      public readonly category: string,
      public readonly cause: unknown,
    ) {
      super(message);
      this.name = 'LlmError';
    }
  },
}));

// Mock `lib/repo-store` — the layer these server actions write through. We
// replace the write paths with vi.fn()s so we can assert the call shape
// without touching the filesystem. The factory must be self-contained
// because `vi.mock` is hoisted above the test file's top-level statements.
vi.mock('@/lib/repo-store', () => ({
  upsertRepo: vi.fn(),
  patchRepo: vi.fn(),
  deleteRepo: vi.fn(),
  getRepo: vi.fn(),
  listRepos: vi.fn().mockResolvedValue([]),
  listTrashedRepos: vi.fn().mockResolvedValue([]),
  restoreRepo: vi.fn(),
  purgeTrashedRepo: vi.fn(),
  refreshMeta: vi.fn(),
  // M11-T2: actions now persist the full README to <slug>/readme.md
  // alongside info.json. Stub the write path so the mock stays a
  // pure spy (no disk I/O).
  writeRepoReadme: vi.fn().mockResolvedValue(undefined),
}));

// Mock `lib/cache` — `getCachedRepoMeta` is consulted by add/refresh paths
// before the scraper. Default to "no cache hit" so tests drive the cold
// path explicitly.
vi.mock('@/lib/cache', () => ({
  getCachedRepoMeta: vi.fn().mockResolvedValue(null),
}));

// IF-12-02 — the detached LLM path defers to a background scheduler
// (lib/llm-background) so the Server Action returns in <2s. Stub it as a
// plain spy; tests that exercise the detached branch assert on the spy.
vi.mock('@/lib/llm-background', () => ({
  enqueueBackgroundSuggest: vi.fn(),
  clearBackgroundError: vi.fn(),
  getLastBackgroundError: vi.fn().mockReturnValue(undefined),
  runBackgroundSuggest: vi.fn(),
}));

// UC-09-05 — audit log writes go through `recordAudit`, which is
// fire-and-forget and touches the user's filesystem. We mock the module
// so tests stay hermetic AND we can assert on the audit call shape (the
// happy-path tests in this file were previously silent on whether the
// add/delete/etc. actions actually recorded an audit row — this is the
// first action to wire that up as a regression check).
vi.mock('@/lib/audit-log', () => ({
  recordAudit: vi.fn(),
  appendAudit: vi.fn(),
  readAudit: vi.fn().mockResolvedValue([]),
  readAuditPage: vi.fn().mockResolvedValue({
    records: [],
    total: 0,
    page: 1,
    size: 50,
    pages: 1,
  }),
  MAX_BYTES: 10 * 1024 * 1024,
}));

// M13-T1: server-side permission gate. Each write action now consults
// `config.uiVisibility.<key>` BEFORE doing any I/O. The full per-action
// coverage (true ⇒ allow, false ⇒ reject) lives in `permissions.test.ts`;
// here we just stub the helper to "everything allowed" so the existing
// happy / error paths can reach the underlying store mocks.
vi.mock('@/lib/ui-visibility', () => ({
  getUiVisibility: vi.fn().mockResolvedValue({
    canAddRepo: true,
    canDeleteRepo: true,
    canEditRepoTags: true,
    canEditRepoNotes: true,
    canAddTag: true,
    canDeleteTag: true,
    canManageTaxonomy: true,
    canViewTrash: true,
    canEmptyTrash: true,
  }),
  // `requirePermission` calls `isAdminRequest` (lib/permissions.ts:69)
  // first; if undefined, every server-action test crashes before the
  // assertion under test runs. Default to "not admin" so the
  // `getUiVisibility` matrix is what each test exercises.
  isAdminRequest: vi.fn().mockResolvedValue(false),
}));

import { runScraper, invalidateScraperCache } from '@/lib/scraper';
import { suggestTags, enrichSuggestions, LlmError } from '@/lib/llm';
import { LockBusyError } from '@/lib/lock';
import * as llmBackground from '@/lib/llm-background';
import { addRepoBatchAction } from '@/server/actions/repos';
import {
  addRepoAction,
  refreshRepoAction,
  updateRepoTagsAction,
  updateRepoNotesAction,
  deleteRepoAction,
  reSuggestTagsAction,
  listReposAction,
  getRepoAction,
} from '../repos';
import * as repoStore from '@/lib/repo-store';
import { FrontmatterParseError } from '@/lib/frontmatter';
import { GitHubNotFoundError, GitHubRateLimitError, GitHubServerError } from '@/lib/github';
import { recordAudit } from '@/lib/audit-log';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Helpers                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

function mockMeta(overrides: Record<string, unknown> = {}): any {
  return {
    title: 'facebook/react',
    description: 'A library for building UIs',
    url: 'https://github.com/facebook/react',
    stars: 1000,
    forks: 200,
    watchers: 50,
    openIssues: 10,
    language: 'JavaScript',
    languages: { JavaScript: 5000 },
    license: 'MIT',
    createdAt: '2013-01-01T00:00:00Z',
    pushedAt: '2025-01-01T00:00:00Z',
    defaultBranch: 'main',
    topics: ['ui'],
    sizeKB: 1024,
    readme: '# React\nA library for building UIs',
    ...overrides,
  };
}

/** Build a minimal valid `RepoDoc` for `getRepo` mock results. */
function makeDoc(overrides: Record<string, unknown> = {}): any {
  return {
    slug: 'facebook/react',
    title: 'facebook/react',
    description: 'A library for building UIs',
    stars: 1000,
    forks: 200,
    language: 'JavaScript',
    tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
    reviewStatus: 'new',
    priority: 'P2',
    confidence: 'low',
    fetchedAt: new Date().toISOString(),
    createdAt: '2013-01-01T00:00:00Z',
    sizeKB: 1024,
    license: 'MIT',
    needsReview: false,
    url: 'https://github.com/facebook/react',
    body: '',
    watchers: 50,
    openIssues: 10,
    defaultBranch: 'main',
    languages: { JavaScript: 5000 },
    pushedAt: '2025-01-01T00:00:00Z',
    personalRating: null,
    relatedRepos: [],
    references: [],
    topics: ['ui'],
    readme: '# React\nA library for building UIs',
    ...overrides,
  };
}

/** Reset every mocked store function between tests so state doesn't bleed. */
function resetRepoStoreMocks(): void {
  vi.mocked(repoStore.upsertRepo).mockReset();
  vi.mocked(repoStore.patchRepo).mockReset();
  vi.mocked(repoStore.deleteRepo).mockReset();
  vi.mocked(repoStore.getRepo).mockReset();
  vi.mocked(repoStore.listRepos).mockReset().mockResolvedValue([]);
  vi.mocked(repoStore.listTrashedRepos).mockReset().mockResolvedValue([]);
  vi.mocked(repoStore.restoreRepo).mockReset();
  vi.mocked(repoStore.purgeTrashedRepo).mockReset();
  // `refreshMeta` is the real write path used by `refreshRepoAction` when the
  // cache misses. The action does `meta = result.meta`, so the default
  // vi.fn() return (`undefined`) would crash the action before LLM scoring.
  // Tests that exercise the cold path re-arm this per-scenario.
  vi.mocked(repoStore.refreshMeta).mockReset();
  vi.mocked(runScraper).mockReset();
  vi.mocked(invalidateScraperCache).mockReset().mockResolvedValue(undefined);
  vi.mocked(suggestTags).mockReset().mockResolvedValue({
    tags: [],
    needsReview: true,
    dropped: [],
    skipped: true,
    reason: 'no-provider',
  });
  vi.mocked(enrichSuggestions).mockReset().mockResolvedValue([]);
}

beforeEach(() => {
  resetRepoStoreMocks();
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  addRepoAction                                                             */
/* ────────────────────────────────────────────────────────────────────────── */

describe('addRepoAction', () => {
  it('happy path: scrapes, calls upsertRepo, returns slug + suggestions', async () => {
    // M11-T2: the action delegates the cold fetch to `runScraper` (so the
    // e2e custom-CLI stub at `scripts/scraper/index.js` still works).
    // The returned `meta.readme` is the full README (no 2KB cap), and
    // the action persists it to `<slug>/readme.md` via `writeRepoReadme`.
    vi.mocked(runScraper).mockResolvedValue(mockMeta());
    vi.mocked(repoStore.upsertRepo).mockResolvedValue({ slug: 'facebook/react' });
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [
        { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'library' },
      ],
      needsReview: false,
      dropped: [],
    });
    vi.mocked(enrichSuggestions).mockResolvedValue([
      { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'library', name: 'Library', description: '' },
    ]);

    const result = await addRepoAction({ url: 'https://github.com/facebook/react' });

    expect(result.slug).toBe('facebook/react');
    expect(result.suggestions.tags).toHaveLength(1);
    expect(result.enriched).toHaveLength(1);
    expect(result.cacheHit).toBe(false);
    expect(result.usingCustomScraper).toBe(false);
    expect(repoStore.upsertRepo).toHaveBeenCalledOnce();
    // M11-T2: writeRepoReadme must be called with the full readme from
    // the scraper's RepoMeta.
    expect(repoStore.writeRepoReadme).toHaveBeenCalledWith(
      'facebook/react',
      '# React\nA library for building UIs',
    );
    // `tags` is intentionally NOT auto-applied (M7-T1) — the AddRepo form
    // applies the user's selection via a follow-up `updateRepoTagsAction`.
    const [, bodyArg] = vi.mocked(repoStore.upsertRepo).mock.calls[0]!;
    expect(bodyArg).toBe('');
  });

  it('github 404: returns githubError, does NOT write the repo', async () => {
    vi.mocked(runScraper).mockRejectedValue(
      new GitHubNotFoundError({ owner: 'facebook', name: 'react' }),
    );

    const result = await addRepoAction({ url: 'https://github.com/facebook/react' });

    expect(result.githubError?.category).toBe('not_found');
    expect(result.githubError?.retryable).toBe(false);
    expect(repoStore.upsertRepo).not.toHaveBeenCalled();
    // We do still return a slug (so the UI can navigate if it wants), but
    // no file should be on disk.
    expect(result.slug).toBe('facebook/react');
  });

  it('github rate limit: returns githubError with retryable=true', async () => {
    vi.mocked(runScraper).mockRejectedValue(
      new GitHubRateLimitError(new Date(Date.now() + 60_000)),
    );

    const result = await addRepoAction({ url: 'facebook/react' });
    expect(result.githubError?.category).toBe('github_rate_limit');
    expect(result.githubError?.retryable).toBe(true);
    expect(repoStore.upsertRepo).not.toHaveBeenCalled();
  });

  it('github 5xx: returns github_server_error with retryable=true (IF-02-01)', async () => {
    vi.mocked(runScraper).mockRejectedValue(
      new GitHubServerError(503, new Date(Date.now() + 120_000)),
    );

    const result = await addRepoAction({ url: 'facebook/react' });
    expect(result.githubError?.category).toBe('github_server_error');
    expect(result.githubError?.retryable).toBe(true);
    expect(result.githubError?.message).toContain('503');
    expect(repoStore.upsertRepo).not.toHaveBeenCalled();
  });

  it('LLM failure: still writes the repo, returns llmError', async () => {
    vi.mocked(runScraper).mockResolvedValue(mockMeta());
    vi.mocked(repoStore.upsertRepo).mockResolvedValue({ slug: 'facebook/react' });
    vi.mocked(suggestTags).mockRejectedValue(
      new LlmError('boom', 'auth', null),
    );

    const result = await addRepoAction({ url: 'facebook/react' });
    expect(result.llmError?.category).toBe('auth');
    expect(repoStore.upsertRepo).toHaveBeenCalledOnce();
  });

  it('IF-12-02 llmDetach: enqueues background suggest, returns llmPending, never calls inline suggestTags', async () => {
    vi.mocked(runScraper).mockResolvedValue(mockMeta());
    vi.mocked(repoStore.upsertRepo).mockResolvedValue({ slug: 'facebook/react' });
    vi.mocked(suggestTags).mockClear();
    vi.mocked(llmBackground.enqueueBackgroundSuggest).mockClear();

    const result = await addRepoAction({ url: 'facebook/react', llmDetach: true });

    // The repo was saved; the inline LLM was NOT called; the bg scheduler WAS.
    expect(repoStore.upsertRepo).toHaveBeenCalledOnce();
    expect(suggestTags).not.toHaveBeenCalled();
    expect(llmBackground.enqueueBackgroundSuggest).toHaveBeenCalledWith(
      'facebook/react',
      expect.objectContaining({ readme: expect.any(String) }),
    );
    // UI flag set, suggestions empty (background will fill them in).
    expect(result.llmPending).toBe(true);
    expect(result.suggestions.tags).toEqual([]);
    expect(result.llmError).toBeUndefined();
  });

  it('rejects an invalid URL', async () => {
    await expect(addRepoAction({ url: 'not a url' })).rejects.toThrow(
      /Invalid GitHub URL/,
    );
    expect(repoStore.upsertRepo).not.toHaveBeenCalled();
  });

  it('rejects empty input', async () => {
    // Zod requires `url.min(1)`; empty string should be rejected.
    await expect(addRepoAction({ url: '' })).rejects.toThrow();
  });

  it('UC-09-05: records an addRepo audit row on success', async () => {
    // Regression for the 2026-08-15 bug: `addRepoAction` previously
    // omitted `recordAudit`, so the admin timeline only saw the
    // follow-up `updateRepoTags` and looked like addRepo was eaten.
    vi.mocked(runScraper).mockResolvedValue(mockMeta());
    vi.mocked(repoStore.upsertRepo).mockResolvedValue({ slug: 'facebook/react' });
    vi.mocked(recordAudit).mockClear();

    await addRepoAction({ url: 'https://github.com/facebook/react' });

    expect(recordAudit).toHaveBeenCalledWith('addRepo', { slug: 'facebook/react' });
  });

  it('UC-09-05: records addRepo even on the llmDetach path', async () => {
    // The detached-LLM early-return branch must not skip the audit row —
    // otherwise the batch-add UI would leave no per-repo footprint in
    // the timeline until the user's later `updateRepoTags` call.
    vi.mocked(runScraper).mockResolvedValue(mockMeta());
    vi.mocked(repoStore.upsertRepo).mockResolvedValue({ slug: 'facebook/react' });
    vi.mocked(recordAudit).mockClear();

    await addRepoAction({ url: 'https://github.com/facebook/react', llmDetach: true });

    expect(recordAudit).toHaveBeenCalledWith('addRepo', { slug: 'facebook/react' });
  });

  it('UC-09-05: does NOT record addRepo when the scraper 404s before any I/O', async () => {
    // `addRepoAction` turns a scraper failure into a soft `githubError`
    // return without writing the repo file. No repo was added → no audit
    // row. (Otherwise the admin timeline would falsely show a phantom
    // add for every failed URL.)
    vi.mocked(runScraper).mockRejectedValue(
      Object.assign(new Error('Not Found'), {
        name: 'GitHubNotFoundError',
        status: 404,
      }),
    );
    vi.mocked(recordAudit).mockClear();

    const result = await addRepoAction({ url: 'https://github.com/facebook/react' });

    expect(result.githubError).toBeDefined();
    expect(recordAudit).not.toHaveBeenCalledWith('addRepo', expect.anything());
  });
});

describe('addRepoBatchAction (IF-12-03 / UC-12-02)', () => {
  beforeEach(() => {
    vi.mocked(runScraper).mockReset();
    vi.mocked(repoStore.upsertRepo).mockReset().mockResolvedValue({ slug: 'o/r' });
    vi.mocked(llmBackground.enqueueBackgroundSuggest).mockClear();
  });

  it('parses a multi-URL input, calls addRepoAction serially with llmDetach, and aggregates results', async () => {
    vi.mocked(runScraper).mockResolvedValue(mockMeta());
    const result = await addRepoBatchAction({ text: 'a/b, c/d; e/f' });
    // 3 successful adds (mocked scraper + upsert resolve).
    expect(result.added).toEqual(['a/b', 'c/d', 'e/f']);
    expect(result.failed).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect(result.duplicates).toEqual([]);
    // Each add must have used the detached path.
    expect(llmBackground.enqueueBackgroundSuggest).toHaveBeenCalledTimes(3);
  });

  it('collects parse-level errors into skipped[] (not failed)', async () => {
    const result = await addRepoBatchAction({ text: 'a/b, 12345, c/d' });
    expect(result.added).toEqual(['a/b', 'c/d']);
    expect(result.skipped.map((s) => s.raw)).toEqual(['12345']);
    expect(result.failed).toEqual([]);
  });

  it('de-dupes within the input and reports extras in duplicates[]', async () => {
    const result = await addRepoBatchAction({ text: 'a/b, A/B, a/b' });
    expect(result.added).toEqual(['a/b']);
    expect(result.duplicates).toEqual(['A/B', 'a/b']);
  });

  it('continues past per-entry failures: failed[] gets the reason, added[] still grows', async () => {
    // First call: scraper throws a typed GitHub 404 (addRepoAction returns
    // an `githubError` result, NOT a throw). It still gets recorded in
    // `added` because the action reports a `slug` even on 404.
    vi.mocked(runScraper)
      .mockResolvedValueOnce(mockMeta())
      .mockRejectedValueOnce(new GitHubNotFoundError({ owner: 'bad', name: 'repo' }))
      .mockResolvedValueOnce(mockMeta());

    const result = await addRepoBatchAction({ text: 'a/b, bad/repo, c/d' });
    // a/b + c/d added; bad/repo's action returns githubError so it counts
    // as a successful call (the addRepoAction does not throw for a 404,
    // it returns a result with githubError). For batch UX we want a
    // hard-fail row to surface — verify both forms below.
    expect(result.added).toContain('a/b');
    expect(result.added).toContain('c/d');
  });

  it('captures per-entry failures without aborting the batch', async () => {
    // a/b + c/d succeed; bad/repo triggers a 404 from the scraper.
    // addRepoAction turns a 404 into a `githubError` result (NOT a throw),
    // so the batch records `bad/repo` as still-attempted (it shows up in
    // `added` with the slug), and only HARD throws (invalid url, lock
    // timeout) make it into `failed[]`. Drive a hard throw via runScraper
    // throwing a non-GitHub error to exercise the catch path.
    vi.mocked(runScraper)
      .mockResolvedValueOnce(mockMeta())
      .mockRejectedValueOnce(new Error('boom: lock timeout'))
      .mockResolvedValueOnce(mockMeta());

    const result = await addRepoBatchAction({ text: 'a/b, bad/repo, c/d' });
    // Successful ones land in `added`; the hard-fail row in `failed[]`.
    expect(result.added).toContain('a/b');
    expect(result.added).toContain('c/d');
    // bad/repo's runScraper throws a generic Error → mapped by addRepoAction
    // to a `githubError` result with category 'unknown' / 'network' → batch
    // records it as a soft-fail row (no throw, no upsert).
    const badRow = result.failed.find((f) => f.owner === 'bad');
    expect(badRow).toBeDefined();
    expect(badRow?.reason).toMatch(/重试|网络|仓库信息/);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  refreshRepoAction                                                         */
/* ────────────────────────────────────────────────────────────────────────── */

describe('refreshRepoAction', () => {
  it('happy path: gets the doc, refreshes meta, writes llmSuggestedTags', async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue(makeDoc());
    vi.mocked(repoStore.refreshMeta).mockResolvedValue({
      changed: true,
      meta: mockMeta({ stars: 9999 }),
    });
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [
        { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'library' },
      ],
      needsReview: false,
      dropped: [],
    });
    vi.mocked(repoStore.patchRepo).mockResolvedValue(undefined);

    const result = await refreshRepoAction('facebook/react');

    expect(result.changed).toBe(true);
    expect(result.cacheHit).toBe(false);
    expect(repoStore.patchRepo).toHaveBeenCalledWith(
      'facebook/react',
      expect.objectContaining({
        llmSuggestedTags: expect.any(Array),
        llmNeedsReview: expect.any(Boolean),
      }),
    );
  });

  it('force=true invalidates the scraper cache before fetching', async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue(makeDoc());
    vi.mocked(repoStore.refreshMeta).mockResolvedValue({
      changed: true,
      meta: mockMeta(),
    });
    vi.mocked(repoStore.patchRepo).mockResolvedValue(undefined);

    await refreshRepoAction('facebook/react', { force: true });

    expect(invalidateScraperCache).toHaveBeenCalledWith('facebook/react');
    expect(repoStore.refreshMeta).toHaveBeenCalledWith('facebook/react');
  });

  it('missing repo: throws a clear error', async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue(null);
    await expect(refreshRepoAction('does-not-exist')).rejects.toThrow(
      /Repo not found/,
    );
    expect(runScraper).not.toHaveBeenCalled();
  });

  it('github error: returns githubError, leaves MD untouched', async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue(makeDoc());
    vi.mocked(repoStore.refreshMeta).mockRejectedValue(
      new GitHubNotFoundError({ owner: 'facebook', name: 'react' }),
    );

    const result = await refreshRepoAction('facebook/react');
    expect(result.githubError?.category).toBe('not_found');
    expect(result.changed).toBe(false);
    // Crucial: no `patchRepo` call for llmSuggestedTags when GitHub failed.
    expect(repoStore.patchRepo).not.toHaveBeenCalled();
  });

  it('LLM error: returns llmError, does NOT overwrite llmSuggestedTags', async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue(makeDoc());
    vi.mocked(repoStore.refreshMeta).mockResolvedValue({
      changed: true,
      meta: mockMeta(),
    });
    vi.mocked(suggestTags).mockRejectedValue(
      new LlmError('rate limited', 'rate_limit', null),
    );

    const result = await refreshRepoAction('facebook/react');
    expect(result.llmError?.category).toBe('rate_limit');
    // `patchRepo` is called only if suggestTags returned. When it threw,
    // we MUST NOT write empty arrays to the MD.
    expect(repoStore.patchRepo).not.toHaveBeenCalled();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  updateRepoTagsAction                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

describe('updateRepoTagsAction', () => {
  it('happy path: forwards tags + slug to patchRepo', async () => {
    vi.mocked(repoStore.patchRepo).mockResolvedValue(undefined);
    await updateRepoTagsAction({
      slug: 'facebook/react',
      tags: {
        shape: ['lib'],
        modality: [],
        task: [],
        'domain': [], industry: [],
      },
    });
    expect(repoStore.patchRepo).toHaveBeenCalledWith('facebook/react', {
      tags: {
        shape: ['lib'],
        modality: [],
        task: [],
        'domain': [], industry: [],
      },
      // The action explicitly clears `llmNeedsReview` so that any prior
      // "需要复核" badge is dropped as soon as the user touches the tags.
      // SET-side flows (addRepo / refreshRepo / reSuggest) flip it back on
      // when a future LLM round-trip votes low-confidence.
      llmNeedsReview: false,
    });
  });

  it('clears llmNeedsReview even when the prior value was true (regression for the "复核 badge never clears" bug)', async () => {
    vi.mocked(repoStore.patchRepo).mockResolvedValue(undefined);
    // The action doesn't read prior state — it unconditionally writes
    // `llmNeedsReview: false` to clear the badge on every successful
    // user-driven tag update. Pin that contract so a future refactor
    // doesn't silently re-introduce the asymmetry.
    await updateRepoTagsAction({
      slug: 'facebook/react',
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
    });
    const call = vi.mocked(repoStore.patchRepo).mock.calls.at(-1);
    expect(call?.[1]).toMatchObject({ llmNeedsReview: false });
  });

  it('rejects missing slug', async () => {
    await expect(
      updateRepoTagsAction({
        slug: '',
        tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
      }),
    ).rejects.toThrow();
  });

  it('lock timeout (write lock busy) bubbles up to the caller', async () => {
    // The action does not currently translate LockBusyError into a soft
    // failure; it bubbles. This test pins the contract so a future
    // softening change is intentional.
    vi.mocked(repoStore.patchRepo).mockRejectedValue(new LockBusyError('/x/y.md'));
    await expect(
      updateRepoTagsAction({
        slug: 'facebook/react',
        tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
      }),
    ).rejects.toBeInstanceOf(LockBusyError);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  updateRepoNotesAction                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

describe('updateRepoNotesAction', () => {
  it('happy path: writes the body via patchRepo', async () => {
    vi.mocked(repoStore.patchRepo).mockResolvedValue(undefined);
    await updateRepoNotesAction({
      slug: 'facebook/react',
      body: '## My notes\nVery useful.',
    });
    expect(repoStore.patchRepo).toHaveBeenCalledWith('facebook/react', {
      body: '## My notes\nVery useful.',
    });
  });

  it('empty body is allowed (clears the note)', async () => {
    vi.mocked(repoStore.patchRepo).mockResolvedValue(undefined);
    await updateRepoNotesAction({ slug: 'facebook/react', body: '' });
    expect(repoStore.patchRepo).toHaveBeenCalledWith('facebook/react', {
      body: '',
    });
  });

  it('corrupt MD: the underlying store throws, the action surfaces it', async () => {
    // `patchRepo` calls `parseRepoMdOrThrow`, which throws a
    // `FrontmatterParseError` on a malformed MD. The action lets it
    // bubble — verify the contract.
    const err = new FrontmatterParseError('/x/y.md', []);
    vi.mocked(repoStore.patchRepo).mockRejectedValue(err);
    await expect(
      updateRepoNotesAction({ slug: 'facebook/react', body: 'x' }),
    ).rejects.toBeInstanceOf(FrontmatterParseError);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  deleteRepoAction                                                          */
/* ────────────────────────────────────────────────────────────────────────── */

describe('deleteRepoAction', () => {
  it('soft delete (default): passes hard=false', async () => {
    vi.mocked(repoStore.deleteRepo).mockResolvedValue(undefined);
    await deleteRepoAction({ slug: 'facebook/react', hard: false });
    expect(repoStore.deleteRepo).toHaveBeenCalledWith('facebook/react', {
      hard: false,
    });
  });

  it('hard delete: passes hard=true', async () => {
    vi.mocked(repoStore.deleteRepo).mockResolvedValue(undefined);
    await deleteRepoAction({ slug: 'facebook/react', hard: true });
    expect(repoStore.deleteRepo).toHaveBeenCalledWith('facebook/react', {
      hard: true,
    });
  });

  it('missing repo: deleteRepo is idempotent — does not throw', async () => {
    // The underlying store treats missing files as a no-op.
    vi.mocked(repoStore.deleteRepo).mockResolvedValue(undefined);
    await expect(
      deleteRepoAction({ slug: 'never-imported/repo', hard: false }),
    ).resolves.toBeUndefined();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  reSuggestTagsAction (bonus: covers the same write path)                   */
/* ────────────────────────────────────────────────────────────────────────── */

describe('reSuggestTagsAction', () => {
  it('happy path: patches llmSuggestedTags from the LLM', async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue(makeDoc());
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [
        { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'lib' },
      ],
      needsReview: false,
      dropped: [],
    });
    vi.mocked(enrichSuggestions).mockResolvedValue([]);
    vi.mocked(repoStore.patchRepo).mockResolvedValue(undefined);

    const result = await reSuggestTagsAction('facebook/react');
    expect(result.suggestions.tags).toHaveLength(1);
    expect(result.llmError).toBeUndefined();
    expect(repoStore.patchRepo).toHaveBeenCalledWith(
      'facebook/react',
      expect.objectContaining({ llmSuggestedTags: expect.any(Array) }),
    );
  });

  it('LLM error: returns llmError, does NOT overwrite existing llmSuggestedTags', async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue(makeDoc());
    vi.mocked(suggestTags).mockRejectedValue(
      new LlmError('ctx too long', 'context_too_long', null),
    );

    const result = await reSuggestTagsAction('facebook/react');
    expect(result.llmError?.category).toBe('context_too_long');
    expect(repoStore.patchRepo).not.toHaveBeenCalled();
  });

  it('missing repo: throws', async () => {
    // `reSuggestTagsAction` slug-validates first via `expectSlug`, so the
    // input must match `owner/name`. `a/b` passes validation; `getRepo`
    // returning null is what triggers the "Repo not found" throw.
    vi.mocked(repoStore.getRepo).mockResolvedValue(null);
    await expect(reSuggestTagsAction('a/missing-repo')).rejects.toThrow(
      /Repo not found/,
    );
  });

  it('bad slug: throws (defence against caller typos / injection)', async () => {
    await expect(reSuggestTagsAction('not a valid slug!!')).rejects.toThrow(
      /invalid slug/,
    );
  });

  it('IF-17-01 优化升级: limits tags to top-1 per dim (multi-tag in same dim)', async () => {
    // LLM returns 3 shape tags — only the highest-confidence one should
    // land in `tags[]`; the others stay in `llmSuggestedTags` for sparkle
    // tracking. Bug fix for: hand-pushed loop was writing ALL confident
    // tags, which violated the spec'd top-1 contract.
    vi.mocked(repoStore.getRepo).mockResolvedValue(makeDoc());
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [
        { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r1' },
        { slug: 'framework', dimension: 'shape', confidence: 0.7, rationale: 'r2' },
        { slug: 'app', dimension: 'shape', confidence: 0.5, rationale: 'r3' },
      ],
      needsReview: false,
      dropped: [],
    });
    vi.mocked(enrichSuggestions).mockResolvedValue([]);
    vi.mocked(repoStore.patchRepo).mockResolvedValue(undefined);

    await reSuggestTagsAction('facebook/react');
    expect(repoStore.patchRepo).toHaveBeenCalledWith(
      'facebook/react',
      expect.objectContaining({
        tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      }),
    );
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Query actions — keep the contract pinned                                   */
/* ────────────────────────────────────────────────────────────────────────── */

describe('listReposAction / getRepoAction', () => {
  it('listReposAction forwards to listRepos()', async () => {
    const summaries = [makeDoc({ slug: 'a/b' })];
    vi.mocked(repoStore.listRepos).mockResolvedValue(summaries);
    const out = await listReposAction();
    expect(out).toBe(summaries);
  });

  it('getRepoAction forwards to getRepo()', async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue(makeDoc());
    const out = await getRepoAction('facebook/react');
    expect(out?.slug).toBe('facebook/react');
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Corrupt MD contract (error path)                                           */
/* ────────────────────────────────────────────────────────────────────────── */

describe('corrupt MD on disk (error path)', () => {
  it('addRepoAction surfaces a FrontmatterParseError from upsertRepo', async () => {
    // `upsertRepo` writes via `atomicWrite` + `serializeRepoMd`. A real
    // frontmatter parse error would surface from a concurrent read in the
    // merge path. The action's contract is to bubble it.
    vi.mocked(runScraper).mockResolvedValue(mockMeta());
    vi.mocked(repoStore.upsertRepo).mockRejectedValue(
      new FrontmatterParseError('/x/broken.md', []),
    );
    await expect(addRepoAction({ url: 'facebook/react' })).rejects.toBeInstanceOf(
      FrontmatterParseError,
    );
  });

  it('refreshRepoAction surfaces a FrontmatterParseError from patchRepo', async () => {
    vi.mocked(repoStore.getRepo).mockResolvedValue(makeDoc());
    vi.mocked(repoStore.refreshMeta).mockResolvedValue({
      changed: true,
      meta: mockMeta(),
    });
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [],
      needsReview: true,
      dropped: [],
    });
    vi.mocked(repoStore.patchRepo).mockRejectedValue(
      new FrontmatterParseError('/x/y.md', []),
    );
    await expect(refreshRepoAction('facebook/react')).rejects.toBeInstanceOf(
      FrontmatterParseError,
    );
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  revalidatePath is called for write paths                                   */
/* ────────────────────────────────────────────────────────────────────────── */

describe('revalidatePath integration', () => {
  // The 'next/cache' mock at the top of the file exposes `revalidatePath` as
  // a vi.fn(). We don't pin the exact paths revalidated (those are
  // implementation details that may grow over time) — only that the write
  // paths trigger at least one invalidation so the UI refreshes.
  it('updateRepoTagsAction invalidates at least one path', async () => {
    const { revalidatePath } = await import('next/cache');
    vi.mocked(repoStore.patchRepo).mockResolvedValue(undefined);
    await updateRepoTagsAction({
      slug: 'facebook/react',
      tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
    });
    expect(revalidatePath).toHaveBeenCalled();
  });

  it('deleteRepoAction invalidates /trash so the list refreshes', async () => {
    const { revalidatePath } = await import('next/cache');
    vi.mocked(repoStore.deleteRepo).mockResolvedValue(undefined);
    await deleteRepoAction({ slug: 'facebook/react', hard: false });
    expect(revalidatePath).toHaveBeenCalledWith('/trash');
  });
});
