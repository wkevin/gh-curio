/**
 * UC-16-01 优化升级 — tests for `fixMisbucketedTagsAction`.
 *
 * Covers:
 *  - admin gate (non-admin throws `PermissionDeniedError`; does not
 *    silently return an empty result);
 *  - dry-run (`apply: false`): returns moves + orphans WITHOUT calling
 *    `patchRepo`;
 *  - apply (`apply: true`): calls `patchRepo` once per affected repo
 *    with the corrected bucket set;
 *  - already-correct buckets → no moves, no `patchRepo` call;
 *  - orphan tags preserved in their current bucket, NOT moved;
 *  - idempotent: a second `apply: true` run produces zero `patchRepo`
 *    calls and an empty `files` array;
 *  - audit-log row written with scanned / affected / moves / orphans.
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

import { fixMisbucketedTagsAction } from '../repos';
import { PermissionDeniedError } from '@/lib/permissions';
import type { TagBuckets } from '@/lib/frontmatter';
import type { Taxonomy } from '@/lib/taxonomy-schema';

function summary(
  slug: string,
  tags: TagBuckets,
): Parameters<typeof listRepos>[0] extends () => Promise<infer R> ? R extends Array<infer T> ? T : never : never {
  return {
    slug,
    tags: { ...tags },
    title: slug,
    description: '',
    stars: 0,
    language: null,
    reviewStatus: 'new',
    priority: 'P2',
    confidence: 'low',
    fetchedAt: '',
    createdAt: '',
  } as never;
}

const TAXONOMY: Pick<Taxonomy, 'tags'> = {
  tags: [
    { slug: 's-ai/01-agent', dimension: 'shape', name_i18n: { zh: '智能体形态' } },
    { slug: 'd-ai/01-agent', dimension: 'domain', name_i18n: { zh: 'AI 应用' } },
    { slug: 'm-multimodal', dimension: 'modality', name_i18n: { zh: '多模态' } },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  isAdminRequest.mockResolvedValue(true);
  loadTaxonomy.mockResolvedValue(TAXONOMY);
});

describe('fixMisbucketedTagsAction — admin gate', () => {
  it('non-admin throws PermissionDeniedError, does not write', async () => {
    isAdminRequest.mockResolvedValueOnce(false);
    listRepos.mockResolvedValue([
      summary('owner/repo', { shape: ['d-ai/01-agent'], modality: [], task: [], domain: [], industry: [] }),
    ]);

    await expect(fixMisbucketedTagsAction({ apply: true })).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
    expect(patchRepo).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });
});

describe('fixMisbucketedTagsAction — dry-run', () => {
  it('reports moves and orphans without calling patchRepo', async () => {
    listRepos.mockResolvedValue([
      summary('owner/mis', {
        shape: ['d-ai/01-agent', 's-ai/01-agent', 'ghost'],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      }),
      summary('owner/clean', {
        shape: ['s-ai/01-agent'],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      }),
    ]);

    const res = await fixMisbucketedTagsAction({ apply: false });

    expect(patchRepo).not.toHaveBeenCalled();
    expect(res.scanned).toBe(2);
    expect(res.applied).toBe(false);
    expect(res.filesAffected).toBe(1);
    expect(res.totalMoves).toBe(1);
    expect(res.totalOrphans).toBe(1);
    expect(res.files).toHaveLength(1);
    expect(res.files[0]?.slug).toBe('owner/mis');
    expect(res.files[0]?.moveDetails).toEqual([
      { slug: 'd-ai/01-agent', fromDim: 'shape', toDim: 'domain' },
    ]);
    expect(res.files[0]?.orphanDetails).toEqual([{ slug: 'ghost', dim: 'shape' }]);
  });
});

describe('fixMisbucketedTagsAction — apply', () => {
  it('calls patchRepo once per affected repo with the corrected tags', async () => {
    listRepos.mockResolvedValue([
      summary('owner/repo-a', {
        shape: ['d-ai/01-agent', 's-ai/01-agent'],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      }),
      summary('owner/repo-b', {
        shape: ['m-multimodal'],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      }),
    ]);

    const res = await fixMisbucketedTagsAction({ apply: true });

    expect(res.applied).toBe(true);
    expect(res.filesAffected).toBe(2);
    expect(res.totalMoves).toBe(2);

    expect(patchRepo).toHaveBeenCalledTimes(2);
    expect(patchRepo).toHaveBeenCalledWith('owner/repo-a', {
      tags: {
        shape: ['s-ai/01-agent'],
        modality: [],
        task: [],
        domain: ['d-ai/01-agent'],
        industry: [],
      },
    });
    expect(patchRepo).toHaveBeenCalledWith('owner/repo-b', {
      tags: {
        shape: [],
        modality: ['m-multimodal'],
        task: [],
        domain: [],
        industry: [],
      },
    });
  });

  it('does not call patchRepo for repos that are already correct', async () => {
    listRepos.mockResolvedValue([
      summary('owner/clean', {
        shape: ['s-ai/01-agent'],
        modality: ['m-multimodal'],
        task: [],
        domain: ['d-ai/01-agent'],
        industry: [],
      }),
    ]);

    const res = await fixMisbucketedTagsAction({ apply: true });

    expect(res.filesAffected).toBe(0);
    expect(res.files).toEqual([]);
    expect(patchRepo).not.toHaveBeenCalled();
  });

  it('is idempotent: a second apply run produces zero writes', async () => {
    listRepos.mockResolvedValue([
      summary('owner/idem', {
        shape: ['d-ai/01-agent'],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      }),
    ]);

    const first = await fixMisbucketedTagsAction({ apply: true });
    expect(first.totalMoves).toBe(1);
    expect(patchRepo).toHaveBeenCalledTimes(1);

    // Second call sees the (now-corrected) state via listRepos returning
    // the same fixture — but the production code reads from disk via
    // listRepos() which goes through `listReposStore`, so for the test
    // we simulate the corrected read by returning the post-fix shape.
    listRepos.mockResolvedValue([
      summary('owner/idem', {
        shape: [],
        modality: [],
        task: [],
        domain: ['d-ai/01-agent'],
        industry: [],
      }),
    ]);

    const second = await fixMisbucketedTagsAction({ apply: true });
    expect(second.totalMoves).toBe(0);
    expect(second.filesAffected).toBe(0);
    expect(patchRepo).toHaveBeenCalledTimes(1); // unchanged from first run
  });
});

describe('fixMisbucketedTagsAction — audit', () => {
  it('records an audit row with scanned / affected / moves / orphans counts', async () => {
    listRepos.mockResolvedValue([
      summary('owner/audit', {
        shape: ['d-ai/01-agent'],
        modality: [],
        task: [],
        domain: [],
        industry: [],
      }),
    ]);

    await fixMisbucketedTagsAction({ apply: true });

    expect(recordAudit).toHaveBeenCalledTimes(1);
    const call = recordAudit.mock.calls[0];
    expect(call?.[0]).toBe('fixMisbucketedTags');
    expect(call?.[1]?.fields).toEqual([
      'fixBuckets:scanned:1',
      'fixBuckets:affected:1',
      'fixBuckets:moves:1',
      'fixBuckets:orphans:0',
    ]);
    expect(call?.[1]?.result).toBe('ok');
  });
});
