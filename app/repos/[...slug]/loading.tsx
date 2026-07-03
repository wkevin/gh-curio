/**
 * Skeleton for the repo detail route. Shown by Next.js automatically while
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
export function RepoDetailSkeleton() {
  return (
    <div className="mt-4 space-y-6" aria-hidden>
      {/* Hero placeholder — title, badges, description, action buttons */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="h-7 w-1/2 animate-pulse rounded bg-muted" />
          <div className="flex gap-2">
            <div className="h-5 w-16 animate-pulse rounded bg-muted" />
            <div className="h-5 w-12 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
        </div>
        <div className="flex gap-2">
          <div className="h-8 w-20 animate-pulse rounded-md bg-muted" />
          <div className="h-8 w-32 animate-pulse rounded-md bg-muted" />
        </div>
      </div>

      {/* Two-column grid skeleton */}
      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="space-y-6">
          {/* Tag editor */}
          <div className="rounded-xl border bg-card p-5">
            <div className="h-4 w-24 animate-pulse rounded bg-muted" />
            <div className="mt-4 flex flex-wrap gap-2">
              <div className="h-6 w-20 animate-pulse rounded-full bg-muted" />
              <div className="h-6 w-16 animate-pulse rounded-full bg-muted" />
              <div className="h-6 w-24 animate-pulse rounded-full bg-muted" />
              <div className="h-6 w-20 animate-pulse rounded-full bg-muted" />
            </div>
          </div>
          {/* LLM suggestions */}
          <div className="rounded-xl border bg-card p-5">
            <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            <div className="mt-4 space-y-2">
              <div className="h-4 w-full animate-pulse rounded bg-muted" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
            </div>
          </div>
          {/* Notes */}
          <div className="rounded-xl border bg-card p-5">
            <div className="h-4 w-16 animate-pulse rounded bg-muted" />
            <div className="mt-4 h-32 w-full animate-pulse rounded bg-muted" />
          </div>
        </div>
        <div className="space-y-3">
          <SidebarCard lines={4} />
          <SidebarCard lines={3} />
          <SidebarCard lines={6} bars />
          <SidebarCard lines={3} />
        </div>
      </div>
    </div>
  );
}

export default function Loading() {
  return (
    <div className="mx-auto max-w-screen-xl px-6 py-8">
      {/* Mirror the page shell so layout doesn't shift while the body streams in. */}
      <div className="h-4 w-24 animate-pulse rounded bg-muted" />
      <RepoDetailSkeleton />
    </div>
  );
}

/** Single sidebar stat-card skeleton — N label/value rows. */
function SidebarCard({ lines, bars = false }: { lines: number; bars?: boolean }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="h-3 w-28 animate-pulse rounded bg-muted" />
      <div className={`mt-3 ${bars ? 'space-y-2' : 'space-y-2'}`}>
        {Array.from({ length: lines }).map((_, i) => (
          <div key={i} className="flex items-center justify-between">
            <div className="h-3 w-20 animate-pulse rounded bg-muted" />
            {bars ? (
              <div className="h-1.5 w-32 animate-pulse rounded-full bg-muted" />
            ) : (
              <div className="h-3 w-12 animate-pulse rounded bg-muted" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
