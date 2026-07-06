import { Suspense } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { TagDetailBody } from './tag-detail-body';
import { TagDetailSkeleton } from './loading';
import { isDimension } from '@/lib/tag-types';
import { notFound } from 'next/navigation';

type Params = { dim: string; slug: string };

/**
 * Detail page shell. Resolves URL params synchronously, validates the
 * dimension, renders the static chrome (back link, dim + slug placeholder)
 * immediately, and defers the data-dependent content to `<TagDetailBody>`
 * inside a `<Suspense>` boundary.
 *
 * Note: a `notFound()` is needed when the dimension itself is unknown,
 * because that error is purely URL-shape driven (no I/O) and we want to
 * short-circuit before falling into the body. The "tag not found" case
 * stays inside the body so 404s triggered by missing-on-disk tags
 * stream correctly.
 */
export default async function TagDetailPage({
  params,
}: {
  params: Promise<Params>;
}) {
  const { dim, slug } = await params;
  if (!isDimension(dim)) notFound();

  return (
    <div className="mx-auto max-w-screen-xl px-6 py-8">
      <Link
        href="/tags"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        All tags
      </Link>

      {/* Dim + slug placeholder — visible from first paint; replaced by the
          real hero (name, description, repo count, delete button) once the
          body resolves. The dim pill still uses its taxonomy color so the
          page looks correct even before data loads. */}
      <header className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-md px-2 py-0.5 text-xs font-medium"
              style={{
                background: `hsl(var(--tag-${dim}) / 0.15)`,
                color: `hsl(var(--tag-${dim}-fg))`,
              }}
            >
              {dim}
            </span>
            <code className="font-mono text-2xl font-bold text-muted-foreground">{slug}</code>
          </div>
        </div>
      </header>

      <Suspense fallback={<TagDetailSkeleton />}>
        <TagDetailBody dim={dim} slug={slug} />
      </Suspense>
    </div>
  );
}
