import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PRICES,
  estimateCostUsd,
  evaluateBudget,
  NEAR_LIMIT_RATIO,
} from '../llm-cost';

const bucket = (over: Partial<Parameters<typeof estimateCostUsd>[0]> = {}) => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...over,
});

describe('estimateCostUsd', () => {
  it('is 0 for an empty bucket', () => {
    expect(estimateCostUsd(bucket())).toBe(0);
  });

  it('prices each token class per its per-MTok rate', () => {
    // 1M input @ $3 + 1M output @ $15 = $18
    const cost = estimateCostUsd(
      bucket({ inputTokens: 1_000_000, outputTokens: 1_000_000 }),
      { inputPerMTok: 3, outputPerMTok: 15, cacheReadPerMTok: 0, cacheWritePerMTok: 0 },
    );
    expect(cost).toBeCloseTo(18, 6);
  });

  it('includes cache read/write token costs', () => {
    const cost = estimateCostUsd(
      bucket({ cacheReadTokens: 2_000_000, cacheWriteTokens: 1_000_000 }),
      { inputPerMTok: 0, outputPerMTok: 0, cacheReadPerMTok: 0.3, cacheWritePerMTok: 3.75 },
    );
    // 2 * 0.3 + 1 * 3.75 = 4.35
    expect(cost).toBeCloseTo(4.35, 6);
  });

  it('uses DEFAULT_PRICES when none injected', () => {
    // Rely on env being unset in the test env → loadPrices() === DEFAULT_PRICES.
    const cost = estimateCostUsd(bucket({ inputTokens: 1_000_000 }));
    expect(cost).toBeCloseTo(DEFAULT_PRICES.inputPerMTok, 6);
  });
});

describe('evaluateBudget', () => {
  const prices = { inputPerMTok: 10, outputPerMTok: 0, cacheReadPerMTok: 0, cacheWritePerMTok: 0 };

  it('reports no budget when budgetUsd is null', () => {
    const s = evaluateBudget(bucket({ inputTokens: 1_000_000 }), { prices, budgetUsd: null });
    expect(s.budgetUsd).toBeNull();
    expect(s.ratio).toBeNull();
    expect(s.exceeded).toBe(false);
    expect(s.nearLimit).toBe(false);
    expect(s.costUsd).toBeCloseTo(10, 6);
  });

  it('flags exceeded when cost >= budget', () => {
    // cost = $10, budget = $8 → ratio 1.25
    const s = evaluateBudget(bucket({ inputTokens: 1_000_000 }), { prices, budgetUsd: 8 });
    expect(s.exceeded).toBe(true);
    expect(s.nearLimit).toBe(false);
    expect(s.ratio).toBeCloseTo(1.25, 6);
  });

  it('flags nearLimit at the threshold but not exceeded', () => {
    // cost = $10, budget = $12 → ratio ~0.833 (>= 0.8, < 1)
    const s = evaluateBudget(bucket({ inputTokens: 1_000_000 }), { prices, budgetUsd: 12 });
    expect(s.ratio).toBeGreaterThanOrEqual(NEAR_LIMIT_RATIO);
    expect(s.nearLimit).toBe(true);
    expect(s.exceeded).toBe(false);
  });

  it('is neither near nor exceeded well under budget', () => {
    // cost = $10, budget = $100 → ratio 0.1
    const s = evaluateBudget(bucket({ inputTokens: 1_000_000 }), { prices, budgetUsd: 100 });
    expect(s.nearLimit).toBe(false);
    expect(s.exceeded).toBe(false);
    expect(s.ratio).toBeCloseTo(0.1, 6);
  });

  it('treats a zero/negative budget as unset', () => {
    const s = evaluateBudget(bucket({ inputTokens: 1 }), { prices, budgetUsd: 0 });
    expect(s.budgetUsd).toBeNull();
    expect(s.exceeded).toBe(false);
  });
});
