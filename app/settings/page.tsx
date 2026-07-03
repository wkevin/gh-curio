import Link from 'next/link';
import { ArrowLeft, Settings as SettingsIcon } from 'lucide-react';
import { LlmStatsPanel } from '@/components/llm-stats-panel';
import { currentMonth, getMonthlySummary, getRecentMonthlySummaries } from '@/lib/llm-stats';

/**
 * Settings hub. Today: only the LLM usage panel. Designed as the home for
 * future settings (theme, telemetry, scraper toggles) so we don't have to
 * refactor the URL when those land.
 *
 * Data flow: the page reads the stats file on the server and renders the
 * panel synchronously — no client-side fetch, no skeleton state, no
 * waterfall. Refreshes happen when the user navigates back to the page
 * (router.refresh() from any tag-editor / note-editor action reaches here
 * too via the shared SSE → refresh wiring in `components/fs-event-listener`).
 */

type SearchParams = Promise<{ month?: string }>;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export default async function SettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const month = sp.month && MONTH_RE.test(sp.month) ? sp.month : currentMonth();

  // Always pull current + previous month + a 3-month tail so the panel
  // can show the headline card, the previous-month delta, and the small
  // bar chart in one round trip.
  const [current, previous, recent] = await Promise.all([
    getMonthlySummary(month),
    getMonthlySummary(shiftMonth(month, -1)),
    getRecentMonthlySummaries(3),
  ]);

  return (
    <div className="mx-auto max-w-screen-lg px-6 py-10">
      <Link
        href="/"
        className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground focus:outline-none"
      >
        <ArrowLeft className="h-4 w-4" />
        返回仓库列表
      </Link>

      <header className="mt-4 flex items-center gap-3">
        <SettingsIcon className="h-6 w-6 text-muted-foreground" />
        <div>
          <h1 className="text-2xl font-bold">设置</h1>
          <p className="text-sm text-muted-foreground">
            Token 用量、缓存命中率以及其他应用配置都在这里。
          </p>
        </div>
      </header>

      <section className="mt-8">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          LLM 用量
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          计数器在每个 UTC 月初清零。在 Anthropic 上，缓存读取按常规输入费用的 10% 计费，命中率越高成本越低。
        </p>
        <div className="mt-4">
          <LlmStatsPanel current={current} previous={previous} recent={recent} serverTime={new Date().toISOString()} />
        </div>
      </section>
    </div>
  );
}

/** Mirrors the helper in `app/api/llm-stats/route.ts`. Kept inline because
 *  this page is server-only and the API route is a separate execution
 *  context — duplicating 4 lines is cheaper than wiring a shared util. */
function shiftMonth(month: string, deltaMonths: number): string {
  const [y, m] = month.split('-').map((s) => Number(s));
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return currentMonth(d);
}