import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { NoteEditor } from '@/components/note-editor';
import { RepoCard } from '@/components/repo-card';
import { DeleteTagButton } from './delete-tag-button';
import { getTag } from '@/lib/taxonomy';
import { isDimension } from '@/lib/tag-types';
import { getTagNoteAction, updateTagNoteAction } from '@/server/actions/tags';
import { listReposAction } from '@/server/actions/repos';
import { StatCard, Stat } from '@/components/stat-card';
import type { Dimension } from '@/lib/tag-types';

/**
 * Async server component that fetches tag metadata, the tag's note, and
 * the full repo list, then renders the detail body. Lives inside a
 * `<Suspense>` boundary in the page shell so the outer chrome (back link,
 * dimension pill, slug, page chrome) renders immediately and only the
 * data-dependent content streams in.
 *
 * `notFound()` is intentionally inside this boundary — Next.js still
 * renders the closest `not-found.tsx` (or its default) when a Suspense
 * child throws, so 404 UX is unchanged.
 */
export async function TagDetailBody({ dim, slug }: { dim: string; slug: string }) {
  if (!isDimension(dim)) notFound();

  const dimension = dim as Dimension;
  const tag = await getTag(dimension, slug);
  if (!tag) notFound();

  const [note, allRepos] = await Promise.all([
    getTagNoteAction(dimension, slug),
    listReposAction(),
  ]);

  const repos = allRepos.filter((r) => (r.tags[dimension] ?? []).includes(slug));

  return (
    <>
      {/* Hero */}
      <header className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-md px-2 py-0.5 text-xs font-medium"
              style={{
                background: `hsl(var(--tag-${dimension}) / 0.15)`,
                color: `hsl(var(--tag-${dimension}))`,
              }}
            >
              {dimension}
            </span>
            <h1 className="text-2xl font-bold">{tag.name}</h1>
            <code className="font-mono text-sm text-muted-foreground">{tag.slug}</code>
          </div>
          {tag.description && (
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{tag.description}</p>
          )}
          <p className="mt-2 text-sm text-muted-foreground">
            {repos.length} {repos.length === 1 ? 'repo' : 'repos'} use this tag
          </p>
        </div>

        <DeleteTagButton dimension={dimension} slug={slug} name={tag.name} />
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_280px]">
        <main className="space-y-6">
          <NoteEditor
            initialValue={note?.body ?? ''}
            heading="Tag note"
            placeholder="Write your study notes for this tag in Markdown…"
            save={async (body) => {
              'use server';
              await updateTagNoteAction({ dimension, slug, body });
            }}
          />

          <section className="rounded-xl border bg-card p-5">
            <h2 className="text-sm font-semibold">Repos using this tag</h2>
            {repos.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                No repos are tagged with this yet.
              </p>
            ) : (
              <ul className="mt-3 divide-y rounded-md border bg-background">
                {repos.map((r) => (
                  <li key={r.slug}>
                    <RepoCard repo={r} variant="list" className="px-3" />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </main>

        <aside className="space-y-3">
          <StatCard title="Tag metadata">
            <Stat label="Slug" value={<code className="rounded bg-muted px-1 text-xs">{tag.slug}</code>} />
            <Stat label="Dimension" value={<span className="capitalize">{tag.dimension}</span>} />
            {tag.parent ? (
              <Stat
                label="Parent"
                value={
                  <Link
                    href={`/tags/${dimension}/${tag.parent}`}
                    className="rounded-sm font-mono text-xs text-foreground hover:underline focus:outline-none"
                  >
                    {tag.parent}
                  </Link>
                }
              />
            ) : (
              <Stat label="Parent" value={<span className="text-muted-foreground">—</span>} />
            )}
            <Stat
              label="Color"
              value={
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-3 w-3 rounded-sm border"
                    style={{ background: `hsl(var(--tag-${dimension}))` }}
                    aria-hidden
                  />
                  <span className="font-mono text-xs">--tag-{dimension}</span>
                </span>
              }
            />
          </StatCard>

          <StatCard title="Links">
            <Link
              href="/tags"
              className="inline-flex items-center gap-1 rounded-sm text-sm hover:underline focus:outline-none"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All tags
            </Link>
            <a
              href={`https://github.com/search?q=${encodeURIComponent(slug)}&type=repositories`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-sm text-sm hover:underline focus:outline-none"
            >
              Search on GitHub
              <ExternalLink className="h-3 w-3 opacity-60" />
            </a>
          </StatCard>
        </aside>
      </div>
    </>
  );
}
