/**
 * Server-Sent Events bridge: streams filesystem-change notifications to any
 * connected `EventSource('/api/events')` client.
 *
 * The watcher (`lib/fs-watcher.ts`) is a module-level singleton that emits
 * `change` events whenever a `.md` file under `USER_ROOT/repos/` or
 * `USER_ROOT/tags/` is touched. This route handler subscribes each incoming
 * request to that emitter, encodes the events as SSE messages, and pushes
 * them down a `ReadableStream`.
 *
 * Why SSE and not WebSocket?
 *
 *   SSE is one-way (server → client), which is exactly what we need here —
 *   the client never sends "watch" commands, it just listens. SSE works over
 *   plain HTTP/1.1, requires no upgrade handshake, and `EventSource` in the
 *   browser auto-reconnects with a back-off if the connection drops. Adding
 *   `ws` would be ~5x the code for zero extra capability.
 *
 * Keepalive:
 *
 *   Proxies (nginx, cloudflare) and `fetch` load balancers often close idle
 *   TCP connections after 30-60 s. We send a `: keepalive` SSE comment every
 *   25 s — comments are ignored by `EventSource` but reset the idle timer.
 *
 * Cleanup:
 *
 *   When the client disconnects (or the route handler is aborted) we remove
 *   our listener from the emitter. Without this, every page navigation in
 *   dev mode would leak an EventEmitter listener that pins a closure holding
 *   the dead stream's encoder.
 */

import { getFsWatcher, type FsChangeEvent } from '@/lib/fs-watcher';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** SSE comment line — clients ignore it but it resets idle-connection timers. */
const KEEPALIVE_MS = 25_000;

export function GET(req: Request): Response {
  const encoder = new TextEncoder();
  const watcher = getFsWatcher();

  let keepalive: ReturnType<typeof setInterval> | null = null;
  let onChange: ((e: FsChangeEvent) => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // 1. Send the SSE preamble so `EventSource` flips to OPEN immediately.
      //    Without this, the first event delivery is delayed until something
      //    actually fires the watcher (and clients sitting idle see a hang).
      controller.enqueue(encoder.encode(`: connected ${Date.now()}\n\n`));

      // 2. Wire fs-watcher events into SSE `data:` lines.
      onChange = (event) => {
        try {
          // Payload is intentionally minimal — clients only need to know
          // "something changed", and `router.refresh()` will re-fetch the
          // server-rendered tree. We still include the relative path so
          // future work (e.g. M9-T2 `?since=ts` incremental sync) can key
          // off it without a wire-protocol change.
          const payload = JSON.stringify({
            kind: event.kind,
            relativePath: event.relativePath,
            timestamp: event.timestamp,
          });
          controller.enqueue(encoder.encode(`event: change\ndata: ${payload}\n\n`));
        } catch {
          // Stream already closed (client disconnected mid-write). Swallow —
          // the `cancel()` callback will clean up the listener below.
        }
      };
      watcher.on('change', onChange);

      // 3. Keepalive ticker. Comment lines start with `:` so EventSource
      //    ignores them; the proxy still sees bytes flowing.
      keepalive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: keepalive ${Date.now()}\n\n`));
        } catch {
          /* stream torn down — cancel() will clean up */
        }
      }, KEEPALIVE_MS);

      // 4. If the client aborts the request (tab close, navigation), bail.
      req.signal.addEventListener('abort', () => {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
    },

    cancel() {
      // Tear down everything we set up in `start()` — this fires when the
      // client disconnects OR when the controller is closed (which we do in
      // the abort handler above). Order matters: drop the listener FIRST so
      // we don't enqueue into a half-closed stream.
      if (onChange) {
        watcher.off('change', onChange);
        onChange = null;
      }
      if (keepalive) {
        clearInterval(keepalive);
        keepalive = null;
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      // Disable any caching — stale SSE responses are useless and would
      // also pin the connection from being replaced.
      'Cache-Control': 'no-cache, no-transform',
      // Keep the connection open through proxy timeouts (nginx default 60s).
      Connection: 'keep-alive',
      // CORS for the EventSource polyfill / dev cross-origin cases. Same
      // origin in production, but harmless either way.
      'X-Accel-Buffering': 'no',
    },
  });
}