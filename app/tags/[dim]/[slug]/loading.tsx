/**
 * Skeleton for the tag detail route. Shown by Next.js automatically while
 * the route segment is loading (initial navigation / hard refresh), and
 * also re-used as the `<Suspense fallback>` inside `page.tsx` so streaming
 * re-renders show the same shape.
 *
 * Sizes mirror the real page's hero + grid layout so the content doesn't
 * jump when the body streams in. All utility classes are spelled out
 * literally — Tailwind's JIT only generates classes it can see in source
 * at build time, so dynamic `h-${n}` / `w-${n}/${m}` strings would never
 * land in the compiled CSS.
 */
export function TagDetailSkeleton() {
  return (
    <div className="mt-4 space-y-6" aria-hidden>
      {/* Hero placeholder — name, slug, description, delete button */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex items-center gap-2">
            <div className="h-5 w-20 animate-pulse rounded-md bg-muted" />
            <div className="h-7 w-40 animate-pulse rounded bg-muted" />
            <div className="h-4 w-16 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-4 w-24 animate-pulse rounded bg-muted" />
        </div>
        <div className="h-8 w-20 animate-pulse rounded-md bg-muted" />
      </div>

      {/* Two-column grid skeleton */}
      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="space-y-6">
          {/* Tag note editor */}
          <div className="rounded-xl border bg-card p-5">
            <div className="h-4 w-20 animate-pulse rounded bg-muted" />
            <div className="mt-4 h-32 w-full animate-pulse rounded bg-muted" />
          </div>
          {/* Repo list */}
          <div className="rounded-xl border bg-card p-5">
            <div className="h-4 w-44 animate-pulse rounded bg-muted" />
            <div className="mt-4 space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3 rounded-md border bg-background p-3">
                  <div className="h-8 w-8 animate-pulse rounded bg-muted" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
                    <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="space-y-3">
          <div className="rounded-xl border bg-card p-4">
            <div className="h-3 w-24 animate-pulse rounded bg-muted" />
            <div className="mt-3 space-y-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex items-center justify-between">
                  <div className="h-3 w-16 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-20 animate-pulse rounded bg-muted" />
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <div className="h-3 w-12 animate-pulse rounded bg-muted" />
            <div className="mt-3 space-y-2">
              <div className="h-4 w-20 animate-pulse rounded bg-muted" />
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Loading() {
  return (
    <div className="mx-auto max-w-screen-xl px-6 py-8">
      {/* Mirror the page shell so layout doesn't shift while the body streams in. */}
      <div className="h-4 w-20 animate-pulse rounded bg-muted" />
      <TagDetailSkeleton />
    </div>
  );
}
