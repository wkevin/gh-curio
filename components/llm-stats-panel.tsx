/**
 * LLM usage panel — the "this month's bill" view.
 *
 * Server component: the parent settings page already has the data; we
 * just render it. No client-side fetch — the panel reflects the latest
 * server-rendered snapshot. Auto-refresh on taxonomy changes flows through
 * the existing `router.refresh()` pattern when the user navigates back.
 */
import { Activity, Database, Gauge, TrendingUp, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Subset of `MonthSummary` we accept — kept structural so callers can
 *  pass API JSON straight in without a cast. */
export interface MonthStatLike {
  month: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  callCount: number;
  cacheHitRate: number;
}

interface LlmStatsPanelProps {
  current: MonthStatLike;
  previous: MonthStatLike | null;
  recent: MonthStatLike[];
  /** ISO timestamp from the API for the "last refreshed" hint. */
  serverTime?: string;
}

/** `1,234,567` — small enough helper that inlining every call site
 *  would just bloat the JSX. Returns the input unchanged if it's not
 *  a finite number. */
function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US');
}

/** `0.873` → `"87.3%"`. */
function formatPercent(rate: number): string {
  if (!Number.isFinite(rate)) return '0.0%';
  return `${(rate * 100).toFixed(1)}%`;
}

/** "1,234" → `"1.2k"` (or `"1.0M"` past 1e6). Keeps the sparkline area
 *  tight instead of overflowing the card. */
function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n < 1_000) return String(n);
  if (n < 1_000_000) return `${(n / 1_000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/**
 * Compute a "delta vs last month" percent. Returns `null` when the
 * comparison is meaningless (zero / NaN in either side) so the UI can
 * render an em-dash instead of "Infinity%" or "NaN%".
 */
function deltaPercent(curr: number, prev: number): number | null {
  if (!Number.isFinite(curr) || !Number.isFinite(prev)) return null;
  if (prev === 0) return curr === 0 ? 0 : null;
  return (curr - prev) / Math.abs(prev);
}

function Delta({ curr, prev, invert = false }: { curr: number; prev: number; invert?: boolean }) {
  const pct = deltaPercent(curr, prev);
  if (pct === null) return <span className="text-muted-foreground">—</span>;
  const positive = invert ? pct < 0 : pct > 0;
  const neutral = pct === 0;
  const color = neutral ? 'text-muted-foreground' : positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  const arrow = neutral ? '·' : pct > 0 ? '▲' : '▼';
  return <span className={cn('text-xs tabular-nums', color)}>{arrow} {formatPercent(Math.abs(pct))}</span>;
}

export function LlmStatsPanel({ current, previous, recent, serverTime }: LlmStatsPanelProps) {
  const totalTokens = current.inputTokens + current.outputTokens;
  const maxRecent = recent.reduce((m, r) => Math.max(m, r.inputTokens + r.outputTokens), 0);

  return (
    <div className="space-y-6">
      {/* Headline metrics — five cards, four-up on md+, single column on sm */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <HeadlineCard
          icon={<Activity className="h-4 w-4" />}
          label="LLM calls"
          value={formatNumber(current.callCount)}
          delta={previous ? <Delta curr={current.callCount} prev={previous.callCount} /> : null}
        />
        <HeadlineCard
          icon={<TrendingUp className="h-4 w-4" />}
          label="Input tokens"
          value={formatNumber(current.inputTokens)}
          delta={previous ? <Delta curr={current.inputTokens} prev={previous.inputTokens} /> : null}
          hint={current.cacheReadTokens > 0 ? `incl. ${formatCompact(current.cacheReadTokens)} from cache` : null}
        />
        <HeadlineCard
          icon={<Zap className="h-4 w-4" />}
          label="Output tokens"
          value={formatNumber(current.outputTokens)}
          delta={previous ? <Delta curr={current.outputTokens} prev={previous.outputTokens} /> : null}
        />
        <HeadlineCard
          icon={<Gauge className="h-4 w-4" />}
          label="Cache hit rate"
          value={formatPercent(current.cacheHitRate)}
          delta={
            previous ? (
              <Delta curr={current.cacheHitRate} prev={previous.cacheHitRate} invert />
            ) : null
          }
          hint={current.cacheHitRate === 0 ? 'No cache reads yet' : null}
        />
      </div>

      {/* Breakdown card — input / output / cacheRead / cacheWrite split */}
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">
              Token breakdown <span className="font-normal text-muted-foreground">— {current.month}</span>
            </h2>
            <p className="text-xs text-muted-foreground">Total {formatNumber(totalTokens)} tokens across {formatNumber(current.callCount)} calls</p>
          </div>
          {serverTime && (
            <p className="text-xs text-muted-foreground" title={serverTime}>
              refreshed {new Date(serverTime).toLocaleTimeString()}
            </p>
          )}
        </div>
        <div className="mt-4 space-y-2">
          <Bar label="Input (paid)" value={current.inputTokens - current.cacheReadTokens} total={totalTokens} tone="foreground" />
          <Bar label="Cache read (0.10x)" value={current.cacheReadTokens} total={totalTokens} tone="emerald" />
          <Bar label="Cache write" value={current.cacheWriteTokens} total={totalTokens} tone="amber" />
          <Bar label="Output" value={current.outputTokens} total={totalTokens} tone="blue" />
        </div>
      </div>

      {/* Recent months — compact bar chart of total tokens per month.
          Kept to last 3 by default so the panel fits without scrolling. */}
      {recent.length > 0 && (
        <div className="rounded-xl border bg-card p-5">
          <h2 className="text-sm font-semibold">Recent months</h2>
          <p className="text-xs text-muted-foreground">Total tokens per calendar month (UTC).</p>
          <div className="mt-4 space-y-2">
            {recent.map((r) => {
              const total = r.inputTokens + r.outputTokens;
              const pct = maxRecent > 0 ? total / maxRecent : 0;
              const hit = formatPercent(r.cacheHitRate);
              return (
                <div key={r.month} className="flex items-center gap-3 text-xs">
                  <span className="w-16 font-mono text-muted-foreground">{r.month}</span>
                  <div className="relative h-3 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className="absolute inset-y-0 left-0 bg-foreground/80"
                      style={{ width: `${Math.max(2, pct * 100)}%` }}
                      aria-hidden
                    />
                  </div>
                  <span className="w-20 text-right tabular-nums">{formatCompact(total)}</span>
                  <span className="w-14 text-right tabular-nums text-muted-foreground">{hit}</span>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex justify-end gap-6 text-[10px] uppercase tracking-wide text-muted-foreground">
            <span>total tokens</span>
            <span>cache hit</span>
          </div>
        </div>
      )}

      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <Database className="h-3 w-3" />
        Stats persist in <code className="font-mono">$USER_ROOT/.llm-stats.json</code> and are updated after every successful LLM call.
      </p>
    </div>
  );
}

function HeadlineCard({
  icon,
  label,
  value,
  delta,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  delta: React.ReactNode;
  hint?: string | null;
}) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          {icon}
          {label}
        </span>
        {delta}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Bar({
  label,
  value,
  total,
  tone,
}: {
  label: string;
  value: number;
  total: number;
  tone: 'foreground' | 'emerald' | 'amber' | 'blue';
}) {
  const pct = total > 0 ? (value / total) * 100 : 0;
  const toneClass = {
    foreground: 'bg-foreground/80',
    emerald: 'bg-emerald-500',
    amber: 'bg-amber-500',
    blue: 'bg-blue-500',
  }[tone];
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs">
        <span>{label}</span>
        <span className="tabular-nums text-muted-foreground">
          {formatNumber(value)} · {pct.toFixed(1)}%
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full', toneClass)} style={{ width: `${Math.max(0.5, pct)}%` }} aria-hidden />
      </div>
    </div>
  );
}