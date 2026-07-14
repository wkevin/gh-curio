import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../llm', () => ({
  buildSuggestInputForSlug: vi.fn(),
  suggestTags: vi.fn(),
}));
vi.mock('../repo-store', () => ({
  patchLlmSuggestedTags: vi.fn(),
}));

import { buildSuggestInputForSlug, suggestTags } from '../llm';
import { patchLlmSuggestedTags } from '../repo-store';
import {
  runBackgroundSuggest,
  enqueueBackgroundSuggest,
  getLastBackgroundError,
  clearBackgroundError,
} from '../llm-background';

const input = { readme: '# x', topics: [], language: 'ts', description: 'x' };

describe('llm-background (IF-12-02)', () => {
  beforeEach(() => {
    vi.mocked(buildSuggestInputForSlug).mockReset();
    vi.mocked(suggestTags).mockReset();
    vi.mocked(patchLlmSuggestedTags).mockReset();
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
});
