'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  upsertRepo,
  getRepo as getRepoStore,
  listRepos as listReposStore,
  patchRepo,
  deleteRepo as deleteRepoStore,
  refreshMeta as refreshMetaStore,
  type RepoSummary,
} from '@/lib/repo-store';
import { runScraper, isUsingCustomScraper, invalidateScraperCache } from '@/lib/scraper';
import { suggestTags, enrichSuggestions, type SuggestResult, type EnrichedTagSuggestion } from '@/lib/llm';
import { parseGitHubUrl, repoSlug } from '@/lib/path';
import { frontmatterToRepoMeta, isMetaFresh } from '@/lib/cache';

/**
 * Server Actions for repo lifecycle. Called from client components via
 * `useTransition()` / `useFormState()`. All write paths call `revalidatePath`
 * so Next.js App Router re-fetches dependent server components.
 *
 * `getRepo` / `listRepos` are also exposed as Server Actions so client
 * components can pull data on demand (e.g., refresh after edit).
 */

/* ────────────────────────────────────────────────────────────────────────── */
/*  Queries                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

export async function listReposAction(): Promise<RepoSummary[]> {
  return listReposStore();
}

export async function getRepoAction(slug: string) {
  return getRepoStore(slug);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Add                                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

const AddRepoInput = z.object({
  url: z.string().min(1),
});

export interface AddRepoResult {
  slug: string;
  suggestions: SuggestResult;
  /** Same suggestions as `suggestions.tags`, each joined against the live
   *  taxonomy so the UI can render the tag's `name` (e.g. "库") and
   *  `description` (e.g. "可被集成/调用的代码库") without a second lookup. */
  enriched: EnrichedTagSuggestion[];
  usingCustomScraper: boolean;
  /** True when we skipped the GitHub fetch because the MD file was fresh
   *  (within the 7-day TTL). Useful for the UI to show a "loaded from cache"
   *  indicator. */
  cacheHit: boolean;
}

export async function addRepoAction(input: z.infer<typeof AddRepoInput>): Promise<AddRepoResult> {
  const { url } = AddRepoInput.parse(input);
  const id = parseGitHubUrl(url);
  if (!id) {
    throw new Error(`Invalid GitHub URL: ${url}`);
  }
  const slug = repoSlug(id);

  // 0. Check the MD file's `fetchedAt`. If the user is re-adding a repo we
  //    already track AND the TTL is fresh AND we have the LLM inputs cached
  //    (topics + readme), we skip GitHub entirely. `runScraper` would still
  //    hit its on-disk / in-memory cache, so even cold MD files benefit
  //    from those layers — this check is the second line of defence.
  const existing = await getRepoStore(slug);
  let meta: import('@/lib/github').RepoMeta;
  let cacheHit = false;

  if (existing && isMetaFresh(existing.fetchedAt) && existing.readme !== '') {
    // `sizeKB` is optional on RepoDoc but required by the RepoMeta shape
    // that `frontmatterToRepoMeta` returns. Older MD files (pre-M2) won't
    // have it, so coalesce to 0.
    meta = frontmatterToRepoMeta({ ...existing, sizeKB: existing.sizeKB ?? 0 });
    cacheHit = true;
  } else {
    // 1. Fetch metadata (in-memory → on-disk → GitHub). When the MD file is
    //    stale or absent, we still benefit from the disk cache: `runScraper`
    //    returns the cached `RepoMeta` without touching the network if a
    //    fresh copy exists in `~/.cache/repo-gallay/github/`.
    meta = await runScraper(url);

    // If we DID hit the network for a pre-existing MD file (cache miss on
    // disk but file present), write back the fresh meta via `upsertRepo`
    // so future calls hit the TTL path.
    if (existing) {
      // Touch fetchedAt to mark "fresh" — upsertRepo will handle the merge.
      meta = { ...meta };
    }
  }

  // 2. Ask Claude to suggest tags (gracefully degrades if key missing).
  //    Always re-runs even on cache hit — tagging depends on current model
  //    and closed-vocabulary state, both cheap to recompute.
  const suggestions = await suggestTags({
    readme: meta.readme,
    topics: meta.topics,
    language: meta.language,
    description: meta.description,
  });

  // 3. Write the repo file. We DO NOT auto-apply the suggested tags — the user
  //    sees the suggestions in the UI and confirms which to keep.
  const llmNeedsReview = suggestions.needsReview || suggestions.tags.length === 0;
  await upsertRepo(
    {
      url,
      scraped: meta,
      tags: suggestions.tags.length > 0 ? tagsToBuckets(suggestions) : undefined,
      // Leave reviewStatus/priority/confidence at defaults.
    },
    '',
  );

  // 4. Persist the raw suggestions + needsReview flag so the UI can show
  //    the full diff even after a refresh.
  if (suggestions.tags.length > 0 || llmNeedsReview) {
    await patchRepo(slug, {
      llmSuggestedTags: suggestions.tags,
      llmNeedsReview,
    });
  }

  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
  return {
    slug,
    suggestions,
    enriched: await enrichSuggestions(suggestions.tags),
    usingCustomScraper: isUsingCustomScraper(),
    cacheHit,
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Refresh (re-fetch GitHub data, re-suggest tags)                           */
/* ────────────────────────────────────────────────────────────────────────── */

export async function refreshRepoAction(
  slug: string,
  options: { force?: boolean } = {},
): Promise<{ changed: boolean; cacheHit: boolean }> {
  const doc = await getRepoStore(slug);
  if (!doc) throw new Error(`Repo not found: ${slug}`);

  // 1. Decide whether to skip the GitHub fetch (TTL gate). Mirrors the
  //    7-day rule from `github.repo.compare.sh`. When forced, we always
  //    invalidate the cache first so even a stale on-disk entry cannot
  //    short-circuit the refresh.
  const cacheHit = !options.force && isMetaFresh(doc.fetchedAt);
  let meta: import('@/lib/github').RepoMeta;

  if (cacheHit) {
    // `sizeKB` is optional on RepoDoc but required by the RepoMeta shape
    // that `frontmatterToRepoMeta` returns. Older MD files (pre-M2) won't
    // have it, so coalesce to 0.
    meta = frontmatterToRepoMeta({ ...doc, sizeKB: doc.sizeKB ?? 0 });
  } else {
    if (options.force) {
      await invalidateScraperCache(slug);
    }
    // Single fetch — previously this action called `runScraper` twice
    // (once inside `refreshMetaStore`, once directly here). We now reuse
    // the meta returned by `refreshMetaStore`.
    const result = await refreshMetaStore(slug);
    meta = result.meta;
  }

  // 2. Re-suggest tags using whatever meta we ended up with (cached or fresh).
  const suggestions = await suggestTags({
    readme: meta.readme,
    topics: meta.topics,
    language: meta.language,
    description: meta.description,
  });
  await patchRepo(slug, {
    llmSuggestedTags: suggestions.tags,
    llmNeedsReview: suggestions.needsReview,
  });

  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
  return { changed: !cacheHit, cacheHit };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Re-suggest (smart-tagger, no GitHub fetch)                                */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Re-run the LLM tagger against the metadata already cached in the MD file
 * (`doc.readme` / `doc.topics` / `doc.language` / `doc.description`, plus
 * the GitHub-sourced signals we now feed the prompt: `repoTitle`, `stars`,
 * `forks`, `license`, `pushedAt`). Distinct from `refreshRepoAction`, which
 * re-fetches GitHub first; this is a cheap "ask Claude again" pass.
 *
 * Persists the new `llmSuggestedTags` + `llmNeedsReview` to the frontmatter
 * and returns the same suggestions enriched with the tag's `name` and
 * `description` from the taxonomy, so the UI can render meaningful labels
 * without a second round-trip.
 */
export interface ReSuggestResult {
  suggestions: SuggestResult;
  enriched: EnrichedTagSuggestion[];
}

export async function reSuggestTagsAction(slug: string): Promise<ReSuggestResult> {
  expectSlug(slug);
  const doc = await getRepoStore(slug);
  if (!doc) throw new Error(`Repo not found: ${slug}`);

  const suggestions = await suggestTags({
    readme: doc.readme,
    topics: doc.topics ?? [],
    language: doc.language,
    description: doc.description,
    repoTitle: doc.title,
    stars: doc.stars,
    forks: doc.forks,
    license: doc.license,
    pushedAt: doc.pushedAt,
  });

  await patchRepo(slug, {
    llmSuggestedTags: suggestions.tags,
    llmNeedsReview: suggestions.needsReview,
  });

  revalidatePath(`/repos/${slug}`);
  return {
    suggestions,
    enriched: await enrichSuggestions(suggestions.tags),
  };
}

/** Local helper so both addRepoAction and reSuggestTagsAction slug-validate. */
function expectSlug(s: string): void {
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(s)) {
    throw new Error(`invalid slug "${s}" (expected "owner/name")`);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Edit                                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

const TagBucketsSchema = z.object({
  shape: z.array(z.string()).default([]),
  modality: z.array(z.string()).default([]),
  task: z.array(z.string()).default([]),
  'domain-app': z.array(z.string()).default([]),
});

const UpdateTagsInput = z.object({
  slug: z.string().min(1),
  tags: TagBucketsSchema,
});

export async function updateRepoTagsAction(input: z.infer<typeof UpdateTagsInput>): Promise<void> {
  const { slug, tags } = UpdateTagsInput.parse(input);
  await patchRepo(slug, { tags });
  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
}

const UpdateNotesInput = z.object({
  slug: z.string().min(1),
  body: z.string(),
});

export async function updateRepoNotesAction(input: z.infer<typeof UpdateNotesInput>): Promise<void> {
  const { slug, body } = UpdateNotesInput.parse(input);
  await patchRepo(slug, { body });
  revalidatePath(`/repos/${slug}`);
}

const UpdateStatusInput = z.object({
  slug: z.string().min(1),
  reviewStatus: z.enum(['new', 'reading', 'digested', 'archived', 'to-try']).optional(),
  priority: z.enum(['P0', 'P1', 'P2']).optional(),
  confidence: z.enum(['low', 'medium', 'high']).optional(),
  personalRating: z.number().int().min(1).max(5).nullable().optional(),
});

export async function updateRepoStatusAction(
  input: z.infer<typeof UpdateStatusInput>,
): Promise<void> {
  const { slug, ...patch } = UpdateStatusInput.parse(input);
  await patchRepo(slug, patch);
  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Delete                                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

const DeleteInput = z.object({
  slug: z.string().min(1),
  hard: z.boolean().default(false),
});

export async function deleteRepoAction(input: z.infer<typeof DeleteInput>): Promise<void> {
  const { slug, hard } = DeleteInput.parse(input);
  await deleteRepoStore(slug, { hard });
  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Helpers                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

function tagsToBuckets(result: SuggestResult): {
  shape: string[];
  modality: string[];
  task: string[];
  'domain-app': string[];
} {
  const out = { shape: [] as string[], modality: [] as string[], task: [] as string[], 'domain-app': [] as string[] };
  for (const t of result.tags) {
    out[t.dimension].push(t.slug);
  }
  return out;
}
