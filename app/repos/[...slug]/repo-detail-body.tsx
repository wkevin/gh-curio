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
import { DeleteRepoButton } from '@/components/delete-repo-button';
import { NoteEditor } from '@/components/note-editor';
import { NoteEditorRich } from '@/components/note-editor-rich';
import { NoteEditorSwitch } from '@/components/note-editor-switch';
import { TagEditor } from '@/components/tag-editor';
import type { Dimension } from '@/lib/path';
import { listTags, type Tag } from '@/lib/taxonomy';
import { loadDependencies } from '@/lib/tag-dependencies';
import { getUiVisibility } from '@/lib/ui-visibility';
import { cn } from '@/lib/utils';
import {
  formatLocalDate,
  formatLocalDateTime,
  formatRelativeTime,
} from '@/lib/date-format';
import {
  shouldRefresh,
  readmeMetaFromContent,
  readThresholdDays,
} from '@/lib/refresh-scheduler';
import { readRepoReadme } from '@/lib/repo-store';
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
export async function RepoDetailBody({
  slug,
  editorMode = 'plain',
}: {
  slug: string;
  /** IF-10-04 — 'plain' (default, textarea) or 'rich' (Tiptap). */
  editorMode?: 'plain' | 'rich';
}) {
  const [doc, tagMeta, ui, dependencies, readmeContent] = await Promise.all([
    getRepoAction(slug),
    listTags(),
    getUiVisibility(),
    loadDependencies(),
    readRepoReadme(slug),
  ]);
  if (!doc) notFound();

  // IF-25-01 (UC-01-04 升级, 2026-08-05 flesh): surface a refresh-needed
  // banner whenever `shouldRefresh` returns a reason (rule-1 stale
  // `fetchedAt` OR rule-2 readme truncated/missing/<5KB). The in-process
  // daemon runs the same predicate on its own tick; we show the banner
  // synchronously here so the user sees the problem before the next run.
  const readmeMeta = readmeMetaFromContent(readmeContent);
  const refreshReason = shouldRefresh(
    { slug: doc.slug, fetchedAt: doc.fetchedAt },
    readmeMeta,
    readThresholdDays(),
  );
  const showRefreshBanner = refreshReason !== null;
  const relativeFetchedAt = formatRelativeTime(doc.fetchedAt);

  const metaByKey = new Map<string, Tag>(tagMeta.map((t) => [`${t.dimension}:${t.slug}`, t]));
  // UC-13-01 (upgrade 2026-07-16) — flat `(dim,slug) → { slug, name_i18n,
  // parent }` map threaded into the TagEditor's TagChip so each chip can
  // render its displayName path (`OCR/场景文字识别`). Built once here
  // because the detail page is a Server Component and the TagEditor runs
  // client-side.
  const tagMap: Record<
    string,
    { slug: string; name_i18n: { zh?: string; en?: string } & Record<string, string> }
  > = {};
  for (const t of tagMeta) {
    tagMap[`${t.dimension}:${t.slug}`] = {
      slug: t.slug,
      name_i18n: t.name_i18n,
    };
  }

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
          {/* IF-16-01: low-key "上次刷新: 2 天前" hint under the description */}
          {relativeFetchedAt && (
            <p className="mt-1 text-xs text-muted-foreground/80">
              上次刷新：{relativeFetchedAt}
            </p>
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

      {/* IF-25-01: readme-quality banner whenever shouldRefresh returns a
          reason (rule 1 stale fetchedAt OR rule 2 truncated/missing/<5KB).
          The in-process daemon runs the same predicate on tick; this banner
          surfaces the problem immediately on the detail page. */}
      {showRefreshBanner && (
        <div
          role="status"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            <span>
              {refreshReason === 'readme-truncated'
                ? 'readme 不完整或内容偏少,点击右侧刷新按钮重新抓取。'
                : '数据已超过刷新阈值(默认 7d),点击右侧刷新按钮重新抓取。'}
            </span>
          </div>
          <RefreshButton slug={doc.slug} />
        </div>
      )}

      {/* Two-column: main + stats sidebar */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_280px]">
        <main className="space-y-6">
          {/* Tags by dimension */}
          {/*
            M13-T1: pass `readOnly` to TagEditor based on
            `config.uiVisibility.canEditRepoTags`. The server action
            re-checks the same flag, so the read-only UI is a UX nicety
            backed by a server-side guard.

            M14-T1: AI-suggested tags + re-suggest button are now embedded
            inside `TagEditor` itself (collapsible "AI 建议" bar at the top).
            The standalone section that used to live below the editor is
            gone — see `components/tag-editor.tsx` for the new behaviour.
          */}
          <TagEditor
            slug={doc.slug}
            initialTags={doc.tags}
            taxonomy={tagMeta}
            readOnly={!ui.canEditRepoTags}
            initialLlmSuggestedTags={doc.llmSuggestedTags ?? []}
            dependencies={dependencies}
          />

          {/* Notes */}
          {/*
            M13-T1: same pattern for the note editor — `readOnly` is
            driven by `canEditRepoNotes`. The server action check below
            is the actual security boundary; the readOnly prop just
            shapes the UI to match.

            IF-10-04 — switch between the existing textarea-based
            (NoteEditor) and the new Tiptap-based (NoteEditorRich) editor.
            The choice is server-resolved from `?editor=plain|rich` so
            only one editor bundle ships to the client. Both editors
            read + write the same `body` field on disk via the same
            `updateRepoNotesAction` — Markdown is the source of truth.
          */}
          <div className="flex justify-end">
            <NoteEditorSwitch />
          </div>
          {editorMode === 'rich' ? (
            <NoteEditorRich
              initialValue={doc.body}
              heading="Notes"
              readOnly={!ui.canEditRepoNotes}
              save={async (body) => {
                'use server';
                await updateRepoNotesAction({ slug: doc.slug, body });
              }}
            />
          ) : (
            <NoteEditor
              initialValue={doc.body}
              heading="Notes"
              readOnly={!ui.canEditRepoNotes}
              save={async (body) => {
                'use server';
                await updateRepoNotesAction({ slug: doc.slug, body });
              }}
            />
          )}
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
