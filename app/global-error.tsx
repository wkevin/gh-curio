'use client';

/**
 * Root-level error boundary. Only renders when an error escapes ALL other
 * error.tsx files in the tree — e.g. the root layout itself crashes, or an
 * error is thrown during initial HTML generation before the route-level
 * boundary can mount.
 *
 * Because this component replaces the root layout, Next.js REQUIRES it to
 * render its own `<html>` and `<body>` tags. We cannot rely on any layout
 * chrome being present, so the UI is intentionally minimal: a centered
 * card with the same recovery affordances as the route-level boundary
 * ("Retry" + "Back to home").
 *
 * Same observability contract as `app/error.tsx`: a single stderr JSON
 * line via `process.stderr.write`, plus a `console.error` for browser
 * DevTools.
 */
import { useEffect } from 'react';
import Link from 'next/link';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    const payload = {
      level: 'error',
      source: 'app/global-error.tsx',
      message: error.message,
      name: error.name,
      stack: error.stack,
      digest: error.digest ?? null,
      ts: new Date().toISOString(),
    };
    // eslint-disable-next-line no-console
    console.error('[gh-curio] global error', payload);
    if (typeof process !== 'undefined' && process.stderr) {
      process.stderr.write(`[gh-curio] global-error ${JSON.stringify(payload)}\n`);
    }
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          background: '#fff',
          color: '#0a0a0a',
        }}
      >
        <div
          role="alert"
          style={{
            maxWidth: '32rem',
            margin: '2rem',
            padding: '2rem',
            border: '1px solid #e5e5e5',
            borderRadius: '0.75rem',
            textAlign: 'center',
          }}
        >
          <div
            aria-hidden="true"
            style={{
              fontSize: '2rem',
              lineHeight: 1,
              color: '#d97706',
            }}
          >
            !
          </div>
          <h1 style={{ marginTop: '1rem', fontSize: '1.25rem', fontWeight: 600 }}>
            Something went very wrong
          </h1>
          <p style={{ marginTop: '0.5rem', fontSize: '0.875rem', color: '#525252' }}>
            The app hit an error before any page could load. Your files on disk are untouched.
          </p>
          {error.digest && (
            <p style={{ marginTop: '0.75rem', fontSize: '0.75rem', color: '#737373' }}>
              Error ID: <code style={{ fontFamily: 'ui-monospace, monospace' }}>{error.digest}</code>
            </p>
          )}
          <div
            style={{
              marginTop: '1.5rem',
              display: 'flex',
              gap: '0.5rem',
              justifyContent: 'center',
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              onClick={reset}
              style={{
                padding: '0.5rem 1rem',
                fontSize: '0.875rem',
                fontWeight: 500,
                borderRadius: '0.375rem',
                border: 'none',
                background: '#0a0a0a',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              Retry
            </button>
            <Link
              href="/"
              style={{
                padding: '0.5rem 1rem',
                fontSize: '0.875rem',
                fontWeight: 500,
                borderRadius: '0.375rem',
                border: '1px solid #e5e5e5',
                background: '#fff',
                color: '#0a0a0a',
                textDecoration: 'none',
              }}
            >
              Back to home
            </Link>
          </div>
          {process.env.NODE_ENV !== 'production' && error.message && (
            <details style={{ marginTop: '1.5rem', textAlign: 'left' }}>
              <summary
                style={{
                  cursor: 'pointer',
                  fontSize: '0.75rem',
                  color: '#737373',
                }}
              >
                Show error details
              </summary>
              <pre
                style={{
                  marginTop: '0.5rem',
                  padding: '0.75rem',
                  fontSize: '0.75rem',
                  background: '#fafafa',
                  border: '1px solid #e5e5e5',
                  borderRadius: '0.375rem',
                  overflow: 'auto',
                }}
              >
                {error.stack ?? error.message}
              </pre>
            </details>
          )}
        </div>
      </body>
    </html>
  );
}
