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
import { suggestTags, enrichSuggestions, LlmError, type SuggestResult, type EnrichedTagSuggestion } from '@/lib/llm';
import { parseGitHubUrl, repoSlug } from '@/lib/path';
import { getCachedRepoMeta } from '@/lib/cache';

/**
 * User-facing shape of an LLM failure. Lives on the server, gets serialized
 * over the Server Action boundary, and rendered as a friendly amber card on
 * the client. We deliberately do NOT pass through the raw SDK error / message
 * — those leak provider internals (model ids, key fingerprints, response
 * bodies) and are noisy for end users.
 *
 * - `category` — drives icon/colour choice and future analytics
 * - `message`  — pre-translated, human-readable, in Chinese
 * - `retryable` — UI hint for whether "click again" is worth a try
 */
export interface LlmUserError {
  category:
    | 'rate_limit'
    | 'network'
    | 'auth'
    | 'context_too_long'
    | 'invalid_response'
    | 'empty_input'
    | 'unknown';
  message: string;
  retryable: boolean;
}

/**
 * Translate any thrown error from an LLM-touching code path into a safe
 * `LlmUserError`. The category drives the user-facing copy; we do NOT trust
 * the original error message to be a useful thing to show (it can include
 * status codes, key fingerprints, response bodies, etc.).
 *
 * Falls back to `category: 'unknown'` for anything we didn't classify — the
 * raw `e.message` is shown but `retryable: true` so the user can try again.
 */
function llmErrorToUserError(e: unknown): LlmUserError {
  if (e instanceof LlmError) {
    switch (e.category) {
      case 'rate_limit':
        return {
          category: 'rate_limit',
          message: 'Claude 调用太频繁，请稍后再试',
          retryable: true,
        };
      case 'network':
        return {
          category: 'network',
          message: '网络异常，连接 Claude 失败，请检查网络后重试',
          retryable: true,
        };
      case 'auth':
        return {
          category: 'auth',
          message: 'API key 无效或过期，请检查 .env 中的 ANTHROPIC_API_KEY',
          retryable: false,
        };
      case 'context_too_long':
        return {
          category: 'context_too_long',
          message: 'README 太长，超出模型上下文，无法让 Claude 打标',
          retryable: false,
        };
      case 'invalid_response':
        return {
          category: 'invalid_response',
          message: 'Claude 返回了异常结果，请重试或检查提示词',
          retryable: true,
        };
      default:
        return {
          category: 'unknown',
          message: 'Claude 调用出现未知错误，请重试',
          retryable: true,
        };
    }
  }
  // Non-LlmError: we still surface something friendly rather than dropping it
  // on the floor. The user gets a hint, and we keep `retryable: true` because
  // we don't know whether a retry would help.
  return {
    category: 'unknown',
    message: e instanceof Error ? e.message : 'Claude 调用出现未知错误',
    retryable: true,
  };
}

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
  /** Set when `suggestTags()` failed. The repo was still saved (CRUD
   *  succeeded) — only the LLM step failed. The UI should show a friendly
   *  amber card with `message`, then proceed to the detail page. */
  llmError?: LlmUserError;
}

export async function addRepoAction(input: z.infer<typeof AddRepoInput>): Promise<AddRepoResult> {
  const { url } = AddRepoInput.parse(input);
  const id = parseGitHubUrl(url);
  if (!id) {
    throw new Error(`Invalid GitHub URL: ${url}`);
  }
  const slug = repoSlug(id);

  // 0. Check the cache layers (frontmatter → on-disk) BEFORE the network.
  //    `getCachedRepoMeta` is the smart helper: it prefers the fresh
  //    frontmatter, but falls back to the on-disk JSON cache when the
  //    frontmatter's `readme` is empty (e.g. pre-M2 MD files that
  //    predate `topics` / `readme` being persisted). A non-null return
  //    here means we can skip the GitHub fetch entirely.
  const existing = await getRepoStore(slug);

  // `sizeKB` is optional on `RepoDoc` but required by the `RepoFrontmatter`
  // shape that `getCachedRepoMeta` accepts. Older MD files (pre-M2) won't
  // have it, so coalesce to 0 — same pattern as `refreshRepoAction`.
  const frontmatterLike = existing
    ? { ...existing, sizeKB: existing.sizeKB ?? 0 }
    : null;

  // 1. Decide `meta` + `cacheHit` in one place so the compiler can see
  //    that exactly one branch assigns `meta`.
  let meta: import('@/lib/github').RepoMeta;
  let cacheHit: boolean;
  if (frontmatterLike) {
    const cached = await getCachedRepoMeta(id.owner, id.name, frontmatterLike);
    if (cached) {
      meta = cached;
      cacheHit = true;
    } else {
      // Cold path — fetch metadata (in-memory → on-disk → GitHub).
      // `runScraper` itself checks both cache layers before touching
      // the network, so this still honours the 7-day TTL even on a
      // brand-new MD file.
      meta = await runScraper(url);
      cacheHit = false;
    }
  } else {
    // No existing MD file — must scrape (or hit the cold-path cache).
    meta = await runScraper(url);
    cacheHit = false;
  }

  // 2. Ask Claude to suggest tags (gracefully degrades if key missing).
  //    Always re-runs even on cache hit — tagging depends on current model
  //    and closed-vocabulary state, both cheap to recompute.
  //
  //    LLM failures here are SOFT — we still want the repo saved and the
  //    user redirected to the detail page. The repo was successfully fetched
  //    and is a perfectly good record; only the tag-suggestion step failed.
  //    We capture the error in `llmError` so the UI can show a friendly
  //    amber card, and proceed with an empty `SuggestResult` so the file
  //    write below doesn't break. Scraper / repo CRUD failures above are
  //    NOT caught here — those are real errors that should still throw.
  let suggestions: SuggestResult;
  let llmError: LlmUserError | undefined;
  try {
    suggestions = await suggestTags({
      readme: meta.readme,
      topics: meta.topics,
      language: meta.language,
      description: meta.description,
    });
  } catch (e) {
    suggestions = { tags: [], needsReview: true, dropped: [], skipped: true, reason: 'no-provider' };
    llmError = llmErrorToUserError(e);
  }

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
  //    the full diff even after a refresh. Skip when the LLM call failed —
  //    we have nothing to persist and `patchRepo` would just write empties.
  if (!llmError && (suggestions.tags.length > 0 || llmNeedsReview)) {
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
    ...(llmError ? { llmError } : {}),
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
  //
  //    `getCachedRepoMeta` is the smart cache helper: it prefers the
  //    fresh frontmatter, but falls back to the on-disk JSON cache when
  //    the frontmatter's `readme` is empty (e.g. pre-M2 MD files that
  //    predate `topics` / `readme` being persisted). This closes the
  //    gap that previously forced a re-fetch on every refresh for
  //    legacy repos.
  const id = parseGitHubUrl(slug);
  if (!id) throw new Error(`Invalid slug: ${slug}`);
  // `sizeKB` is optional on `RepoDoc` but required by the `RepoFrontmatter`
  // shape that `getCachedRepoMeta` accepts. Older MD files (pre-M2) won't
  // have it, so coalesce to 0.
  const frontmatterLike = { ...doc, sizeKB: doc.sizeKB ?? 0 };

  // 1. Decide `meta` + `cacheHit` in one place so the compiler can see
  //    that exactly one branch assigns `meta`.
  let meta: import('@/lib/github').RepoMeta;
  let cacheHit: boolean;
  if (!options.force) {
    const cached = await getCachedRepoMeta(id.owner, id.name, frontmatterLike);
    if (cached) {
      meta = cached;
      cacheHit = true;
    } else {
      // Single fetch — previously this action called `runScraper` twice
      // (once inside `refreshMetaStore`, once directly here). We now reuse
      // the meta returned by `refreshMetaStore`.
      const result = await refreshMetaStore(slug);
      meta = result.meta;
      cacheHit = false;
    }
  } else {
    // Forced: invalidate first so even a stale on-disk entry cannot
    // short-circuit the refresh, then re-fetch.
    await invalidateScraperCache(slug);
    const result = await refreshMetaStore(slug);
    meta = result.meta;
    cacheHit = false;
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
  /** Set when `suggestTags()` failed. The detail page can show a friendly
   *  amber card with `message`; the existing `llmSuggestedTags` in the MD
   *  file is left untouched (no destructive overwrites from a failed call). */
  llmError?: LlmUserError;
}

export async function reSuggestTagsAction(slug: string): Promise<ReSuggestResult> {
  expectSlug(slug);
  const doc = await getRepoStore(slug);
  if (!doc) throw new Error(`Repo not found: ${slug}`);

  // LLM failures are SOFT — return them as `llmError` so the UI can render
  // a friendly message and let the user retry. Slug + repo-existence errors
  // above still throw (those are real bugs / bad input).
  let suggestions: SuggestResult;
  let llmError: LlmUserError | undefined;
  try {
    suggestions = await suggestTags({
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
  } catch (e) {
    suggestions = { tags: [], needsReview: true, dropped: [], skipped: true, reason: 'no-provider' };
    llmError = llmErrorToUserError(e);
  }

  if (!llmError) {
    await patchRepo(slug, {
      llmSuggestedTags: suggestions.tags,
      llmNeedsReview: suggestions.needsReview,
    });
  }

  revalidatePath(`/repos/${slug}`);
  return {
    suggestions,
    enriched: await enrichSuggestions(suggestions.tags),
    ...(llmError ? { llmError } : {}),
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
