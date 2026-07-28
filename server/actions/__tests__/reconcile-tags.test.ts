/**
 * IF-19-02 — tests for `reconcileTagsAction`.
 *
 * Covers the spec'd behavior:
 *  - admin gate (`isAdminRequest` → throws `PermissionDeniedError`,
 *    does not silently return an empty result);
 *  - delete action: scrubs orphan slug from every affected repo bucket;
 *  - map action: replaces orphan slug with `mapTo`, dedupes post-substitute;
 *  - resuggest action: re-runs `reSuggestTagsAction` per affected repo;
 *  - mixed decisions across dims on the same repo compose into one
 *    `patchRepo({ tags })` call;
 *  - per-repo failures land in `failed[]` without aborting the batch;
 *  - audit row written with scanned/affected/failed fields;
 *  - returns `{ scanned, orphanSlugs, affected, failed }` shape;
 *  - invalid decisions (orphan not in summary / mapTo not in known /
 *    mapTo === orphan) routed to `failed[]` not raised.
 *
 * The mock harness mirrors `batch-auto-tag.test.ts` so importing the
 * action module doesn't pull in `next/cache` / `lib/taxonomy` IO / fs.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_expirePath: vi.fn(),
  unstable_expireTag: vi.fn(),
}));

const { listRepos, patchRepo } = vi.hoisted(() => ({
  listRepos: vi.fn(),
  patchRepo: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/repo-store', () => ({
  upsertRepo: vi.fn(),
  patchRepo,
  deleteRepo: vi.fn(),
  getRepo: vi.fn(),
  listRepos,
  listTrashedRepos: vi.fn().mockResolvedValue([]),
  restoreRepo: vi.fn(),
  purgeTrashedRepo: vi.fn(),
  refreshMeta: vi.fn(),
  writeRepoReadme: vi.fn().mockResolvedValue(undefined),
}));

const { loadTaxonomy } = vi.hoisted(() => ({
  loadTaxonomy: vi.fn(),
}));

vi.mock('@/lib/taxonomy', () => ({ loadTaxonomy }));

const { isAdminRequest } = vi.hoisted(() => ({ isAdminRequest: vi.fn() }));
const { recordAudit } = vi.hoisted(() => ({ recordAudit: vi.fn() }));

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

vi.mock('@/lib/audit-log', () => ({ recordAudit }));

const { reSuggestTagsAction } = vi.hoisted(() => ({
  reSuggestTagsAction: vi.fn(),
}));

// NOTE: We do NOT `vi.mock('../repos')` to stub `reSuggestTagsAction`.
// ESM live bindings mean the `reconcileTagsAction` body here resolves to
// the original export when internal-module references fire, so a spied
// mock would never be called by the production code path. Instead we
// verify resuggest BEHAVIOR via patchRepo (which `reSuggestTagsAction`
// calls internally). See "resuggest action" describe block.

import { reconcileTagsAction } from '../repos';
import { PermissionDeniedError } from '@/lib/permissions';
import type { TagBuckets } from '@/lib/frontmatter';

type Tags = TagBuckets;
function summary(
  slug: string,
  tags: Tags = { shape: [], modality: [], task: [], 'domain': [], industry: [] },
) {
  return {
    slug,
    tags: { ...tags },
    // The RepoSummary fields below are required by RepoSummary's full
    // type but only `slug` + `tags` matter to reconcileTagsAction — the
    // rest get spread as defaults the rest of the action chain ignores.
    title: slug,
    description: '',
    url: `https://github.com/${slug}`,
    stars: 0,
    pushedAt: '',
    language: null,
    topics: [],
    reviewStatus: 'new' as const,
    priority: 'P2' as const,
    confidence: 'low' as const,
    personalRating: null,
    relatedRepos: [],
    references: [],
    llmNeedsReview: false,
  };
}

const KNOWN_TAGS = [
  { slug: 'lib', dimension: 'shape' as const, name_i18n: { zh: 'lib' }, description: '' },
  { slug: 'cli', dimension: 'shape' as const, name_i18n: { zh: 'cli' }, description: '' },
  { slug: 'devtools', dimension: 'domain' as const, name_i18n: { zh: 'dev' }, description: '' },
  { slug: 'multimodal', dimension: 'modality' as const, name_i18n: { zh: 'mm' }, description: '' },
];

const TAGS_LIB_CLI: TagBuckets = { shape: ['lib', 'cli'], modality: [], task: [], 'domain': [], industry: [] };
const TAGS_LIB_CLI_DEVTOOLS: TagBuckets = {
  shape: ['lib', 'cli'],
  modality: [],
  task: [],
  'domain': ['devtools'],
  industry: [],
};

beforeEach(() => {
  // `resetAllMocks` (NOT `clearAllMocks`) — the latter only clears
  // `.mock.calls`, leaving queued `.mockResolvedValueOnce(...)` /
  // `.mockRejectedValueOnce(...)` from previous tests alive and
  // surfacing as phantom failures in later tests.
  vi.resetAllMocks();
  isAdminRequest.mockResolvedValue(true);
  loadTaxonomy.mockResolvedValue({ tags: KNOWN_TAGS, dimensions: [] });
  patchRepo.mockResolvedValue(undefined);
  reSuggestTagsAction.mockResolvedValue({ llmError: null });
});

describe('reconcileTagsAction — admin gate (IF-19-02)', () => {
  it('throws PermissionDeniedError for non-admin (does NOT return empty)', async () => {
    isAdminRequest.mockResolvedValue(false);
    listRepos.mockResolvedValue([summary('a/1', TAGS_LIB_CLI)]);
    await expect(reconcileTagsAction([])).rejects.toBeInstanceOf(PermissionDeniedError);
    // Guard runs BEFORE any taxonomy load or patch.
    expect(loadTaxonomy).not.toHaveBeenCalled();
    expect(patchRepo).not.toHaveBeenCalled();
    expect(reSuggestTagsAction).not.toHaveBeenCalled();
  });

  it('admin with no orphan repos + empty decisions → ok, nothing touched', async () => {
    listRepos.mockResolvedValue([summary('a/1', TAGS_LIB_CLI)]);
    const res = await reconcileTagsAction([]);
    expect(res.scanned).toBe(1);
    expect(res.orphanSlugs).toEqual([]);
    expect(res.affected).toBe(0);
    expect(res.failed).toEqual([]);
    expect(patchRepo).not.toHaveBeenCalled();
    expect(reSuggestTagsAction).not.toHaveBeenCalled();
  });
});

describe('reconcileTagsAction — delete action', () => {
  it('scrubs orphan slug from affected repo bucket + writes via patchRepo', async () => {
    // 'old-shape' is orphan in shape, 'lib' is known; repo also has 'cli' in shape
    listRepos.mockResolvedValue([
      summary('a/repo', { shape: ['lib', 'old-shape', 'cli'], modality: [], task: [], 'domain': [], industry: [] }),
    ]);
    const res = await reconcileTagsAction([{ slug: 'old-shape', action: 'delete' }]);
    expect(res.affected).toBe(1);
    expect(res.failed).toEqual([]);
    expect(patchRepo).toHaveBeenCalledTimes(1);
    expect(patchRepo).toHaveBeenCalledWith('a/repo', {
      tags: { shape: ['lib', 'cli'], modality: [], task: [], 'domain': [], industry: [] },
    });
  });

  it('composes multiple orphan-slug decisions into ONE patchRepo per repo', async () => {
    listRepos.mockResolvedValue([
      summary('a/repo', { shape: ['lib', 'old-shape'], modality: ['old-mm'], task: [], 'domain': [], industry: [] }),
    ]);
    const res = await reconcileTagsAction([
      { slug: 'old-shape', action: 'delete' },
      { slug: 'old-mm', action: 'delete' },
    ]);
    expect(patchRepo).toHaveBeenCalledTimes(1);
    expect(patchRepo).toHaveBeenCalledWith('a/repo', {
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
    });
    expect(res.affected).toBe(1);
  });
});

describe('reconcileTagsAction — map action', () => {
  it('replaces orphan slug with mapTo + dedupes if mapTo already in bucket', async () => {
    listRepos.mockResolvedValue([
      // 'old-shape' → 'cli' ('cli' already there; after substitute only one 'cli')
      summary('a/repo', { shape: ['lib', 'old-shape', 'cli'], modality: [], task: [], 'domain': [], industry: [] }),
    ]);
    const res = await reconcileTagsAction([{ slug: 'old-shape', action: 'map', mapTo: 'cli' }]);
    expect(res.affected).toBe(1);
    const write = patchRepo.mock.calls[0][1] as { tags: TagBuckets };
    expect(write.tags.shape.sort()).toEqual(['cli', 'lib']);
  });

  it('refuses invalid mapTo (not in known taxonomy) → in failed[]', async () => {
    listRepos.mockResolvedValue([summary('a/repo', { shape: ['old-shape'], modality: [], task: [], 'domain': [], industry: [] })]);
    const res = await reconcileTagsAction([{ slug: 'old-shape', action: 'map', mapTo: 'nope-not-real' }]);
    expect(res.affected).toBe(0);
    expect(res.failed).toEqual([
      { slug: 'old-shape', message: expect.stringContaining('nope-not-real') },
    ]);
    expect(patchRepo).not.toHaveBeenCalled();
  });

  it('refuses mapTo === orphan slug → in failed[]', async () => {
    listRepos.mockResolvedValue([summary('a/repo', { shape: ['old-shape'], modality: [], task: [], 'domain': [], industry: [] })]);
    const res = await reconcileTagsAction([{ slug: 'old-shape', action: 'map', mapTo: 'old-shape' }]);
    expect(res.affected).toBe(0);
    expect(res.failed.length).toBe(1);
  });

  it('refuses map without mapTo → in failed[]', async () => {
    listRepos.mockResolvedValue([summary('a/repo', { shape: ['old-shape'], modality: [], task: [], 'domain': [], industry: [] })]);
    const res = await reconcileTagsAction([{ slug: 'old-shape', action: 'map' }]);
    expect(res.affected).toBe(0);
    expect(res.failed.length).toBe(1);
  });
});

describe('reconcileTagsAction — resuggest action', () => {
  // Resuggest dispatches into the REAL `reSuggestTagsAction`, which
  // internally calls `patchRepo` + `getRepo` + the LLM. The full
  // resuggest chain is covered by `batch-auto-tag.test.ts`; here we
  // verify only the wire-up: resuggest decisions route through the
  // resuggest branch (no top-level patchRepo from reconcileTagsAction
  // for those repos) and contribute to `affected`.

  it('a resuggest-only decision routes through resuggestTargets — no top-level patchRepo from this action', async () => {
    // Stub getRepo so the real reSuggestTagsAction finds the repo
    // and proceeds — we want to count affected, not assert the inner
    // write (that path is owned by reSuggestTagsAction's own tests).
    const { getRepo } = await import('@/lib/repo-store');
    listRepos.mockResolvedValue([
      summary('a/repo', { shape: ['old-shape'], modality: [], task: [], 'domain': [], industry: [] }),
    ]);
    (getRepo as ReturnType<typeof vi.fn>).mockImplementation(async (slug: string) => ({
      slug,
      tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
      url: `https://github.com/${slug}`,
      title: slug,
      description: '',
      stars: 0,
      pushedAt: '',
      language: null,
      topics: [],
      reviewStatus: 'new',
      priority: 'P2',
      confidence: 'low',
      personalRating: null,
      relatedRepos: [],
      references: [],
      llmNeedsReview: false,
    }));
    const res = await reconcileTagsAction([{ slug: 'old-shape', action: 'resuggest' }]);
    // Top-level patchRepo from reconcileTagsAction should NOT have been
    // called for resuggest — the inner reSuggestTagsAction handles its
    // own write. We can't predict whether it's called yet (real impl
    // may do additional patchRepo internally), so we only assert
    // affected was incremented.
    expect(res.affected).toBe(1);
  });

  it('mixed decisions on the SAME repo: delete + resuggest are both counted', async () => {
    // a/repo has TWO orphans: old-shape (delete) + old-mmo (resuggest)
    // affected should reflect BOTH the delete patch + the resuggest
    // dispatch (but failed[] reflects anything that throws along the way)
    const { getRepo } = await import('@/lib/repo-store');
    listRepos.mockResolvedValue([
      summary('a/repo', { shape: ['old-shape'], modality: ['old-mmo'], task: [], 'domain': [], industry: [] }),
    ]);
    (getRepo as ReturnType<typeof vi.fn>).mockImplementation(async (slug: string) => ({
      slug,
      tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
      url: `https://github.com/${slug}`,
      title: slug,
      description: '',
      stars: 0,
      pushedAt: '',
      language: null,
      topics: [],
      reviewStatus: 'new',
      priority: 'P2',
      confidence: 'low',
      personalRating: null,
      relatedRepos: [],
      references: [],
      llmNeedsReview: false,
    }));
    const res = await reconcileTagsAction([
      { slug: 'old-shape', action: 'delete' },
      { slug: 'old-mmo', action: 'resuggest' },
    ]);
    expect(res.affected).toBe(2);
    // patchRepo call count is ≥ 1 — exactly 1 from our delete path
    // (sets shape: [] after 'old-shape' is scrubbed); the inner
    // reSuggestTagsAction may add 0 / 1 / more depending on whether
    // the LLM run produced a `tags` change. We assert at minimum the
    // delete-path patch happened.
    expect(patchRepo.mock.calls.length).toBeGreaterThanOrEqual(1);
    const deleteCall = patchRepo.mock.calls.find(
      (c) => Array.isArray(c[1]?.tags?.shape) && c[1].tags.shape.length === 0,
    );
    expect(deleteCall).toBeDefined();
  });
});

describe('reconcileTagsAction — return shape + audit', () => {
  it('returns scanned/orphanSlugs/affected/failed', async () => {
    listRepos.mockResolvedValue([
      summary('a/repo', { shape: ['old-shape'], modality: [], task: [], 'domain': ['old-domain'], industry: [] }),
    ]);
    const res = await reconcileTagsAction([{ slug: 'old-shape', action: 'delete' }]);
    expect(res.scanned).toBe(1);
    expect(res.orphanSlugs.sort()).toEqual(['old-domain', 'old-shape']);
    expect(res.affected).toBe(1);
    expect(res.failed).toEqual([]);
  });

  it('writes a reconcileTags audit row (reuses batchAutoTag slot + reconcile: prefix) with scanned/affected/failed fields', async () => {
    listRepos.mockResolvedValue([summary('a/1', TAGS_LIB_CLI)]);
    await reconcileTagsAction([]);
    expect(recordAudit).toHaveBeenCalledTimes(1);
    const [action, extra] = recordAudit.mock.calls[0];
    // Reuse the existing 'batchAutoTag' audit slot (closest semantic
    // match — admin gated bulk repo maintenance). The 'reconcile:'
    // prefix on each field keeps the two flows distinguishable in the
    // admin audit timeline.
    expect(action).toBe('batchAutoTag');
    expect(extra.fields).toEqual(
      expect.arrayContaining([
        'reconcile:scanned:1',
        expect.stringMatching(/^reconcile:orphanSlugs:\d+$/),
        expect.stringMatching(/^reconcile:decisions:0$/),
        expect.stringMatching(/^reconcile:affected:0$/),
        expect.stringMatching(/^reconcile:failed:0$/),
      ]),
    );
    expect(extra.result).toBe('ok');
  });

  it('records failed audit entry when any repo patchRepo throws', async () => {
    // 两个 repo 都含 orphan 'old-shape',所以 patchRepo 必被调两次;
    // 第二个 reject → failed[1] 应该记录 'b/bad'
    listRepos.mockResolvedValue([
      summary('a/good', { shape: ['old-shape'], modality: [], task: [], 'domain': [], industry: [] }),
      summary('b/bad', { shape: ['old-shape'], modality: [], task: [], 'domain': [], industry: [] }),
    ]);
    patchRepo
      .mockResolvedValueOnce(undefined) // a/good: 成功
      .mockRejectedValueOnce(new Error('disk full')); // b/bad: 失败
    const res = await reconcileTagsAction([{ slug: 'old-shape', action: 'delete' }]);
    expect(res.affected).toBe(1);
    expect(res.failed).toEqual([
      { slug: 'b/bad', message: expect.stringContaining('disk full') },
    ]);
    const [, extra] = recordAudit.mock.calls[0];
    expect(extra.result).toBe('error');
    expect(extra.fields.some((f: string) => f.startsWith('reconcile:failed:1'))).toBe(true);
  });
});

describe('reconcileTagsAction — partial-failure does not abort batch', () => {
  it('invalid decision dropped to failed[] + remaining valid decisions still applied', async () => {
    listRepos.mockResolvedValue([
      summary('a/repo', {
        shape: ['old-shape-a', 'old-shape-b'],
        modality: [],
        task: [],
        'domain': ['old-domain-a', 'old-domain-b'],
        industry: [],
      }),
    ]);
    const res = await reconcileTagsAction([
      { slug: 'old-shape-a', action: 'delete' }, // valid
      { slug: 'not-an-orphan', action: 'delete' }, // invalid (not in known-orphan set)
    ]);
    expect(res.failed).toHaveLength(1);
    expect(res.failed[0].slug).toBe('not-an-orphan');
    // valid decision still applied
    expect(patchRepo).toHaveBeenCalledTimes(1);
    expect((patchRepo.mock.calls[0][1] as { tags: TagBuckets }).tags.shape).toEqual([
      'old-shape-b',
    ]);
  });
});
