import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../llm', () => ({
  buildSuggestInputForSlug: vi.fn(),
  suggestTags: vi.fn(),
  // Real-ish behaviour: pick each dim's first suggestion into the buckets.
  applyLlmTop1: vi.fn((result: { tags: Array<{ slug: string; dimension: string }> }, base) => {
    const next = {
      shape: [...base.shape],
      modality: [...base.modality],
      task: [...base.task],
      domain: [...base.domain],
      industry: [...(base.industry ?? [])],
    } as Record<string, string[]>;
    for (const t of result.tags) {
      if (next[t.dimension] && next[t.dimension].length === 0) next[t.dimension].push(t.slug);
    }
    return next;
  }),
  llmTop1Changed: vi.fn(
    (a: Record<string, string[]>, b: Record<string, string[]>) =>
      JSON.stringify(a) !== JSON.stringify(b),
  ),
}));
vi.mock('../repo-store', () => ({
  patchLlmSuggestedTags: vi.fn(),
  patchRepo: vi.fn(),
  getRepo: vi.fn(),
}));
vi.mock('../user-config', () => ({ loadUserConfig: vi.fn() }));
vi.mock('../tag-dependencies', () => ({
  loadDependencies: vi.fn().mockResolvedValue([]),
  getHiddenDims: vi.fn(() => []),
}));

import { buildSuggestInputForSlug, suggestTags } from '../llm';
import { patchLlmSuggestedTags, patchRepo, getRepo } from '../repo-store';
import { loadUserConfig } from '../user-config';
import {
  runBackgroundSuggest,
  enqueueBackgroundSuggest,
  getLastBackgroundError,
  clearBackgroundError,
} from '../llm-background';

const input = { readme: '# x', topics: [], language: 'ts', description: 'x' };
const EMPTY = { shape: [], modality: [], task: [], domain: [], industry: [] };

describe('llm-background (IF-12-02)', () => {
  beforeEach(() => {
    vi.mocked(buildSuggestInputForSlug).mockReset();
    vi.mocked(suggestTags).mockReset();
    vi.mocked(patchLlmSuggestedTags).mockReset();
    vi.mocked(patchRepo).mockReset();
    vi.mocked(getRepo).mockReset();
    vi.mocked(loadUserConfig).mockReset();
    // Default: opt-in OFF so pre-existing tests don't auto-apply.
    vi.mocked(loadUserConfig).mockResolvedValue({ locale: 'zh', themePreset: 'default', isAutoApplyTop1Tags: false } as never);
    vi.mocked(getRepo).mockResolvedValue({ slug: 'o/r', tags: { ...EMPTY } } as never);
  });

  it('runBackgroundSuggest: persists tags + needsReview and never throws', async () => {
    vi.mocked(buildSuggestInputForSlug).mockResolvedValue(input);
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [{ slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' }],
      needsReview: false,
      dropped: [],
    });

    await runBackgroundSuggest('o/r');

    expect(patchLlmSuggestedTags).toHaveBeenCalledWith('o/r', {
      tags: [{ slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' }],
      needsReview: false,
    });
    expect(getLastBackgroundError('o/r')).toBeUndefined();
  });

  it('runBackgroundSuggest: skipped result → no persist, no error', async () => {
    vi.mocked(buildSuggestInputForSlug).mockResolvedValue(input);
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [],
      needsReview: true,
      dropped: [],
      skipped: true,
      reason: 'no-provider',
    });
    await runBackgroundSuggest('o/r');
    expect(patchLlmSuggestedTags).not.toHaveBeenCalled();
  });

  it('runBackgroundSuggest: suggestTags throws → recorded as lastError, never propagates', async () => {
    vi.mocked(buildSuggestInputForSlug).mockResolvedValue(input);
    vi.mocked(suggestTags).mockRejectedValue(new Error('boom'));

    await expect(runBackgroundSuggest('o/r')).resolves.toBeUndefined();
    const err = getLastBackgroundError('o/r');
    expect(err?.message).toBe('boom');
    expect(patchLlmSuggestedTags).not.toHaveBeenCalled();
  });

  it('enqueueBackgroundSuggest: returns immediately and schedules the work on a microtask', async () => {
    vi.mocked(buildSuggestInputForSlug).mockResolvedValue(input);
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [],
      needsReview: true,
      dropped: [],
      skipped: true,
    });

    const t0 = Date.now();
    enqueueBackgroundSuggest('o/r');
    // Detached — no awaits inside, should be ~instant.
    expect(Date.now() - t0).toBeLessThan(50);
    expect(patchLlmSuggestedTags).not.toHaveBeenCalled();
    // Let the microtask run.
    await new Promise((r) => setTimeout(r, 0));
    // Skipped → no persist.
  });

  it('clearBackgroundError wipes the recorded error', async () => {
    vi.mocked(buildSuggestInputForSlug).mockResolvedValue(input);
    vi.mocked(suggestTags).mockRejectedValue(new Error('x'));
    await runBackgroundSuggest('o/r');
    expect(getLastBackgroundError('o/r')).toBeDefined();
    clearBackgroundError('o/r');
    expect(getLastBackgroundError('o/r')).toBeUndefined();
  });

  // ── UC-04-08 — auto-apply top-1 on the background/batch path ──────────────
  const withSuggestion = () => {
    vi.mocked(buildSuggestInputForSlug).mockResolvedValue(input);
    vi.mocked(suggestTags).mockResolvedValue({
      tags: [{ slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' }],
      needsReview: false,
      dropped: [],
    });
  };

  it('applies top-1 when opted in AND the repo has no tags', async () => {
    withSuggestion();
    vi.mocked(loadUserConfig).mockResolvedValue({ isAutoApplyTop1Tags: true } as never);
    vi.mocked(getRepo).mockResolvedValue({ slug: 'o/r', tags: { ...EMPTY } } as never);

    await runBackgroundSuggest('o/r');

    expect(patchLlmSuggestedTags).toHaveBeenCalled(); // suggestions still persisted
    expect(patchRepo).toHaveBeenCalledWith('o/r', { tags: { ...EMPTY, shape: ['lib'] } });
  });

  it('does NOT apply top-1 when the opt-in flag is off (default)', async () => {
    withSuggestion();
    vi.mocked(loadUserConfig).mockResolvedValue({ isAutoApplyTop1Tags: false } as never);

    await runBackgroundSuggest('o/r');

    expect(patchLlmSuggestedTags).toHaveBeenCalled();
    expect(patchRepo).not.toHaveBeenCalled();
  });

  it('does NOT overwrite when the repo already has tags (人优先)', async () => {
    withSuggestion();
    vi.mocked(loadUserConfig).mockResolvedValue({ isAutoApplyTop1Tags: true } as never);
    vi.mocked(getRepo).mockResolvedValue({ slug: 'o/r', tags: { ...EMPTY, shape: ['cli'] } } as never);

    await runBackgroundSuggest('o/r');

    expect(patchRepo).not.toHaveBeenCalled();
  });

  it('top-1 failure never blocks suggestion persistence', async () => {
    withSuggestion();
    vi.mocked(loadUserConfig).mockResolvedValue({ isAutoApplyTop1Tags: true } as never);
    vi.mocked(getRepo).mockRejectedValue(new Error('disk gone'));

    await expect(runBackgroundSuggest('o/r')).resolves.toBeUndefined();
    expect(patchLlmSuggestedTags).toHaveBeenCalled();
    expect(patchRepo).not.toHaveBeenCalled();
    // The suggest itself succeeded, so no background error is recorded.
    expect(getLastBackgroundError('o/r')).toBeUndefined();
  });
});
