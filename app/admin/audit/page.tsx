import Link from 'next/link';
import { Shield, ArrowLeft } from 'lucide-react';
import { readAuditPage, type AuditAction, type AuditRecord } from '@/lib/audit-log';
import { formatLocalTime } from '@/lib/date-format';

/**
 * UC-09-05 — admin audit timeline.
 *
 * Reads the append-only audit log newest-first and renders it as a timeline
 * with optional `?action=` and `?slug=` filters (plain GET links so the
 * whole thing stays a server component). Access is gated by `middleware.ts`
 * (the `/admin/*` matcher), so no per-page auth check is needed here.
 */
export const dynamic = 'force-dynamic';

const ACTIONS: AuditAction[] = [
  'addRepo',
  'deleteRepo',
  'restoreRepo',
  'purgeRepo',
  'updateRepoTags',
  'updateRepoNotes',
  'updateRepoStatus',
  'refreshRepo',
  'reSuggestTags',
  'batchAutoTag',
  'addTag',
  'deleteTag',
  'moveTag',
  'updateTagNote',
];

type SearchParams = Promise<{ action?: string; slug?: string; page?: string; size?: string }>;

function isAuditAction(v: string | undefined): v is AuditAction {
  return v != null && (ACTIONS as string[]).includes(v);
}

const PAGE_SIZE = 50;

export default async function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const action = isAuditAction(sp.action) ? sp.action : undefined;
  const slug = sp.slug?.trim() || undefined;
  const requestedPage = Number.parseInt(sp.page ?? '1', 10);
  const size = Number.parseInt(sp.size ?? String(PAGE_SIZE), 10) || PAGE_SIZE;
  const { records, total, page, pages } = await readAuditPage({
    action,
    slug,
    page: Number.isNaN(requestedPage) ? 1 : requestedPage,
    size,
  });

  const buildHref = (next: { action?: string; slug?: string; page?: number }) => {
    const params = new URLSearchParams();
    const a = next.action ?? action;
    const s = next.slug ?? slug;
    if (a) params.set('action', a);
    if (s) params.set('slug', s);
    // A changed filter resets to page 1; an explicit page overrides.
    const p = next.page ?? (next.action !== undefined || next.slug !== undefined ? 1 : page);
    if (p > 1) params.set('page', String(p));
    if (size !== PAGE_SIZE) params.set('size', String(size));
    const qs = params.toString();
    return qs ? `/admin/audit?${qs}` : '/admin/audit';
  };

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
        <Shield className="h-5 w-5 text-muted-foreground" />
        <h1 className="text-2xl font-bold">审计日志</h1>
      </header>

      {/* Filters */}
      <form method="GET" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          动作
          <select
            name="action"
            defaultValue={action ?? ''}
            className="rounded-md border border-input bg-background px-2 py-1 text-sm focus:outline-none"
          >
            <option value="">全部</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          slug（精确匹配）
          <input
            type="text"
            name="slug"
            defaultValue={slug ?? ''}
            placeholder="owner/name 或 dim:slug"
            className="rounded-md border border-input bg-background px-2 py-1 text-sm focus:outline-none"
          />
        </label>
        <button
          type="submit"
          className="rounded-md bg-muted-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none"
        >
          筛选
        </button>
        {(action || slug) && (
          <Link href="/admin/audit" className="text-xs text-muted-foreground underline">
            清除筛选
          </Link>
        )}
      </form>

      <p className="mb-3 text-xs text-muted-foreground">
        共 {total} 条,第 {page} / {pages} 页,倒序（最新在上）。
      </p>

      {records.length === 0 ? (
        <div className="rounded-xl border bg-card p-12 text-center text-sm text-muted-foreground">
          没有匹配的审计记录。
        </div>
      ) : (
        <ol className="space-y-1">
          {records.map((r, i) => (
            <AuditRow key={`${r.ts}-${i}`} record={r} filterHref={buildHref} />
          ))}
        </ol>
      )}

      {pages > 1 && (
        <nav className="mt-4 flex flex-wrap items-center gap-2 text-sm" aria-label="分页">
          <PageLink href={buildHref({ page: 1 })} disabled={page <= 1} label="首页" />
          <PageLink href={buildHref({ page: page - 1 })} disabled={page <= 1} label="上一页" />
          <span className="text-xs text-muted-foreground">
            第 {page} / {pages} 页
          </span>
          <PageLink href={buildHref({ page: page + 1 })} disabled={page >= pages} label="下一页" />
          <PageLink href={buildHref({ page: pages })} disabled={page >= pages} label="末页" />
          {/* Direct page jump — preserves the active filters via hidden fields. */}
          <form method="GET" action="/admin/audit" className="ml-auto flex items-center gap-1.5">
            {action && <input type="hidden" name="action" value={action} />}
            {slug && <input type="hidden" name="slug" value={slug} />}
            <label className="text-xs text-muted-foreground" htmlFor="page-jump">
              跳至
            </label>
            <input
              id="page-jump"
              type="number"
              name="page"
              min={1}
              max={pages}
              defaultValue={page}
              className="w-16 rounded-md border border-input bg-background px-2 py-1 text-sm focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md border px-2 py-1 text-xs hover:bg-accent focus:outline-none"
            >
              跳转
            </button>
          </form>
        </nav>
      )}
    </div>
  );
}

/**
 * Pagination link that renders as a disabled span at the range boundary so
 * the whole control stays a plain server component (no client JS).
 */
function PageLink({ href, disabled, label }: { href: string; disabled: boolean; label: string }) {
  if (disabled) {
    return (
      <span className="rounded-md border px-2 py-1 text-xs text-muted-foreground opacity-50" aria-disabled="true">
        {label}
      </span>
    );
  }
  return (
    <Link href={href} className="rounded-md border px-2 py-1 text-xs hover:bg-accent focus:outline-none">
      {label}
    </Link>
  );
}

function AuditRow({
  record,
  filterHref,
}: {
  record: AuditRecord;
  filterHref: (next: { action?: string; slug?: string }) => string;
}) {
  const ok = record.result === 'ok';
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-card px-3 py-2 text-sm">
      <span className="w-40 shrink-0 font-mono text-xs text-muted-foreground" title={record.ts}>
        {formatLocalTime(record.ts)}
      </span>
      <Link
        href={filterHref({ action: record.action })}
        className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs hover:bg-accent"
      >
        {record.action}
      </Link>
      {record.slug && (
        <Link
          href={filterHref({ slug: record.slug })}
          className="font-mono text-xs hover:underline"
        >
          {record.slug}
        </Link>
      )}
      {record.fields && record.fields.length > 0 && (
        <span className="text-xs text-muted-foreground">[{record.fields.join(', ')}]</span>
      )}
      <span
        className={
          ok
            ? 'ml-auto text-xs text-emerald-600 dark:text-emerald-400'
            : 'ml-auto text-xs text-rose-600 dark:text-rose-400'
        }
      >
        {ok ? 'ok' : `error${record.error ? `: ${record.error}` : ''}`}
      </span>
    </li>
  );
}
