/**
 * IF-17-01 — tests for `batchAutoTagAction`.
 *
 * Covers the four DOD cases:
 *   - permission denied (non-admin) → THROWS PermissionDeniedError (not an
 *     empty result);
 *   - N=0 (no empty repos) → ok, nothing processed;
 *   - partial (some repos already tagged) → only 4-dim-empty repos processed,
 *     tagged ones skipped (never overwritten);
 *   - all-empty → every empty repo processed; a per-repo LLM soft-failure is
 *     recorded in errors[] without aborting the rest.
 *
 * Mirrors the mock harness in `permissions.test.ts` so importing the action
 * module doesn't pull in `next/cache` / real LLM / fs.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_expirePath: vi.fn(),
  unstable_expireTag: vi.fn(),
}));

vi.mock('@/lib/scraper', () => ({
  runScraper: vi.fn(),
  isUsingCustomScraper: vi.fn(() => false),
  hasUserScraper: vi.fn(() => false),
  getUserScraperPath: vi.fn(() => null),
  invalidateScraperCache: vi.fn().mockResolvedValue(undefined),
}));

const { suggestTags } = vi.hoisted(() => ({ suggestTags: vi.fn() }));

vi.mock('@/lib/llm', () => ({
  suggestTags,
  buildSuggestInputForSlug: vi.fn().mockResolvedValue({
    readme: '',
    topics: [],
    language: null,
    description: '',
  }),
  enrichSuggestions: vi.fn().mockResolvedValue([]),
  applyLlmTop1: vi.fn(),
  llmTop1Changed: vi.fn(() => false),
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

const { listRepos, getRepo, patchRepo } = vi.hoisted(() => ({
  listRepos: vi.fn(),
  getRepo: vi.fn(),
  patchRepo: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/repo-store', () => ({
  upsertRepo: vi.fn(),
  patchRepo,
  deleteRepo: vi.fn(),
  getRepo,
  listRepos,
  listTrashedRepos: vi.fn().mockResolvedValue([]),
  restoreRepo: vi.fn(),
  purgeTrashedRepo: vi.fn(),
  refreshMeta: vi.fn(),
  writeRepoReadme: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/cache', () => ({
  getCachedRepoMeta: vi.fn().mockResolvedValue(null),
}));

const { isAdminRequest } = vi.hoisted(() => ({ isAdminRequest: vi.fn() }));

const { recordAudit } = vi.hoisted(() => ({ recordAudit: vi.fn() }));
vi.mock('@/lib/audit-log', () => ({ recordAudit }));

vi.mock('@/lib/ui-visibility', () => ({
  isAdminRequest,
  getUiVisibility: vi.fn(async () => ({
    canAddRepo: true,
    canDeleteRepo: true,
    canEditRepoTags: true,
    canEditRepoNotes: true,
    canAddTag: true,
    canDeleteTag: true,
    canManageTaxonomy: true,
    canViewTrash: true,
    canEmptyTrash: true,
  })),
  DEFAULT_UI_VISIBILITY: {},
}));

import { batchAutoTagAction } from '../repos';
import { PermissionDeniedError } from '@/lib/permissions';

type Tags = { shape: string[]; modality: string[]; task: string[]; domain: string[] };
const EMPTY_TAGS: Tags = { shape: [], modality: [], task: [], domain: [] };
const OK_SUGGEST = {
  tags: [{ dimension: 'shape', slug: 'library', confidence: 0.9 }],
  needsReview: false,
  dropped: [],
  skipped: false,
};

function summary(slug: string, tags: Tags = EMPTY_TAGS) {
  return { slug, tags: { ...tags } };
}

beforeEach(() => {
  vi.clearAllMocks();
  isAdminRequest.mockResolvedValue(true);
  suggestTags.mockResolvedValue(OK_SUGGEST);
  getRepo.mockImplementation(async (slug: string) => ({ slug, tags: { ...EMPTY_TAGS } }));
  patchRepo.mockResolvedValue(undefined);
});

describe('batchAutoTagAction (IF-17-01)', () => {
  it('throws PermissionDeniedError for a non-admin (does not return empty)', async () => {
    isAdminRequest.mockResolvedValue(false);
    listRepos.mockResolvedValue([summary('a/b')]);
    await expect(batchAutoTagAction()).rejects.toBeInstanceOf(PermissionDeniedError);
    // Guard runs BEFORE any LLM work.
    expect(suggestTags).not.toHaveBeenCalled();
  });

  it('returns ok with nothing processed when there are no repos (N=0)', async () => {
    listRepos.mockResolvedValue([]);
    expect(await batchAutoTagAction()).toEqual({ processed: 0, failed: 0, errors: [] });
    expect(suggestTags).not.toHaveBeenCalled();
  });

  it('skips repos that already have tags — only 4-dim-empty repos processed', async () => {
    listRepos.mockResolvedValue([
      summary('has/tags', { ...EMPTY_TAGS, shape: ['cli'] }),
      summary('empty/repo'),
    ]);
    const res = await batchAutoTagAction();
    expect(res.processed).toBe(1);
    expect(res.failed).toBe(0);
    // suggestTags called once, only for the empty repo.
    expect(suggestTags).toHaveBeenCalledTimes(1);
  });

  it('processes all empty repos; a per-repo LLM failure is recorded, not fatal', async () => {
    listRepos.mockResolvedValue([summary('a/1'), summary('a/2'), summary('a/3')]);
    // Second repo's LLM call fails (soft) — reSuggestTagsAction turns the
    // thrown error into an llmError, which batch counts as failed.
    suggestTags
      .mockResolvedValueOnce(OK_SUGGEST)
      .mockRejectedValueOnce(new Error('rate limited'))
      .mockResolvedValueOnce(OK_SUGGEST);

    const res = await batchAutoTagAction();
    expect(res.processed).toBe(2);
    expect(res.failed).toBe(1);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].slug).toBe('a/2');
    // All three were attempted despite the middle failure.
    expect(suggestTags).toHaveBeenCalledTimes(3);
  });

  it('records a batchAutoTag audit entry with scan/processed/failed counts', async () => {
    listRepos.mockResolvedValue([summary('a/1'), summary('a/2')]);
    suggestTags.mockResolvedValueOnce(OK_SUGGEST).mockRejectedValueOnce(new Error('boom'));
    await batchAutoTagAction();
    expect(recordAudit).toHaveBeenCalledTimes(1);
    const [action, extra] = recordAudit.mock.calls[0];
    expect(action).toBe('batchAutoTag');
    expect(extra.fields).toEqual(['scanned:2', 'processed:1', 'failed:1']);
    expect(extra.result).toBe('error');
  });
});
