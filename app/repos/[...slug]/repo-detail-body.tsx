import {
  ArrowLeft,
  Calendar,
  ExternalLink,
  GitFork,
  Github,
  HardDrive,
  Scale,
  Star,
  Users,
  AlertCircle,
} from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getRepoAction, updateRepoNotesAction } from '@/server/actions/repos';
import { TagChip } from '@/components/tag-chip';
import { RefreshButton } from '@/components/refresh-button';
import { ReSuggestButton } from '@/components/re-suggest-button';
import { DeleteRepoButton } from '@/components/delete-repo-button';
import { NoteEditor } from '@/components/note-editor';
import { TagEditor } from '@/components/tag-editor';
import type { Dimension } from '@/lib/path';
import { listTags, type Tag } from '@/lib/taxonomy';
import { getUiVisibility } from '@/lib/ui-visibility';
import { cn } from '@/lib/utils';
import { formatLocalDate, formatLocalDateTime } from '@/lib/date-format';
import { StatCard, Stat } from '@/components/stat-card';

/**
 * Async server component that fetches the repo + taxonomy and renders the
 * detail body. Sits inside a `<Suspense>` boundary in the page shell so the
 * outer chrome (back link, slug header, layout grid) can render immediately
 * and only the data-dependent sections stream in once they resolve.
 *
 * `notFound()` is intentionally inside this boundary — Next.js still
 * renders the closest `not-found.tsx` (or its default) when a Suspense
 * child throws, so 404 UX is unchanged.
 */
export async function RepoDetailBody({ slug }: { slug: string }) {
  const [doc, tagMeta, ui] = await Promise.all([getRepoAction(slug), listTags(), getUiVisibility()]);
  if (!doc) notFound();

  const metaByKey = new Map<string, Tag>(tagMeta.map((t) => [`${t.dimension}:${t.slug}`, t]));

  const totalLoc = Object.values(doc.languages ?? {}).reduce((s, n) => s + n, 0);
  const primaryLang = doc.language;

  return (
    <>
      {/* Hero */}
      <header className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-bold">{doc.title}</h1>
            {doc.needsReview && (
              <span
                className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                title="Claude 对建议的 tag 信心不足"
              >
                <AlertCircle className="h-3 w-3" />
                需要复核
              </span>
            )}
            {doc.reviewStatus !== 'new' && (
              <span className="rounded-md bg-muted px-2 py-0.5 text-xs capitalize">
                {doc.reviewStatus}
              </span>
            )}
            {doc.priority !== 'P2' && (
              <span
                className={cn(
                  'rounded-md px-2 py-0.5 text-xs font-medium',
                  doc.priority === 'P0' && 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
                  doc.priority === 'P1' && 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
                )}
              >
                {doc.priority}
              </span>
            )}
          </div>
          {doc.description && (
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{doc.description}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <RefreshButton slug={doc.slug} />
          <a
            href={doc.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-sm font-medium hover:bg-accent focus:outline-none"
          >
            <Github className="h-3.5 w-3.5" />
            在 GitHub 打开
            <ExternalLink className="h-3 w-3 opacity-60" />
          </a>
          {/*
            M13-T1: gate the per-repo Delete button on
            `config.uiVisibility.canDeleteRepo`. The button hides entirely
            when false; the server action ALSO rejects the call so a
            client that POSTs directly still gets `PERMISSION_DENIED`.
          */}
          {ui.canDeleteRepo && <DeleteRepoButton slug={doc.slug} title={doc.title} />}
        </div>
      </header>

      {/* Two-column: main + stats sidebar */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_280px]">
        <main className="space-y-6">
          {/* Tags by dimension */}
          {/*
            M13-T1: pass `readOnly` to TagEditor based on
            `config.uiVisibility.canEditRepoTags`. The server action
            re-checks the same flag, so the read-only UI is a UX nicety
            backed by a server-side guard.
          */}
          <TagEditor
            slug={doc.slug}
            initialTags={doc.tags}
            taxonomy={tagMeta}
            readOnly={!ui.canEditRepoTags}
          />

          {/* LLM suggestions */}
          {doc.llmSuggestedTags && doc.llmSuggestedTags.length > 0 && (
            <section className="rounded-xl border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Claude 建议的 tag</h2>
                <ReSuggestButton slug={doc.slug} />
              </div>
              <ul className="mt-3 space-y-2 text-sm">
                {doc.llmSuggestedTags.map((t) => {
                  const meta = metaByKey.get(`${t.dimension}:${t.slug}`);
                  return (
                    <li
                      key={`${t.dimension}:${t.slug}`}
                      className="flex flex-wrap items-baseline gap-2"
                    >
                      <TagChip
                        dimension={t.dimension as Dimension}
                        slug={t.slug}
                        href={`/tags/${t.dimension}/${t.slug}`}
                      />
                      {meta && (
                        <span className="font-medium">
                          {meta.name}
                          {meta.description ? (
                            <span className="ml-1 text-xs font-normal text-muted-foreground">
                              ({meta.description})
                            </span>
                          ) : null}
                        </span>
                      )}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {(t.confidence * 100).toFixed(0)}%
                      </span>
                      {t.rationale && (
                        <span className="basis-full text-xs text-muted-foreground">
                          — {t.rationale}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Show the re-suggest button even when there are no current suggestions
              (e.g. the LLM was disabled at import time, or the cache is stale). */}
          {(!doc.llmSuggestedTags || doc.llmSuggestedTags.length === 0) && (
            <section className="rounded-xl border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Claude 建议的 tag</h2>
                <ReSuggestButton slug={doc.slug} />
              </div>
              <p className="mt-3 text-sm text-muted-foreground">
                暂无建议。点击 <span className="rounded bg-muted px-1 text-xs">重新建议</span> 即可让 Claude 基于 MD 文件中已有的元数据再算一遍。
              </p>
            </section>
          )}

          {/* Notes */}
          {/*
            M13-T1: same pattern for the note editor — `readOnly` is
            driven by `canEditRepoNotes`. The server action check below
            is the actual security boundary; the readOnly prop just
            shapes the UI to match.
          */}
          <NoteEditor
            initialValue={doc.body}
            heading="Notes"
            readOnly={!ui.canEditRepoNotes}
            save={async (body) => {
              'use server';
              await updateRepoNotesAction({ slug: doc.slug, body });
            }}
          />
        </main>

        {/* Sidebar stats */}
        <aside className="space-y-3">
          <StatCard title="GitHub 数据">
            <Stat
              icon={<Star className="h-3.5 w-3.5" />}
              label="Stars"
              value={doc.stars.toLocaleString()}
            />
            <Stat
              icon={<GitFork className="h-3.5 w-3.5" />}
              label="Forks"
              value={doc.forks.toLocaleString()}
            />
            <Stat
              icon={<Users className="h-3.5 w-3.5" />}
              label="Watchers"
              value={doc.watchers.toLocaleString()}
            />
            <Stat
              icon={<AlertCircle className="h-3.5 w-3.5" />}
              label="Open issues"
              value={doc.openIssues.toLocaleString()}
            />
          </StatCard>

          <StatCard title="仓库">
            {doc.sizeKB != null && doc.sizeKB > 0 && (
              <Stat
                icon={<HardDrive className="h-3.5 w-3.5" />}
                label="大小"
                value={`${(doc.sizeKB / 1024).toFixed(1)} MB`}
              />
            )}
            <Stat
              icon={<Scale className="h-3.5 w-3.5" />}
              label="License"
              value={doc.license ? doc.license.toUpperCase() : '—'}
            />
            <Stat
              icon={<Github className="h-3.5 w-3.5" />}
              label="默认分支"
              value={<code className="rounded bg-muted px-1 text-xs">{doc.defaultBranch}</code>}
            />
            {primaryLang && (
              <Stat
                icon={<span className="text-xs">●</span>}
                label="主语言"
                value={primaryLang}
              />
            )}
          </StatCard>

          {Object.keys(doc.languages ?? {}).length > 0 && (
            <StatCard title="语言分布">
              <div className="space-y-1.5">
                {Object.entries(doc.languages)
                  .sort(([, a], [, b]) => b - a)
                  .slice(0, 6)
                  .map(([lang, bytes]) => {
                    const pct = totalLoc > 0 ? (bytes / totalLoc) * 100 : 0;
                    return (
                      <div key={lang}>
                        <div className="flex items-center justify-between text-xs">
                          <span>{lang}</span>
                          <span className="text-muted-foreground">{pct.toFixed(1)}%</span>
                        </div>
                        <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-foreground/60"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </StatCard>
          )}

          <StatCard title="活跃度">
            <Stat
              icon={<Calendar className="h-3.5 w-3.5" />}
              label="创建时间"
              value={formatLocalDate(doc.createdAt) || '—'}
            />
            <Stat
              icon={<Calendar className="h-3.5 w-3.5" />}
              label="最近推送"
              value={formatLocalDate(doc.pushedAt) || '—'}
            />
            <Stat
              icon={<Calendar className="h-3.5 w-3.5" />}
              label="抓取时间"
              value={formatLocalDateTime(doc.fetchedAt) || '—'}
            />
          </StatCard>

          {doc.personalRating != null && (
            <StatCard title="我的评分">
              <div className="text-2xl font-bold text-amber-500">
                {'★'.repeat(doc.personalRating)}
                <span className="text-muted-foreground/30">{'★'.repeat(5 - doc.personalRating)}</span>
              </div>
            </StatCard>
          )}
        </aside>
      </div>
    </>
  );
}
