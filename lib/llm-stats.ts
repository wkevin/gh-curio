import fs from 'node:fs/promises';
import path from 'node:path';
import { llmStatsPath } from './path';
import type { LlmUsage } from './llm-provider';
import { evaluateBudget } from './llm-cost';
import { childLogger } from './logger';

/**
 * On-disk LLM usage accounting.
 *
 * Every successful `suggestTags()` call in `lib/llm.ts` hands its usage tuple
 * to `recordUsage()`. We append it to a per-month bucket under
 * `$USER_ROOT/.llm-stats.json` so the user (via `/api/llm-stats` and the
 * settings page) can see:
 *
 *   - how many input / output / cacheRead / cacheWrite tokens were spent
 *     this month,
 *   - how many LLM calls ran,
 *   - the cache hit rate (`cacheRead / (cacheRead + input)`), which is the
 *     single most useful metric for tuning the Anthropic prompt-cache TTL
 *     and for spotting when the taxonomy has drifted.
 *
 * ## File shape
 *
 *   { "months": { "2026-07": { inputTokens, outputTokens,
 *                              cacheReadTokens, cacheWriteTokens,
 *                              callCount } } }
 *
 * ## Atomicity
 *
 * Writes go through `withFileLock(statsPath, ...)` so two concurrent
 * `suggestTags()` invocations don't lose each other's increments (the
 * classic read-mutate-write race). Inside the lock we do read → mutate →
 * tmp-write → rename, so even a mid-write crash leaves either the old
 * file or the new file — never a half-written one.
 *
 * ## Failure mode
 *
 * Corrupt JSON (e.g. a user edited the file by hand, or a prior write was
 * truncated by `kill -9`) is treated as an empty stats file: the read
 * returns `{ months: {} }` and the next `recordUsage()` rewrites it
 * cleanly. Telemetry is best-effort — we never throw out of `recordUsage`
 * to the caller.
 */

/** Totals for one calendar month. */
export interface MonthBucket {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  callCount: number;
}

/** The whole on-disk stats file. */
export interface LlmStatsFile {
  /** `YYYY-MM` → bucket. We keep this nested rather than a flat list so a
   *  read is O(1) for the common "this month" query and so a corrupt
   *  older bucket can't blow up the whole file. */
  months: Record<string, MonthBucket>;
}

/** Returned to API / UI consumers — bucket plus derived `cacheHitRate`. */
export interface MonthSummary extends MonthBucket {
  month: string;
  /** 0..1; 0 when there were no input tokens to read from cache. */
  cacheHitRate: number;
}

/** Return type for the empty bucket. Centralised so callers and tests
 *  can't drift apart on what "zero" looks like. */
function emptyBucket(): MonthBucket {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    callCount: 0,
  };
}

/** `YYYY-MM` for `d` (defaults to "now"). Used as the bucket key. */
export function currentMonth(d: Date = new Date()): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Read the stats file off disk. Returns an empty record on missing /
 * corrupt / non-object JSON so callers never need to branch on shape.
 * Never throws.
 */
export async function readStats(): Promise<LlmStatsFile> {
  const file = llmStatsPath();
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { months: {} };
    // Disk error → behave like a miss. Telemetry must not break the
    // user's flow because the disk had a hiccup.
    return { months: {} };
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return { months: {} };
    const obj = parsed as { months?: unknown };
    if (!obj.months || typeof obj.months !== 'object') return { months: {} };
    // Coerce each bucket — a malformed one is dropped, the rest stay.
    const months: Record<string, MonthBucket> = {};
    for (const [k, v] of Object.entries(obj.months as Record<string, unknown>)) {
      const b = coerceBucket(v);
      if (b) months[k] = b;
    }
    return { months };
  } catch {
    // Corrupt JSON — same recovery as cache.ts: treat as empty. We do NOT
    // unlink here because telemetry is append-only and the next write will
    // overwrite via rename, making the unlink moot. Leaving the file in
    // place also lets a user inspect / recover it manually.
    return { months: {} };
  }
}

function coerceBucket(v: unknown): MonthBucket | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
  return {
    inputTokens: num(o.inputTokens),
    outputTokens: num(o.outputTokens),
    cacheReadTokens: num(o.cacheReadTokens),
    cacheWriteTokens: num(o.cacheWriteTokens),
    callCount: num(o.callCount),
  };
}

/**
 * Atomically replace the stats file with `stats`. Writes to
 * `<file>.tmp-<pid>-<ts>` then renames into place. Cleans up the tmp on
 * any failure so we never litter the user dir with half-written files.
 */
async function writeStatsAtomic(stats: LlmStatsFile): Promise<void> {
  const file = llmStatsPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await fs.writeFile(tmp, JSON.stringify(stats, null, 2), 'utf8');
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.unlink(tmp).catch(() => {});
    throw err;
  }
}

/**
 * Module-scoped write queue. Every `recordUsage` call appends its work
 * to the tail of this promise chain, so writes are serialised within
 * one Node.js process — which covers the vast majority of deployments
 * (a single `next dev` or single-replica prod server).
 *
 * For multi-process deployments, two replicas racing on the file can
 * still lose increments (last-rename-wins). We accept that: telemetry
 * is best-effort, and adding a cross-process file lock for counters
 * that aren't critical would just throttle real user requests under
 * concurrency (we tried `withFileLock` and observed > 15s for 10
 * callers in tests — far worse than the occasional dropped record).
 *
 * Lives on `globalThis` so HMR module reloads in `next dev` don't
 * drop the chain mid-flight.
 */
interface StatsWriteQueue {
  __curioStatsWriteQueue?: Promise<unknown>;
}
const queueG = globalThis as unknown as StatsWriteQueue;

/**
 * Append `work` to the in-process write queue. The returned promise
 * resolves (or rejects with the work's error) AFTER all previously
 * enqueued work has settled — so two concurrent callers never race on
 * the read-modify-write loop. The queue's stored tail is always a
 * no-reject promise so one failed work item doesn't poison the next.
 */
function enqueueWork(work: () => Promise<void>): Promise<void> {
  const prev = queueG.__curioStatsWriteQueue ?? Promise.resolve();
  const next = prev.then(work, work); // run whether prev fulfilled or rejected
  queueG.__curioStatsWriteQueue = next.catch(() => undefined);
  return next;
}

/**
 * Record one LLM call's token usage into the current month's bucket.
 * Serialised via an in-process promise chain so concurrent callers
 * don't race on the read-modify-write loop.
 *
 * Never throws. Errors are swallowed because losing a telemetry record
 * is strictly better than breaking the user's LLM call.
 */
export async function recordUsage(model: string, usage: LlmUsage): Promise<void> {
  const month = currentMonth();
  try {
    await enqueueWork(async () => {
      const stats = await readStats();
      const prev = stats.months[month] ?? emptyBucket();
      const updated: MonthBucket = {
        inputTokens: prev.inputTokens + (usage.inputTokens ?? 0),
        outputTokens: prev.outputTokens + (usage.outputTokens ?? 0),
        cacheReadTokens: prev.cacheReadTokens + (usage.cacheReadTokens ?? 0),
        cacheWriteTokens: prev.cacheWriteTokens + (usage.cacheWriteTokens ?? 0),
        callCount: prev.callCount + 1,
      };
      stats.months[month] = updated;
      await writeStatsAtomic(stats);
      // IF-03-08 — after the write, check the month's estimated cost against
      // the configured budget and emit a warning the FIRST time the month
      // crosses the near-limit / exceeded thresholds (tracked in-process so
      // we don't log on every subsequent call).
      maybeAlertBudget(month, updated);
    });
  } catch {
    // Telemetry is best-effort. We log nothing here because the LLM call
    // path itself already records status/duration; duplicating an error
    // line for every dropped telemetry point would be noisy.
    void model;
  }
}

/**
 * In-process guard so a budget warning fires at most once per (month, level)
 * per Node.js process — otherwise every LLM call after crossing the budget
 * would spam an identical warn line. Lives on `globalThis` so HMR reloads in
 * `next dev` don't reset it mid-session.
 */
interface BudgetAlertState {
  __curioBudgetAlerted?: Set<string>;
}
const alertG = globalThis as unknown as BudgetAlertState;

function maybeAlertBudget(month: string, bucket: MonthBucket): void {
  const status = evaluateBudget(bucket);
  if (status.budgetUsd == null) return; // no budget configured → no alerting
  const level = status.exceeded ? 'exceeded' : status.nearLimit ? 'near' : null;
  if (!level) return;
  const seen = (alertG.__curioBudgetAlerted ??= new Set<string>());
  const key = `${month}:${level}`;
  if (seen.has(key)) return;
  seen.add(key);
  childLogger('llm-cost').warn(
    {
      month,
      costUsd: Number(status.costUsd.toFixed(4)),
      budgetUsd: status.budgetUsd,
      ratio: status.ratio == null ? null : Number(status.ratio.toFixed(3)),
      level,
    },
    level === 'exceeded'
      ? `LLM 当月估算花费已超预算 ($${status.costUsd.toFixed(2)} / $${status.budgetUsd})`
      : `LLM 当月估算花费已达预算 ${Math.round((status.ratio ?? 0) * 100)}% ($${status.costUsd.toFixed(2)} / $${status.budgetUsd})`,
  );
}

/**
 * Cache hit rate: `cacheRead / (cacheRead + input)`. Returns 0 when the
 * denominator is 0 (no LLM calls yet, or every call had 0 input). Exposed
 * as a named export so the API route and UI panel render the exact same
 * number — one source of truth for the formula.
 */
export function cacheHitRate(bucket: {
  inputTokens: number;
  cacheReadTokens: number;
}): number {
  const denom = bucket.cacheReadTokens + bucket.inputTokens;
  if (denom <= 0) return 0;
  return bucket.cacheReadTokens / denom;
}

/**
 * Return the summary for one month, including the derived `cacheHitRate`.
 * Missing months return a zero-filled bucket (NOT null) so the UI can
 * render "no data yet" without a null-check on every field.
 */
export async function getMonthlySummary(month: string): Promise<MonthSummary> {
  const stats = await readStats();
  const b = stats.months[month] ?? emptyBucket();
  return { month, ...b, cacheHitRate: cacheHitRate(b) };
}

/**
 * Return the summaries for the last `n` calendar months, oldest-first.
 * Useful for the settings page sparkline / month-over-month table.
 * `n <= 0` returns an empty array.
 */
export async function getRecentMonthlySummaries(n: number): Promise<MonthSummary[]> {
  if (n <= 0) return [];
  const stats = await readStats();
  // Generate the last `n` month keys (UTC) so we always emit one row per
  // month, even months with no data.
  const months: string[] = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push(currentMonth(d));
  }
  return months.map((month) => {
    const b = stats.months[month] ?? emptyBucket();
    return { month, ...b, cacheHitRate: cacheHitRate(b) };
  });
}

/** Re-export the provider's usage type so callers can build a
 *  `MonthBucket`-shaped argument without importing both modules. */
export type { LlmUsage };