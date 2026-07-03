import Link from 'next/link';
import { notFound } from 'next/navigation';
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
import { getRepoAction } from '@/server/actions/repos';
import { TagChip } from '@/components/tag-chip';
import { RefreshButton } from '@/components/refresh-button';
import { ReSuggestButton } from '@/components/re-suggest-button';
import { NoteEditor } from '@/components/note-editor';
import { TagEditor } from '@/components/tag-editor';
import { ALL_DIMS, type Dimension } from '@/lib/path';
import { listTags, type Tag } from '@/lib/taxonomy';
import { cn } from '@/lib/utils';
import { StatCard, Stat } from '@/components/stat-card';
import { updateRepoNotesAction } from '@/server/actions/repos';

type Params = { slug: string[] };

export default async function RepoDetailPage({ params }: { params: Promise<Params> }) {
  const { slug: segments } = await params;
  // Catch-all `[...slug]` matches `owner/name` (and any deeper nesting, which
  // we treat as part of the name — unusual but keeps the URL human-readable).
  const slug = segments.join('/');
  const doc = await getRepoAction(slug);
  if (!doc) notFound();

  const totalLoc = Object.values(doc.languages ?? {}).reduce((s, n) => s + n, 0);
  const primaryLang = doc.language;

  // Look up tag name + description for the suggested tags so the UI can
  // show meaningful labels instead of bare slugs.
  const tagMeta = await listTags();
  const metaByKey = new Map<string, Tag>(tagMeta.map((t) => [`${t.dimension}:${t.slug}`, t]));

  return (
    <div className="mx-auto max-w-screen-xl px-6 py-8">
      <Link
        href="/"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        All repos
      </Link>

      {/* Hero */}
      <header className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-bold">{doc.title}</h1>
            {doc.needsReview && (
              <span
                className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                title="Claude was not confident about the suggested tags"
              >
                <AlertCircle className="h-3 w-3" />
                Needs review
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
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-sm font-medium hover:bg-accent"
          >
            <Github className="h-3.5 w-3.5" />
            Open on GitHub
            <ExternalLink className="h-3 w-3 opacity-60" />
          </a>
        </div>
      </header>

      {/* Two-column: main + stats sidebar */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_280px]">
        <main className="space-y-6">
          {/* Tags by dimension */}
          <TagEditor slug={doc.slug} initialTags={doc.tags} taxonomy={tagMeta} />

          {/* LLM suggestions */}
          {doc.llmSuggestedTags && doc.llmSuggestedTags.length > 0 && (
            <section className="rounded-xl border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Claude suggested</h2>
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
                <h2 className="text-sm font-semibold">Claude suggested</h2>
                <ReSuggestButton slug={doc.slug} />
              </div>
              <p className="mt-3 text-sm text-muted-foreground">
                No suggestions yet. Click <span className="rounded bg-muted px-1 text-xs">Re-suggest</span> to ask Claude based on the metadata already in the MD file.
              </p>
            </section>
          )}

          {/* Notes */}
          <NoteEditor
            initialValue={doc.body}
            heading="Notes"
            save={async (body) => {
              'use server';
              await updateRepoNotesAction({ slug: doc.slug, body });
            }}
          />
        </main>

        {/* Sidebar stats */}
        <aside className="space-y-3">
          <StatCard title="GitHub metrics">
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

          <StatCard title="Repository">
            {doc.sizeKB != null && doc.sizeKB > 0 && (
              <Stat
                icon={<HardDrive className="h-3.5 w-3.5" />}
                label="Size"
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
              label="Default branch"
              value={<code className="rounded bg-muted px-1 text-xs">{doc.defaultBranch}</code>}
            />
            {primaryLang && (
              <Stat
                icon={<span className="text-xs">●</span>}
                label="Primary language"
                value={primaryLang}
              />
            )}
          </StatCard>

          {Object.keys(doc.languages ?? {}).length > 0 && (
            <StatCard title="Languages">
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

          <StatCard title="Activity">
            <Stat
              icon={<Calendar className="h-3.5 w-3.5" />}
              label="Created"
              value={doc.createdAt ? new Date(doc.createdAt).toLocaleDateString() : '—'}
            />
            <Stat
              icon={<Calendar className="h-3.5 w-3.5" />}
              label="Last push"
              value={doc.pushedAt ? new Date(doc.pushedAt).toLocaleDateString() : '—'}
            />
            <Stat
              icon={<Calendar className="h-3.5 w-3.5" />}
              label="Fetched"
              value={doc.fetchedAt ? new Date(doc.fetchedAt).toLocaleString() : '—'}
            />
          </StatCard>

          {doc.personalRating != null && (
            <StatCard title="My rating">
              <div className="text-2xl font-bold text-amber-500">
                {'★'.repeat(doc.personalRating)}
                <span className="text-muted-foreground/30">{'★'.repeat(5 - doc.personalRating)}</span>
              </div>
            </StatCard>
          )}
        </aside>
      </div>
    </div>
  );
}
