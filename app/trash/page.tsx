import Link from 'next/link';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { listTrashedReposAction } from '@/server/actions/repos';
import { formatLocalDateTime } from '@/lib/date-format';
import { getUiVisibility } from '@/lib/ui-visibility';
import { TrashRowActions } from './trash-row-actions';

/**
 * Trash page — lists soft-deleted repos in `$USER_ROOT/.trash/`, sorted
 * newest-deleted-first. Each row exposes Restore and Permanently-delete
 * actions (the latter is irreversible). Empty state nudges the user back
 * to the live list.
 *
 * Renders as a server component so the first paint already shows the
 * current contents; the action buttons live in the client component
 * `TrashRowActions` for the transition + confirm + router.refresh() flow.
 */
export default async function TrashPage() {
  const [trashed, ui] = await Promise.all([
    listTrashedReposAction(),
    getUiVisibility(),
  ]);

  return (
    <div className="mx-auto max-w-screen-2xl px-6 py-8">
      <Link
        href="/"
        className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground focus:outline-none"
      >
        <ArrowLeft className="h-4 w-4" />
        返回仓库列表
      </Link>

      <header className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Trash2 className="h-5 w-5 text-muted-foreground" />
            回收站
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {trashed.length === 0
              ? '回收站是空的。从 /repos 软删除的文件会落在这里，便于撤销误操作。'
              : `共 ${trashed.length} 个软删除的仓库。恢复会把文件放回仓库列表；永久删除不可撤销。`}
          </p>
        </div>
      </header>

      {trashed.length === 0 ? (
        <div className="mt-10 rounded-xl border bg-card p-12 text-center">
          <Trash2 className="mx-auto h-10 w-10 text-muted-foreground" />
          <h2 className="mt-4 text-lg font-semibold">回收站为空</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            从仓库详情页删除后，文件会移动到这里。点击{' '}
            <span className="rounded bg-muted px-1 text-xs">恢复</span> 可放回列表，点击{' '}
            <span className="rounded bg-muted px-1 text-xs">永久删除</span> 则彻底移除。
          </p>
        </div>
      ) : (
        <ul className="mt-6 space-y-2" role="list">
          {trashed.map((t) => (
            <TrashRow
              key={`${t.slug}:${t.trashedAt}`}
              trashed={t}
              canEmptyTrash={ui.canEmptyTrash}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function TrashRow({
  trashed,
  canEmptyTrash,
}: {
  trashed: Awaited<ReturnType<typeof listTrashedReposAction>>[number];
  canEmptyTrash: boolean;
}) {
  const { slug, trashedAt, doc } = trashed;
  const title = doc?.title ?? slug;
  const deletedAt = formatLocalDateTime(trashedAt);
  const isCorrupt = doc == null;

  return (
    <li
      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card px-4 py-3"
      role="listitem"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="truncate font-semibold" title={title}>
            {title}
          </span>
          <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
            {slug}
          </code>
          {isCorrupt && (
            <span
              className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200"
              title="MD 文件的 frontmatter 无法解析，但仍可永久删除。"
            >
              文件已损坏
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>删除于 {deletedAt}</span>
        </div>
      </div>
      <TrashRowActions slug={slug} title={title} canEmptyTrash={canEmptyTrash} />
    </li>
  );
}
