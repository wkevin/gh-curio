/**
 * Minimal in-process tracer with W3C trace-context propagation.
 *
 * ## Why hand-rolled instead of `@opentelemetry/sdk-node`
 *
 * This is a personal-tool app: the operational story is "dev runs `pnpm dev`,
 * Filebeat / OTel Collector / Datadog Agent tails the process logs". For
 * that we need:
 *
 *  1. Stable, globally-unique `trace_id` + `span_id` values on every
 *     important operation (LLM call, scraper call).
 *  2. W3C `traceparent` headers (RFC `trace-context`) so an operator can
 *     point an OTel Collector at the same process later and have the
 *     trace IDs match.
 *  3. Span nesting (parent / child) when one call invokes another.
 *  4. Zero install footprint when no SDK is wired up — the API matches the
 *     OTel `trace.getTracer().startActiveSpan()` shape, so swapping in a
 *     real `@opentelemetry/api` provider is a one-file change.
 *
 * Adding the full OTel SDK + auto-instrumentation + exporter triples the
 * dependency surface for a single-user app. The user story says "最小：
 * trace LLM 调用 + scraper 调用" — this module satisfies that without any
 * npm install beyond `pino`.
 *
 * ## ID format
 *
 *  - `trace_id`: 16 random bytes, hex-encoded (32 chars). Matches W3C /
 *    OTel — fits in a UUID without the dashes.
 *  - `span_id`:  8 random bytes, hex-encoded (16 chars).
 *  - `traceparent`: `00-<trace_id>-<span_id>-01` (the `01` is the
 *    "sampled" flag; we always sample so the value is always `01`).
 *
 * The `01` flag is "Sampled=" — true for everything we emit, since the
 * only consumer is local log files and sampling would just hide useful
 * diagnostics.
 *
 * ## Context propagation
 *
 * We use `AsyncLocalStorage` so the active span is available across
 * `await` boundaries within the same logical operation. Tests can run in
 * parallel without cross-contamination because Node.js's
 * `AsyncLocalStorage` is per-execution-context.
 *
 * For HTTP propagation (a future caller passes a `traceparent` header in),
 * use `withRemoteTraceContext(parent, fn)`.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Types                                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * A snapshot of the active span's identity. Cheap to copy, safe to attach
 * to log lines.
 */
export interface TraceContext {
  /** 32-hex-char W3C / OTel trace id. */
  traceId: string;
  /** 16-hex-char W3C / OTel span id. */
  spanId: string;
}

/**
 * A handle representing the currently-running span. The handle is the
 * value the caller awaits inside; `end()` finalizes the span (no-op for
 * now, but a place to attach exporters / duration metrics later).
 */
export interface Span {
  /** The span's own identity. */
  readonly context: TraceContext;
  /**
   * The parent span's id, if any. Used by exporters to reconstruct the
   * tree; not attached to log lines (the trace id already correlates).
   */
  readonly parentSpanId: string | undefined;
  /** Mark the span finished. Always callable; safe to call more than once. */
  end(): void;
  /**
   * Attach an attribute to the span. In a full OTel SDK this would feed
   * the span's attribute bag; here we just remember the last value so a
   * future exporter could read it.
   */
  setAttribute(key: string, value: string | number | boolean): void;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  ID generation                                                             */
/* ────────────────────────────────────────────────────────────────────────── */

function newTraceId(): string {
  return randomBytes(16).toString('hex');
}

function newSpanId(): string {
  return randomBytes(8).toString('hex');
}

/**
 * Build a W3C `traceparent` header value. Format:
 *   `<version>-<trace_id>-<parent_id>-<flags>`
 *
 * Version is always `00` (the only currently-defined version). Flags `01`
 * means "sampled".
 */
export function formatTraceparent(ctx: TraceContext): string {
  return `00-${ctx.traceId}-${ctx.spanId}-01`;
}

/**
 * Parse a W3C `traceparent` header. Returns `null` if the input is
 * malformed — callers should treat `null` as "no upstream context" and
 * start a fresh trace. We deliberately do NOT throw on malformed input
 * (per the W3C spec's "strict but recoverable" guidance).
 */
export function parseTraceparent(header: string | null | undefined): TraceContext | null {
  if (!header) return null;
  const parts = header.split('-');
  if (parts.length !== 4) return null;
  const [version, traceId, spanId, flags] = parts;
  if (version !== '00') return null;
  if (!/^[0-9a-f]{32}$/.test(traceId)) return null;
  if (!/^[0-9a-f]{16}$/.test(spanId)) return null;
  if (!/^[0-9a-f]{2}$/.test(flags)) return null;
  return { traceId, spanId };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Active-span context (AsyncLocalStorage)                                   */
/* ────────────────────────────────────────────────────────────────────────── */

interface Store {
  span: Span;
}

const storage = new AsyncLocalStorage<Store>();

/**
 * Return the active span's context (trace + span id), or `null` if no
 * span is active. Used by `lib/logger.ts`'s pino `mixin` to attach
 * `trace_id` / `span_id` to every log line.
 */
export function getActiveTraceContext(): TraceContext | null {
  const store = storage.getStore();
  return store?.span.context ?? null;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Public API                                                                */
/* ────────────────────────────────────────────────────────────────────────── */

interface StartSpanOptions {
  /** Human-readable span name (e.g. `llm.call`, `scraper.run`). */
  name: string;
  /** Initial attributes. */
  attributes?: Record<string, string | number | boolean>;
}

/**
 * Run `fn` inside a new span. The span becomes the active context for
 * the duration of `fn`, including across `await` boundaries (via
 * `AsyncLocalStorage`). When `fn` resolves or throws, the span is
 * automatically ended.
 *
 * Mirrors OTel's `tracer.startActiveSpan(name, fn)` shape so a future
 * swap to `@opentelemetry/api` is local.
 *
 * @example
 *   await withSpan({ name: 'llm.call', attributes: { model } }, async (span) => {
 *     const result = await provider.structuredCall(...);
 *     span.setAttribute('output_tokens', result.usage.outputTokens);
 *     return result;
 *   });
 */
export async function withSpan<T>(
  options: StartSpanOptions,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const parent = getActiveTraceContext();
  const traceId = parent?.traceId ?? newTraceId();
  const parentSpanId = parent?.spanId;
  const spanId = newSpanId();

  const span: Span = {
    context: { traceId, spanId },
    parentSpanId,
    ended: false,
    attributes: { ...(options.attributes ?? {}) },
    setAttribute(key, value) {
      (this as SpanInternal).attributes[key] = value;
    },
    end() {
      (this as SpanInternal).ended = true;
    },
  } as Span;

  return storage.run({ span }, async () => {
    try {
      return await fn(span);
    } finally {
      span.end();
    }
  });
}

/**
 * Same as `withSpan` but with an explicit parent context derived from a
 * W3C `traceparent` header. Used at HTTP request boundaries (server
 * actions, route handlers) to continue a trace started by an upstream
 * caller (browser, curl, another service).
 */
export async function withRemoteTraceContext<T>(
  parentHeader: string | null | undefined,
  options: StartSpanOptions,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const parent = parseTraceparent(parentHeader);
  // If the parent is unparseable we silently start a fresh trace. This
  // matches the W3C spec's "strict but recoverable" guidance and avoids
  // dropping a request just because a header was malformed.
  if (!parent) return withSpan(options, fn);

  const traceId = parent.traceId;
  const parentSpanId = parent.spanId;
  const spanId = newSpanId();
  const span: Span = {
    context: { traceId, spanId },
    parentSpanId,
    ended: false,
    attributes: { ...(options.attributes ?? {}) },
    setAttribute(key, value) {
      (this as SpanInternal).attributes[key] = value;
    },
    end() {
      (this as SpanInternal).ended = true;
    },
  } as Span;

  return storage.run({ span }, async () => {
    try {
      return await fn(span);
    } finally {
      span.end();
    }
  });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Internal — the real span shape (the public type omits the mutable bits)  */
/* ────────────────────────────────────────────────────────────────────────── */

interface SpanInternal extends Span {
  ended: boolean;
  attributes: Record<string, string | number | boolean>;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Test helpers                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Test-only: run `fn` with no parent span context (clears any inherited
 * trace). Useful to ensure tests start from a clean slate even when run
 * inside another span.
 */
export function withDetachedContext<T>(fn: () => Promise<T> | T): Promise<T> | T {
  // `storage.exit()` returns the value of `fn` invoked outside the
  // current store, which is exactly "no active context".
  return storage.exit(fn as () => T) as Promise<T> | T;
}