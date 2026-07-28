/**
 * Background LLM tagging (IF-12-02 / DA-17).
 *
 * Fire-and-forget scheduler for `suggestTags`. The batch-add path
 * (`addRepoBatchAction`) and the detached single-add path
 * (`addRepoAction({ llmDetach: true })`) call `enqueueBackgroundSuggest`
 * instead of blocking the Server Action on a 5-15s LLM round-trip. The result
 * is written via `patchLlmSuggestedTags`, which rewrites `notes.md` and trips
 * the fs-watcher → SSE → detail page (DA-11) — so the "AI 建议" bar fills in
 * live with no new transport.
 *
 * Errors never propagate to the (already-returned) caller: they're recorded in
 * a per-slug `lastError` map so the UI can surface "AI 建议生成失败" instead of
 * failing silently. Process exit loses in-flight work — acceptable for a
 * single-user local app; the user can hit "重新建议" to retry (DA-17).
 *
 * `enqueueBackgroundSuggest` is the single seam to later swap for a real
 * worker/queue without touching call sites.
 */
import { childLogger } from './logger';
import {
  buildSuggestInputForSlug,
  suggestTags,
  applyLlmTop1,
  llmTop1Changed,
  type SuggestInput,
} from './llm';
import { patchLlmSuggestedTags, patchRepo, getRepo } from './repo-store';
import { loadUserConfig } from './user-config';
import { loadDependencies, getHiddenDims } from './tag-dependencies';
import type { TagBuckets } from './frontmatter';

const bgLog = childLogger('llm-background');

export interface BackgroundSuggestError {
  slug: string;
  message: string;
  /** ms epoch when the failure was recorded. */
  at: number;
}

/** Per-slug last-error store. Module-scoped (single process); best-effort. */
const lastErrors = new Map<string, BackgroundSuggestError>();

/** Read the last background-suggest error for a slug (UI "generation failed"). */
export function getLastBackgroundError(slug: string): BackgroundSuggestError | undefined {
  return lastErrors.get(slug);
}

/** Clear a recorded error (e.g. before a retry). */
export function clearBackgroundError(slug: string): void {
  lastErrors.delete(slug);
}

/**
 * UC-04-08 — apply the LLM top-1 tag of each empty dim to a freshly-added
 * repo, mirroring the synchronous `addRepoAction` path but for the
 * background/batch case. Only runs when the user opted in
 * (`isAutoApplyTop1Tags`) and the repo currently has NO tags (人优先 — never
 * overwrite). Never throws — top-1 is a UX nicety, not critical to tagging.
 */
async function maybeAutoApplyTop1(
  slug: string,
  result: Awaited<ReturnType<typeof suggestTags>>,
): Promise<void> {
  if (result.tags.length === 0) return;
  try {
    let autoApply = false;
    try {
      autoApply = (await loadUserConfig()).isAutoApplyTop1Tags ?? false;
    } catch {
      autoApply = false;
    }
    if (!autoApply) return;

    const doc = await getRepo(slug);
    const cur = doc?.tags;
    const allEmpty =
      !cur ||
      (cur.shape.length === 0 &&
        cur.modality.length === 0 &&
        cur.task.length === 0 &&
        cur.domain.length === 0);
    if (!allEmpty) return; // 人优先 — repo already has tags; don't overwrite.

    const deps = await loadDependencies();
    const shapeSlugs = result.tags.filter((t) => t.dimension === 'shape').map((t) => t.slug);
    const hiddenDims = new Set(getHiddenDims(deps, { shape: shapeSlugs }));
    const emptyBuckets: TagBuckets = { shape: [], modality: [], task: [], domain: [], industry: [] };
    const next = applyLlmTop1(result, emptyBuckets, { hiddenDims });
    if (llmTop1Changed(emptyBuckets, next)) {
      await patchRepo(slug, { tags: next });
      bgLog.info(
        { slug, dims: Object.entries(next).filter(([, v]) => v.length).map(([k]) => k) },
        'UC-04-08: applied LLM top-1 tags (background path)',
      );
    }
  } catch (err) {
    bgLog.warn(
      { slug, err: (err as Error).message },
      'UC-04-08: background top-1 apply failed; leaving tags empty',
    );
  }
}

/**
 * Run the LLM suggest + persist for `slug`, awaiting completion. Never throws —
 * failures are recorded via `lastErrors`. Exported (and awaitable) so tests can
 * assert the persisted result and the error path deterministically without
 * racing a detached microtask.
 *
 * @param slug       repo slug (`owner/name`)
 * @param freshMeta  optional freshly-fetched signals (readme/topics/…) to seed
 *                   the suggest input when `readme.md` isn't on disk yet.
 */
export async function runBackgroundSuggest(slug: string, freshMeta?: SuggestInput): Promise<void> {
  lastErrors.delete(slug);
  try {
    const input = await buildSuggestInputForSlug(slug, freshMeta);
    const result = await suggestTags(input);
    // Skipped (no key / empty input) → nothing meaningful to persist.
    if (result.skipped) return;
    await patchLlmSuggestedTags(slug, {
      tags: result.tags,
      needsReview: result.needsReview || result.tags.length === 0,
    });
    bgLog.info({ slug, tagCount: result.tags.length }, 'background LLM suggest persisted');

    // UC-04-08 — auto-apply top-1 on the background/batch path too. The
    // synchronous `addRepoAction` path applies top-1 inline, but batch adds
    // (`llmDetach: true`) return before that block runs, so without this the
    // top-1 tags would never land for batch-added repos.
    //
    // Gates: the explicit opt-in flag (admin-only settable via
    // `setAutoApplyTop1TagsAction`) + 人优先 (only when the repo has NO tags
    // yet, so we never overwrite user/existing tags). We do NOT consult
    // `getUiVisibility()` here — this runs detached, outside any request
    // scope, so `cookies()` is unavailable; the opt-in flag is the gate.
    await maybeAutoApplyTop1(slug, result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    lastErrors.set(slug, { slug, message, at: Date.now() });
    bgLog.warn({ slug, err: message }, 'background LLM suggest failed');
  }
}

/**
 * Fire-and-forget: schedule `runBackgroundSuggest` on a detached microtask and
 * return immediately. The caller (a Server Action) can `revalidatePath` +
 * return without waiting for the LLM.
 */
export function enqueueBackgroundSuggest(slug: string, freshMeta?: SuggestInput): void {
  void Promise.resolve().then(() => runBackgroundSuggest(slug, freshMeta));
}
