'use client';

/**
 * Client-side bridge: subscribes to `/api/events` (SSE) and calls
 * `router.refresh()` whenever the server reports a file change.
 *
 * This is the last mile of M1-T3:
 *
 *   external editor (vim) writes MD
 *     → lib/fs-watcher sees fs event (server, module-level singleton)
 *     → app/api/events/route.ts pushes SSE message
 *     → this component receives it via EventSource
 *     → router.refresh() re-fetches the current RSC tree
 *     → UI reflects the change
 *
 * Reconnection: `EventSource` auto-reconnects on disconnect with an
 * exponential back-off. We don't need to do anything — just open it once.
 *
 * Render: this component returns `null`. It exists purely for its side
 * effect (the subscription). The parent layout mounts it once at the top
 * of the tree so the subscription lives for the lifetime of the page.
 *
 * Why `router.refresh()` instead of mutating local state?
 *
 *   The repo list, tag chips, and detail pages are all server-rendered.
 *   Their source of truth lives on disk, not in client state. Re-running
 *   `router.refresh()` re-evaluates the server tree against the (now
 *   mutated) filesystem and re-renders only what actually changed — cheaper
 *   and less error-prone than manually diffing and patching client state.
 */

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export function FsEventListener(): null {
  const router = useRouter();

  useEffect(() => {
    const source = new EventSource('/api/events');

    // `change` event matches the `event: change` line emitted by the route
    // handler. We don't actually need to parse the payload — a refresh is
    // the same regardless of which file changed — but listening on the
    // named event filters out our `keepalive` comments automatically.
    function onChange() {
      router.refresh();
    }

    source.addEventListener('change', onChange);

    // EventSource's built-in error handler triggers a reconnect. We don't
    // need to call `.close()` on transient errors; only on real unmount.
    return () => {
      source.removeEventListener('change', onChange);
      source.close();
    };
  }, [router]);

  return null;
}