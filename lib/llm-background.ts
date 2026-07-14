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
import { buildSuggestInputForSlug, suggestTags, type SuggestInput } from './llm';
import { patchLlmSuggestedTags } from './repo-store';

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
