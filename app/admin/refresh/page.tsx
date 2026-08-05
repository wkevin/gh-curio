import Link from 'next/link';
import { ArrowLeft, Activity, AlertCircle, Database, History, RefreshCw } from 'lucide-react';
import {
  readRefreshPage,
  readRefreshEntries,
  summarizeRefreshEntries,
  type RefreshLogEntry,
} from '@/lib/refresh-log';
import { getStatus } from '@/lib/refresh-scheduler';
import { isAdminRequest } from '@/lib/ui-visibility';
import { redirect } from 'next/navigation';
import { formatLocalTime } from '@/lib/date-format';
import { RefreshAdminPanel } from './refresh-admin-panel';

/**
 * IF-25-03 — `/admin/refresh` (UC-01-04 升级, 2026-08-05 flesh).
 *
 * RSC reading the refresh-log + scheduler status, handing them to a single
 * client component (`RefreshAdminPanel`) for the viewer / status cards /
 * manual trigger. Auth is already enforced by `middleware.ts`'s
 * `/admin/:path*` matcher; we additionally `isAdminRequest()` so a
 * stale cookie lands on `/admin/login` instead of rendering a confusing
 * empty page.
 *
 * The viewer mirrors `app/admin/audit/page.tsx` shape (pure GET links,
 * `?slug&result&trigger&page` query params, no client routing state) so
 * deep-linking a filtered view survives page reload.
 */
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

/** Filter shape exposed to the URL — all optional, all AND-ed. */
interface SearchParams {
  slug?: string;
  result?: 'ok' | 'failed' | '';
  trigger?: 'daemon' | 'manual' | 'admin' | '';
  page?: string;
}

export default async function RefreshPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  if (!(await isAdminRequest())) {
    redirect('/admin/login');
  }

  const sp = await searchParams;
  const slugFilter = sp.slug?.trim() || undefined;
  const resultFilter =
    sp.result === 'ok' || sp.result === 'failed' ? sp.result : undefined;
  const triggerFilter =
    sp.trigger === 'daemon' || sp.trigger === 'manual' || sp.trigger === 'admin'
      ? sp.trigger
      : undefined;
  const requestedPage = Number.parseInt(sp.page ?? '1', 10);
  const page = Number.isNaN(requestedPage) ? 1 : requestedPage;

  // Parallel fetch: paginated viewer page + 90d window for the status
  // cards (no extra IO — both call `readRefreshEntries` against the same
  // live file but with disjoint filters + limits).
  const nowMs = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const [page_, last7d, last30d, last90d, status] = await Promise.all([
    readRefreshPage({ slug: slugFilter, result: resultFilter, trigger: triggerFilter, page, size: PAGE_SIZE }),
    summarizeRefreshEntries(
      await readRefreshEntries({
        sinceMs: nowMs - 7 * day,
        limit: Number.MAX_SAFE_INTEGER,
      }),
    ),
    summarizeRefreshEntries(
      await readRefreshEntries({
        sinceMs: nowMs - 30 * day,
        limit: Number.MAX_SAFE_INTEGER,
      }),
    ),
    summarizeRefreshEntries(
      await readRefreshEntries({
        sinceMs: nowMs - 90 * day,
        limit: Number.MAX_SAFE_INTEGER,
      }),
    ),
    Promise.resolve(getStatus()),
  ]);

  return (
    <div className="mx-auto max-w-screen-lg px-6 py-10">
      <header className="mb-6 flex items-center gap-3">
        <Link
          href="/admin"
          className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none"
        >
          <ArrowLeft className="h-4 w-4" />
          管理
        </Link>
        <Activity className="h-5 w-5 text-muted-foreground" />
        <h1 className="text-2xl font-bold">数据刷新</h1>
      </header>

      <RefreshAdminPanel
        status={status}
        summaries={{ last7d, last30d, last90d }}
        viewer={{
          entries: page_.entries,
          page: page_.page,
          pages: page_.pages,
          total: page_.total,
          size: page_.size,
        }}
        filters={{ slug: slugFilter, result: resultFilter, trigger: triggerFilter }}
      />
    </div>
  );
}

// Re-export for `refresh-admin-panel.tsx` consumers.
export type { RefreshLogEntry };
