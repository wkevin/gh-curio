/**
 * M13-T1 — server-action permission tests.
 *
 * Each write-action server action now consults `config.uiVisibility.<key>`
 * via `requirePermission(getUiVisibility(), key)` BEFORE any I/O. This
 * file exercises that contract per action:
 *
 *   - **Visibility = true** → action runs end-to-end (we still mock the
 *     underlying store, but we assert it IS called).
 *   - **Visibility = false** → action throws `PermissionDeniedError`,
 *     and the underlying store is NOT reached.
 *
 * The visibility matrix is mocked at the module level so the action's
 * import of `getUiVisibility` resolves to our spy. `vi.mock` is hoisted
 * above the test file's top-level statements, so the mock factory runs
 * before either `vi.mock('@/lib/repo-store', …)` or the action imports.
 *
 * We reuse the same downstream mocks as `repos.test.ts` /
 * `tags.test.ts` so the assertion surface (which functions were called
 * with what args) matches the existing happy-path coverage.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Mocks                                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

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

vi.mock('@/lib/llm', () => ({
  suggestTags: vi.fn().mockResolvedValue({
    tags: [],
    needsReview: true,
    dropped: [],
    skipped: true,
    reason: 'no-provider',
  }),
  buildSuggestInputForSlug: vi.fn().mockResolvedValue({
    readme: '',
    topics: [],
    language: null,
    description: '',
  }),
  enrichSuggestions: vi.fn().mockResolvedValue([]),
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
  writeRepoReadme: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/cache', () => ({
  getCachedRepoMeta: vi.fn().mockResolvedValue(null),
}));

// The stores above are mocked, but `recordAudit()` inside the actions is
// not a store — without this mock every "visibility = true" case appends a
// real row to `$USER_ROOT/.audit-log.jsonl`, i.e. the developer's live
// knowledge base (and, on a self-hosted box, the production feed). Mirrors
// the mock in `repos.test.ts`.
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

vi.mock('@/lib/tag-store', () => ({
  listTagNotes: vi.fn().mockResolvedValue([]),
  getTagNote: vi.fn(),
  writeTagNote: vi.fn(),
  createTag: vi.fn(),
  updateTag: vi.fn(),
  deleteTag: vi.fn(),
  stripTagFromRepos: vi.fn(),
}));

/**
 * The visibility mock is the load-bearing one for this file. Each test
 * re-arms it via `vi.mocked(getUiVisibility).mockResolvedValue(...)` to
 * flip the per-key boolean. We start with everything enabled so
 * beforeEach doesn't accidentally make tests fail.
 */
const { getUiVisibility } = vi.hoisted(() => ({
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
}));

vi.mock('@/lib/ui-visibility', () => ({
  getUiVisibility,
  DEFAULT_UI_VISIBILITY: {
    canAddRepo: true,
    canDeleteRepo: false,
    canEditRepoTags: true,
    canEditRepoNotes: true,
    canAddTag: false,
    canDeleteTag: false,
    canManageTaxonomy: false,
    canViewTrash: true,
    canEmptyTrash: false,
  },
  // `requirePermission` calls `isAdminRequest` first (lib/permissions.ts:69);
  // default to "not admin" so each permission-toggle test exercises the
  // `getUiVisibility` matrix without bouncing early at the admin gate.
  isAdminRequest: vi.fn().mockResolvedValue(false),
}));

/* Imports AFTER the mocks so the action modules see the stubbed
 * visibility layer. */
/**
 * The "all true" matrix used as the seed for `setVisibility()` so each
 * test can flip a single key (or subset) and reach a known starting
 * state. Kept as a top-level constant for type clarity.
 */
const DEFAULT_VISIBILITY_MATRIX = {
  canAddRepo: true,
  canDeleteRepo: true,
  canEditRepoTags: true,
  canEditRepoNotes: true,
  canAddTag: true,
  canDeleteTag: true,
  canManageTaxonomy: true,
  canViewTrash: true,
  canEmptyTrash: true,
} as const;

import { runScraper } from '@/lib/scraper';
import { suggestTags } from '@/lib/llm';
import * as repoStore from '@/lib/repo-store';
import * as tagStore from '@/lib/tag-store';
import {
  addRepoAction,
  updateRepoTagsAction,
  updateRepoNotesAction,
  deleteRepoAction,
} from '../repos';
import { addTagAction, deleteTagAction } from '../tags';
import {
  PermissionDeniedError,
} from '@/lib/permissions';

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

/**
 * Repaint the visibility matrix for the duration of one test. Pass a
 * partial map; unspecified keys keep their current mocked value.
 * Implemented as a single mock-implementation swap so vi.mocked() and
 * the existing default `mockResolvedValue` semantics stay consistent.
 */
function setVisibility(overrides: Record<string, boolean>) {
  const current = vi.mocked(getUiVisibility).getMockImplementation() ?? (async () => DEFAULT_VISIBILITY_MATRIX);
  // The default mock returns a fully-populated matrix; preserve that
  // surface so unsupplied keys aren't accidentally undefined.
  vi.mocked(getUiVisibility).mockImplementation(async () => ({
    ...(await current()),
    ...overrides,
  }));
}

beforeEach(() => {
  // Reset store spies so each test observes a fresh call shape.
  vi.mocked(repoStore.upsertRepo).mockReset().mockResolvedValue({ slug: 'facebook/react' });
  vi.mocked(repoStore.patchRepo).mockReset().mockResolvedValue(undefined);
  vi.mocked(repoStore.deleteRepo).mockReset().mockResolvedValue(undefined);
  vi.mocked(repoStore.refreshMeta).mockReset();
  vi.mocked(repoStore.getRepo).mockReset();
  vi.mocked(repoStore.writeRepoReadme).mockReset().mockResolvedValue(undefined);
  vi.mocked(tagStore.createTag).mockReset();
  vi.mocked(tagStore.deleteTag).mockReset();
  vi.mocked(tagStore.stripTagFromRepos).mockReset();
  vi.mocked(runScraper).mockReset().mockResolvedValue(mockMeta());
  vi.mocked(suggestTags).mockReset().mockResolvedValue({
    tags: [],
    needsReview: true,
    dropped: [],
    skipped: true,
    reason: 'no-provider',
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  addRepoAction  ⇄  canAddRepo                                               */
/* ────────────────────────────────────────────────────────────────────────── */

describe('addRepoAction ⇄ canAddRepo', () => {
  it('runs and hits upsertRepo when canAddRepo=true', async () => {
    setVisibility({ canAddRepo: true });
    await addRepoAction({ url: 'https://github.com/facebook/react' });
    expect(repoStore.upsertRepo).toHaveBeenCalledOnce();
  });

  it('throws PermissionDeniedError and skips upsertRepo when canAddRepo=false', async () => {
    setVisibility({ canAddRepo: false });
    await expect(
      addRepoAction({ url: 'https://github.com/facebook/react' }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(repoStore.upsertRepo).not.toHaveBeenCalled();
    // Defence in depth — even the read-side `getRepoAction` cache lookup
    // happens AFTER the guard in the add path; the guard throws before
    // we hit runScraper (which would otherwise touch the network).
    expect(runScraper).not.toHaveBeenCalled();
  });

  it('the thrown error carries the field name in `permission`', async () => {
    setVisibility({ canAddRepo: false });
    let caught: unknown;
    try {
      await addRepoAction({ url: 'https://github.com/facebook/react' });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(PermissionDeniedError);
    expect((caught as PermissionDeniedError).permission).toBe('canAddRepo');
    expect((caught as PermissionDeniedError).code).toBe('PERMISSION_DENIED');
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  deleteRepoAction  ⇄  canDeleteRepo                                        */
/* ────────────────────────────────────────────────────────────────────────── */

describe('deleteRepoAction ⇄ canDeleteRepo', () => {
  it('runs and hits deleteRepo when canDeleteRepo=true', async () => {
    setVisibility({ canDeleteRepo: true });
    await deleteRepoAction({ slug: 'facebook/react', hard: false });
    expect(repoStore.deleteRepo).toHaveBeenCalledWith('facebook/react', { hard: false });
  });

  it('throws PermissionDeniedError and skips deleteRepo when canDeleteRepo=false', async () => {
    setVisibility({ canDeleteRepo: false });
    await expect(
      deleteRepoAction({ slug: 'facebook/react', hard: false }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(repoStore.deleteRepo).not.toHaveBeenCalled();
  });

  it('guards both soft and hard delete paths', async () => {
    // hard=true should also be blocked — the action's contract is
    // "you cannot delete at all without permission", not "soft delete
    // is fine, hard delete is not".
    setVisibility({ canDeleteRepo: false });
    await expect(
      deleteRepoAction({ slug: 'facebook/react', hard: true }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(repoStore.deleteRepo).not.toHaveBeenCalled();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  updateRepoTagsAction  ⇄  canEditRepoTags                                  */
/* ────────────────────────────────────────────────────────────────────────── */

describe('updateRepoTagsAction ⇄ canEditRepoTags', () => {
  it('runs and hits patchRepo when canEditRepoTags=true', async () => {
    setVisibility({ canEditRepoTags: true });
    await updateRepoTagsAction({
      slug: 'facebook/react',
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
    });
    expect(repoStore.patchRepo).toHaveBeenCalledWith('facebook/react', {
      tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
      // The action also clears `llmNeedsReview` so the "需要复核" badge
      // drops as soon as the user touches the tags. See
      // server/actions/__tests__/repos.test.ts for the dedicated
      // regression test on this contract.
      llmNeedsReview: false,
    });
  });

  it('throws PermissionDeniedError and skips patchRepo when canEditRepoTags=false', async () => {
    setVisibility({ canEditRepoTags: false });
    await expect(
      updateRepoTagsAction({
        slug: 'facebook/react',
        tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(repoStore.patchRepo).not.toHaveBeenCalled();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  updateRepoNotesAction  ⇄  canEditRepoNotes                                */
/* ────────────────────────────────────────────────────────────────────────── */

describe('updateRepoNotesAction ⇄ canEditRepoNotes', () => {
  it('runs and hits patchRepo when canEditRepoNotes=true', async () => {
    setVisibility({ canEditRepoNotes: true });
    await updateRepoNotesAction({
      slug: 'facebook/react',
      body: 'some notes',
    });
    expect(repoStore.patchRepo).toHaveBeenCalledWith('facebook/react', {
      body: 'some notes',
    });
  });

  it('throws PermissionDeniedError and skips patchRepo when canEditRepoNotes=false', async () => {
    setVisibility({ canEditRepoNotes: false });
    await expect(
      updateRepoNotesAction({ slug: 'facebook/react', body: 'x' }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(repoStore.patchRepo).not.toHaveBeenCalled();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  addTagAction  ⇄  canAddTag                                                */
/* ────────────────────────────────────────────────────────────────────────── */

describe('addTagAction ⇄ canAddTag', () => {
  it('runs and hits createTag when canAddTag=true', async () => {
    setVisibility({ canAddTag: true });
    vi.mocked(tagStore.createTag).mockResolvedValue({
      slug: 'agent',
      dimension: 'shape',
      name: 'Agent',
      description: undefined,
    } as any);
    const created = await addTagAction({
      slug: 'agent',
      dimension: 'shape',
      name_i18n: { zh: 'Agent' },
    });
    expect(created.slug).toBe('agent');
    expect(tagStore.createTag).toHaveBeenCalledOnce();
  });

  it('throws PermissionDeniedError and skips createTag when canAddTag=false', async () => {
    setVisibility({ canAddTag: false });
    await expect(
      addTagAction({ slug: 'agent', dimension: 'shape', name_i18n: { zh: 'Agent' } }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(tagStore.createTag).not.toHaveBeenCalled();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  deleteTagAction  ⇄  canDeleteTag                                          */
/* ────────────────────────────────────────────────────────────────────────── */

describe('deleteTagAction ⇄ canDeleteTag', () => {
  it('runs and hits deleteTag + stripTagFromRepos when canDeleteTag=true', async () => {
    setVisibility({ canDeleteTag: true });
    vi.mocked(tagStore.stripTagFromRepos).mockResolvedValue({
      scanned: 0,
      updated: 0,
    });
    await deleteTagAction({ dimension: 'shape', slug: 'lib', cascade: true });
    expect(tagStore.stripTagFromRepos).toHaveBeenCalledWith('shape', 'lib');
    expect(tagStore.deleteTag).toHaveBeenCalledWith('shape', 'lib');
  });

  it('throws PermissionDeniedError and skips BOTH stores when canDeleteTag=false', async () => {
    // The action's contract is: when permission is denied, NO part of
    // the cascade runs — neither `stripTagFromRepos` nor `deleteTag`.
    // Otherwise a user could ship a "delete" call that strips tag
    // references from repos without ever removing the tag itself.
    setVisibility({ canDeleteTag: false });
    await expect(
      deleteTagAction({ dimension: 'shape', slug: 'lib', cascade: true }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(tagStore.stripTagFromRepos).not.toHaveBeenCalled();
    expect(tagStore.deleteTag).not.toHaveBeenCalled();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Cross-cutting: PermissionDeniedError contract                             */
/* ────────────────────────────────────────────────────────────────────────── */

describe('PermissionDeniedError contract', () => {
  it('all actions throw with code = PERMISSION_DENIED when gated off', async () => {
    // A single end-to-end sweep: flip everything to false, run each
    // action, confirm every thrown error shares the stable shape. This
    // pins the client-translation contract (see `lib/friendly-error.ts`).
    const cases: Array<{
      label: string;
      run: () => Promise<unknown>;
      permission: PermissionDeniedError['permission'];
    }> = [
      {
        label: 'addRepoAction',
        run: () => addRepoAction({ url: 'https://github.com/x/y' }),
        permission: 'canAddRepo',
      },
      {
        label: 'deleteRepoAction',
        run: () => deleteRepoAction({ slug: 'x/y', hard: false }),
        permission: 'canDeleteRepo',
      },
      {
        label: 'updateRepoTagsAction',
        run: () =>
          updateRepoTagsAction({
            slug: 'x/y',
            tags: { shape: [], modality: [], task: [], 'domain': [], industry: [] },
          }),
        permission: 'canEditRepoTags',
      },
      {
        label: 'updateRepoNotesAction',
        run: () => updateRepoNotesAction({ slug: 'x/y', body: 'x' }),
        permission: 'canEditRepoNotes',
      },
      {
        label: 'addTagAction',
        run: () => addTagAction({ slug: 'new-tag', dimension: 'shape', name_i18n: { zh: 'New' } }),
        permission: 'canAddTag',
      },
      {
        label: 'deleteTagAction',
        run: () => deleteTagAction({ dimension: 'shape', slug: 'lib', cascade: true }),
        permission: 'canDeleteTag',
      },
    ];

    for (const c of cases) {
      // Flip the matrix off for each action individually.
      setVisibility({ [c.permission]: false });
      let caught: unknown;
      try {
        await c.run();
      } catch (e) {
        caught = e;
      }
      expect(caught, c.label).toBeInstanceOf(PermissionDeniedError);
      const err = caught as PermissionDeniedError;
      expect(err.code, c.label).toBe('PERMISSION_DENIED');
      expect(err.permission, c.label).toBe(c.permission);
      expect(err.name, c.label).toBe('PermissionDeniedError');
    }
  });
});
