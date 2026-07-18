import type { MonthBucket } from './llm-stats';

/**
 * IF-03-08 — monthly LLM cost estimation + budget alerting.
 *
 * `lib/llm-stats.ts` accumulates token counts per calendar month but has no
 * notion of money. This module turns those token counts into an estimated
 * USD cost and compares it against an optional monthly budget so the user
 * gets warned BEFORE an accidental large bill (rather than discovering it on
 * the vendor invoice).
 *
 * ## Estimate, not invoice
 *
 * The stats file aggregates tokens across ALL models into one bucket (it does
 * not break down by model). So the cost here is a **blended estimate** using a
 * single configurable price set — good enough for a threshold alarm, not a
 * billing-grade figure. Point the prices at whatever model you actually run
 * via the `CURIO_LLM_PRICE_*` env vars.
 *
 * ## Configuration (all optional, env-driven)
 *
 *   - `CURIO_LLM_PRICE_INPUT`        USD per 1M input tokens
 *   - `CURIO_LLM_PRICE_OUTPUT`       USD per 1M output tokens
 *   - `CURIO_LLM_PRICE_CACHE_READ`   USD per 1M cache-read tokens
 *   - `CURIO_LLM_PRICE_CACHE_WRITE`  USD per 1M cache-write tokens
 *   - `CURIO_LLM_MONTHLY_BUDGET_USD` budget threshold; alerting is OFF when unset
 */

/** Prices in USD per **one million** tokens. */
export interface TokenPrices {
  inputPerMTok: number;
  outputPerMTok: number;
  cacheReadPerMTok: number;
  cacheWritePerMTok: number;
}

/**
 * Default blended prices (USD / 1M tokens). These approximate Claude
 * Sonnet-class list rates as a sensible starting point — they are NOT an
 * authoritative quote. Override every field via `CURIO_LLM_PRICE_*` to match
 * the model + tier you actually call.
 */
export const DEFAULT_PRICES: TokenPrices = {
  inputPerMTok: 3,
  outputPerMTok: 15,
  cacheReadPerMTok: 0.3,
  cacheWritePerMTok: 3.75,
};

/** Fraction of the budget at which we flag "nearing the limit" (before the
 *  hard exceed at 1.0). */
export const NEAR_LIMIT_RATIO = 0.8;

/** Parse a positive finite env number, else `fallback`. */
function envNum(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Prices from env (falling back to {@link DEFAULT_PRICES} per field). */
export function loadPrices(): TokenPrices {
  return {
    inputPerMTok: envNum('CURIO_LLM_PRICE_INPUT', DEFAULT_PRICES.inputPerMTok),
    outputPerMTok: envNum('CURIO_LLM_PRICE_OUTPUT', DEFAULT_PRICES.outputPerMTok),
    cacheReadPerMTok: envNum('CURIO_LLM_PRICE_CACHE_READ', DEFAULT_PRICES.cacheReadPerMTok),
    cacheWritePerMTok: envNum('CURIO_LLM_PRICE_CACHE_WRITE', DEFAULT_PRICES.cacheWritePerMTok),
  };
}

/** The configured monthly budget in USD, or `null` when unset/invalid
 *  (alerting disabled). */
export function monthlyBudgetUsd(): number | null {
  const raw = process.env.CURIO_LLM_MONTHLY_BUDGET_USD;
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Estimated USD cost for a month's token bucket. */
export function estimateCostUsd(
  bucket: Pick<MonthBucket, 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>,
  prices: TokenPrices = loadPrices(),
): number {
  const micros =
    bucket.inputTokens * prices.inputPerMTok +
    bucket.outputTokens * prices.outputPerMTok +
    bucket.cacheReadTokens * prices.cacheReadPerMTok +
    bucket.cacheWriteTokens * prices.cacheWritePerMTok;
  return micros / 1_000_000;
}

/** Budget evaluation result. `budgetUsd === null` means no budget configured
 *  (so `exceeded`/`nearLimit` are always false). */
export interface BudgetStatus {
  costUsd: number;
  budgetUsd: number | null;
  /** costUsd / budgetUsd, or `null` when no budget is set. */
  ratio: number | null;
  /** ratio >= 1 (over budget). */
  exceeded: boolean;
  /** ratio >= NEAR_LIMIT_RATIO but not yet exceeded. */
  nearLimit: boolean;
}

/**
 * Evaluate a month's bucket against the (optional) budget. Pure — prices and
 * budget can be injected for tests; otherwise read from env.
 */
export function evaluateBudget(
  bucket: Pick<MonthBucket, 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>,
  opts?: { prices?: TokenPrices; budgetUsd?: number | null },
): BudgetStatus {
  const prices = opts?.prices ?? loadPrices();
  const budgetUsd = opts?.budgetUsd !== undefined ? opts.budgetUsd : monthlyBudgetUsd();
  const costUsd = estimateCostUsd(bucket, prices);
  if (budgetUsd == null || budgetUsd <= 0) {
    return { costUsd, budgetUsd: null, ratio: null, exceeded: false, nearLimit: false };
  }
  const ratio = costUsd / budgetUsd;
  return {
    costUsd,
    budgetUsd,
    ratio,
    exceeded: ratio >= 1,
    nearLimit: ratio >= NEAR_LIMIT_RATIO && ratio < 1,
  };
}
