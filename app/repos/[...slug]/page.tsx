import { Suspense } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { RepoDetailBody } from './repo-detail-body';
import { RepoDetailSkeleton } from './loading';

type Params = { slug: string[] };

/**
 * Detail page shell. Resolves the URL params synchronously, renders the
 * static chrome (back link, slug header, layout grid) immediately, and
 * defers the data-dependent content to `<RepoDetailBody>` inside a
 * `<Suspense>` boundary. That boundary streams in once `getRepoAction`
 * and `listTags` resolve, so the user sees the page structure without
 * waiting for disk I/O.
 */
export default async function RepoDetailPage({ params }: { params: Promise<Params> }) {
  const { slug: segments } = await params;
  // Catch-all `[...slug]` matches `owner/name` (and any deeper nesting, which
  // we treat as part of the name — unusual but keeps the URL human-readable).
  const slug = segments.join('/');

  return (
    <div className="mx-auto max-w-screen-xl px-6 py-8">
      <Link
        href="/"
        className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground focus:outline-none"
      >
        <ArrowLeft className="h-4 w-4" />
        All repos
      </Link>

      {/* Slug placeholder — visible from first paint; gets replaced by the
          full hero (`title`, badges, description, action buttons) when the
          body resolves. Keeping the slug here means the URL is always
          visible, which doubles as a layout-stability anchor. */}
      <header className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="font-mono text-2xl font-bold text-muted-foreground">{slug}</h1>
        </div>
      </header>

      <Suspense fallback={<RepoDetailSkeleton />}>
        <RepoDetailBody slug={slug} />
      </Suspense>
    </div>
  );
}
