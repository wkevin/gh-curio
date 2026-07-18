import { currentMonth, getMonthlySummary, getRecentMonthlySummaries } from '@/lib/llm-stats';
import { evaluateBudget } from '@/lib/llm-cost';

/**
 * `GET /api/llm-stats` — returns LLM token usage + cache-hit-rate.
 *
 * Query params (all optional):
 *   - `month=YYYY-MM`  → return a single month (default: current month).
 *   - `history=N`      → also include the last `N` months as `recent[]`,
 *                       oldest-first (default 3). Set to 0 to omit.
 *
 * Response shape:
 *
 *   {
 *     current: { month, inputTokens, outputTokens, cacheReadTokens,
 *                cacheWriteTokens, callCount, cacheHitRate },
 *     previous: { ... same shape, one month back ... },
 *     recent:   [ ... last N months, oldest first ... ],
 *     serverTime: "2026-07-03T..."
 *   }
 *
 * `serverTime` lets clients (e.g. the settings page) display a
 * "last refreshed" hint without having to guess the server clock.
 *
 * Cheap on purpose: one read of a small JSON file. Safe to call on every
 * settings-page render.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function shiftMonth(month: string, deltaMonths: number): string {
  const [y, m] = month.split('-').map((s) => Number(s));
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return currentMonth(d);
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const monthParam = url.searchParams.get('month');
  const month = monthParam && MONTH_RE.test(monthParam) ? monthParam : currentMonth();

  const historyParam = url.searchParams.get('history');
  const history = (() => {
    if (historyParam === null) return 3;
    const n = Number(historyParam);
    if (!Number.isFinite(n) || n < 0 || n > 24) return 3;
    return Math.floor(n);
  })();

  const [current, previous, recent] = await Promise.all([
    getMonthlySummary(month),
    getMonthlySummary(shiftMonth(month, -1)),
    history > 0 ? getRecentMonthlySummaries(history) : Promise.resolve([]),
  ]);

  return Response.json({
    current,
    previous,
    recent,
    // IF-03-08 — estimated USD cost of the current month + budget status.
    // `budget.budgetUsd` is null when CURIO_LLM_MONTHLY_BUDGET_USD is unset.
    budget: evaluateBudget(current),
    serverTime: new Date().toISOString(),
    // Echo the requested month so a client passing `?month=2026-08` can
    // confirm what it actually got back (and avoid timezone confusion).
    requestedMonth: month,
  });
}