/**
 * IF-17-01 — tests for the lazy batch-auto-tag pair (`listBatchAutoTagTargets`
 * + `batchAutoTagStepAction`). The pre-flesh one-shot `batchAutoTagAction`
 * has been replaced by a client-side queue shell — see 2026-07-25 flesh
 * notes in `server/actions/repos.ts`.
 *
 * Covers:
 *   - permission denied (non-admin) on BOTH the scan and the step →
 *     `PermissionDeniedError` (no silent empty results);
 *   - list scan only returns 4-dim-empty slugs (skips repos already tagged)
 *   - N=0 on list → empty `slugs`, no LLM work;
 *   - step applies top-1 via `reSuggestTagsAction` and records a single
 *     audit row (per-confirmed-step, not per-batch);
 *   - step with `{ refresh: true }` triggers an extra GitHub pull;
 *   - step soft-failure (LLM down) returns `applied: false` + `llmError`,
 *     no throw — the queue can advance to the next item without losing
 *     the queue state.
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

const { listRepos, getRepo, patchRepo, refreshMeta } = vi.hoisted(() => ({
  listRepos: vi.fn(),
  getRepo: vi.fn(),
  patchRepo: vi.fn(),
  refreshMeta: vi.fn(),
}));

vi.mock('@/lib/repo-store', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    listRepos,
    getRepo,
    patchRepo,
    refreshMeta,
  };
});

const { isAdminRequest } = vi.hoisted(() => ({ isAdminRequest: vi.fn() }));
vi.mock('@/lib/ui-visibility', () => ({
  isAdminRequest,
  getUiVisibility: vi.fn().mockResolvedValue({
    canAddRepo: true,
    canDeleteRepo: false,
    canEditRepoTags: true,
    canEditRepoNotes: true,
    canAddTag: false,
    canDeleteTag: false,
    canManageTaxonomy: false,
    canViewTrash: true,
    canEmptyTrash: false,
  }),
}));

const { PermissionDeniedError } = vi.hoisted(() => ({
  PermissionDeniedError: class PermissionDeniedError extends Error {
    constructor(_perm: string, message: string) {
      super(message);
      this.name = 'PermissionDeniedError';
    }
  },
}));

vi.mock('@/lib/permissions', () => ({
  PermissionDeniedError,
  requirePermission: vi.fn(),
  hasPermission: vi.fn(() => true),
  getUiVisibility: vi.fn().mockResolvedValue({}),
}));

const { recordAudit } = vi.hoisted(() => ({ recordAudit: vi.fn() }));
vi.mock('@/lib/audit-log', () => ({
  recordAudit,
}));

import {
  listBatchAutoTagTargetsAction,
  batchAutoTagStepAction,
} from '../repos';

type Tags = { shape: string[]; modality: string[]; task: string[]; domain: string[]; industry: string[] };
const EMPTY_TAGS: Tags = { shape: [], modality: [], task: [], domain: [], industry: [] };
const OK_SUGGEST = {
  tags: [{ dimension: 'shape' as const, slug: 'library', confidence: 0.9 }],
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
  refreshMeta.mockResolvedValue({ changed: false, meta: {} as never });
});

describe('listBatchAutoTagTargetsAction (IF-17-01 优化升级 #6)', () => {
  it('throws PermissionDeniedError for a non-admin (does not return empty)', async () => {
    isAdminRequest.mockResolvedValue(false);
    listRepos.mockResolvedValue([summary('a/b')]);
    await expect(listBatchAutoTagTargetsAction()).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
    // Guard runs BEFORE any LLM work.
    expect(suggestTags).not.toHaveBeenCalled();
  });

  it('returns empty slugs when there are no repos', async () => {
    listRepos.mockResolvedValue([]);
    expect(await listBatchAutoTagTargetsAction()).toEqual({ slugs: [] });
    expect(suggestTags).not.toHaveBeenCalled();
  });

  it('skips repos that already have tags — only 4-dim-empty repos returned', async () => {
    listRepos.mockResolvedValue([
      summary('has/tags', { ...EMPTY_TAGS, shape: ['cli'] }),
      summary('empty/repo'),
      summary('another/empty'),
    ]);
    const res = await listBatchAutoTagTargetsAction();
    expect(res.slugs.sort()).toEqual(['another/empty', 'empty/repo']);
    expect(suggestTags).not.toHaveBeenCalled();
  });
});

describe('batchAutoTagStepAction (IF-17-01 优化升级 #6)', () => {
  it('throws PermissionDeniedError for a non-admin step', async () => {
    isAdminRequest.mockResolvedValue(false);
    await expect(batchAutoTagStepAction('a/b')).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
    expect(suggestTags).not.toHaveBeenCalled();
  });

  it('applies top-1 via reSuggestTagsAction + records a per-step audit row', async () => {
    listRepos.mockResolvedValue([]);
    const res = await batchAutoTagStepAction('empty/repo');
    expect(res.applied).toBe(true);
    expect(res.slug).toBe('empty/repo');
    expect(res.refreshed).toBe(false);
    expect(res.llmError).toBeUndefined();
    expect(suggestTags).toHaveBeenCalledTimes(1);
    expect(recordAudit).toHaveBeenCalledTimes(1);
    const [action, extra] = recordAudit.mock.calls[0];
    expect(action).toBe('batchAutoTag');
    expect(extra.fields?.[0]).toBe('local'); // refresh=false → 'local'
  });

  it('with refresh:true, runs refreshMetaStore first (extra GitHub pull)', async () => {
    listRepos.mockResolvedValue([]);
    const res = await batchAutoTagStepAction('empty/repo', { refresh: true });
    expect(res.refreshed).toBe(true);
    expect(refreshMeta).toHaveBeenCalledTimes(1);
    expect(refreshMeta.mock.calls[0][0]).toBe('empty/repo');
    const [, extra] = recordAudit.mock.calls[0];
    expect(extra.fields?.[0]).toBe('refresh');
  });

  it('soft LLM failure returns applied=false + llmError, no throw', async () => {
    suggestTags.mockRejectedValue(new Error('rate limited'));
    const res = await batchAutoTagStepAction('a/b');
    expect(res.applied).toBe(false);
    expect(res.llmError).toBeDefined();
    // Per flesh spec: queue can advance to the next repo instead of
    // throwing — recordAudit still runs but with result='error'.
    expect(recordAudit).toHaveBeenCalledTimes(1);
    const [, extra] = recordAudit.mock.calls[0];
    expect(extra.result).toBe('error');
  });

  it('refreshMetaStore failure does not abort the LLM step (audit warns, continue)', async () => {
    refreshMeta.mockRejectedValue(new Error('github 404'));
    const res = await batchAutoTagStepAction('empty/repo', { refresh: true });
    // The LLM is still called against the on-disk cache, despite the
    // GitHub pull failing.
    expect(suggestTags).toHaveBeenCalledTimes(1);
    expect(res.applied).toBe(true);
  });
});
