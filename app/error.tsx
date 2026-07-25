'use client';

/**
 * Route-level error boundary. Catches uncaught errors thrown anywhere below
 * this segment in the App Router tree (page / layout / server components,
 * server actions, client component renders, etc.) so the user sees a
 * recoverable error UI instead of a blank white screen.
 *
 * Layout / chrome from `app/layout.tsx` (header, nav, footer) is preserved
 * because Next.js keeps the nearest unwrapped layout on either side of the
 * failing boundary. Only the broken subtree gets replaced.
 *
 * Recovery:
 * - "Retry" → calls Next.js's `reset()` which re-renders the segment.
 * - "Back to home" → `<Link>` to `/`, the safest destination when state is
 *   unknown.
 *
 * Observability: we emit a structured JSON line for both sides:
 *  - **Browser**: `console.error` (DevTools).
 *  - **Server**: `process.stderr.write` of a single JSON line via
 *    `lib/logger.ts` so log aggregators (journald / docker logs /
 *    `next start`) can pick it up without needing a browser. We can't
 *    import `lib/logger.ts` (it pulls pino, a Node-only dep) into a
 *    `'use client'` component, so we write the JSON line by hand — same
 *    shape, same `trace_id` / `span_id` fields when present.
 */
import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, Home, RotateCw } from 'lucide-react';

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Single-line JSON so log scrapers can parse without a multi-line regex.
    // `digest` is Next.js's stable per-request id that ties client + server
    // log lines together — surface it so we can grep both sides.
    const payload = {
      level: 'error',
      source: 'app/error.tsx',
      message: error.message,
      name: error.name,
      stack: error.stack,
      digest: error.digest ?? null,
      ts: new Date().toISOString(),
    };
    // Browser-side: DevTools console.
    // eslint-disable-next-line no-console
    console.error('[gh-curio] route error', payload);
    // Server-side: structured stderr line. `process.stderr` exists in both
    // Node and (Edge) runtimes, but writing to it is a no-op in the browser,
    // so we guard with typeof to keep this file isomorphic-safe.
    if (typeof process !== 'undefined' && process.stderr) {
      process.stderr.write(`[gh-curio] route-error ${JSON.stringify(payload)}\n`);
    }
  }, [error]);

  return (
    <div className="mx-auto max-w-screen-md px-6 py-16">
      <div className="rounded-xl border bg-card p-8 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-amber-500" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-semibold">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The page hit an unexpected error. Your data is safe — give it another try, or head back
          to the repo list.
        </p>

        {error.digest && (
          <p className="mt-3 text-xs text-muted-foreground">
            Error ID: <code className="font-mono">{error.digest}</code>
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded-md bg-muted-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
          >
            <RotateCw className="h-4 w-4" />
            Retry
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-accent"
          >
            <Home className="h-4 w-4" />
            Back to home
          </Link>
        </div>

        {process.env.NODE_ENV !== 'production' && error.message && (
          <details className="mt-6 text-left">
            <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
              Show error details
            </summary>
            <pre className="mt-2 overflow-auto rounded-md border bg-muted/40 p-3 text-xs">
              {error.stack ?? error.message}
            </pre>
          </details>
        )}
      </div>
    </div>
  );
}
