import { describe, it, expect } from 'vitest';
import {
  withSpan,
  withRemoteTraceContext,
  formatTraceparent,
  parseTraceparent,
  getActiveTraceContext,
  withDetachedContext,
} from '../tracer';

/**
 * Verify the in-house tracer:
 *  - produces W3C-compatible `trace_id` (32 hex) and `span_id` (16 hex),
 *  - propagates parent trace id when nested, mints a new span id,
 *  - returns a stable `traceparent` round-trippable header,
 *  - surfaces the active context to `getActiveTraceContext` (the pino
 *    `mixin` hook in `lib/logger.ts` reads this to attach fields),
 *  - parses malformed `traceparent` headers gracefully (returns null
 *    and starts a fresh trace).
 */

const HEX32 = /^[0-9a-f]{32}$/;
const HEX16 = /^[0-9a-f]{16}$/;

describe('tracer', () => {
  it('mints W3C-shaped ids', async () => {
    let ctx: { traceId: string; spanId: string } | null = null;
    await withSpan({ name: 'test' }, async (span) => {
      ctx = span.context;
    });
    expect(ctx).not.toBeNull();
    expect(ctx!.traceId).toMatch(HEX32);
    expect(ctx!.spanId).toMatch(HEX16);
  });

  it('keeps the parent trace_id when nested, mints a child span_id', async () => {
    let outerCtx: { traceId: string; spanId: string } | null = null;
    let innerCtx: { traceId: string; spanId: string } | null = null;
    await withSpan({ name: 'outer' }, async (outer) => {
      outerCtx = outer.context;
      await withSpan({ name: 'inner' }, async (inner) => {
        innerCtx = inner.context;
      });
    });
    expect(outerCtx).not.toBeNull();
    expect(innerCtx).not.toBeNull();
    expect(innerCtx!.traceId).toBe(outerCtx!.traceId);
    expect(innerCtx!.spanId).not.toBe(outerCtx!.spanId);
  });

  it('exposes the active context to getActiveTraceContext', async () => {
    let seen: { traceId: string; spanId: string } | null = null;
    await withSpan({ name: 'test' }, async () => {
      seen = getActiveTraceContext();
    });
    expect(seen).not.toBeNull();
    expect(seen!.traceId).toMatch(HEX32);
    expect(seen!.spanId).toMatch(HEX16);
  });

  it('returns null outside a span', () => {
    const seen = getActiveTraceContext();
    expect(seen).toBeNull();
  });

  it('formatTraceparent produces a W3C-compliant header', async () => {
    let header = '';
    await withSpan({ name: 't' }, (span) => {
      header = formatTraceparent(span.context);
      return Promise.resolve();
    });
    // `00-<32hex>-<16hex>-01`
    expect(header).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  });

  it('parseTraceparent round-trips a formatted header', async () => {
    let header = '';
    await withSpan({ name: 't' }, (span) => {
      header = formatTraceparent(span.context);
      return Promise.resolve();
    });
    const parsed = parseTraceparent(header);
    expect(parsed).not.toBeNull();
    expect(parsed!.traceId).toMatch(HEX32);
    expect(parsed!.spanId).toMatch(HEX16);
  });

  it('parseTraceparent returns null on malformed input', () => {
    expect(parseTraceparent(null)).toBeNull();
    expect(parseTraceparent('')).toBeNull();
    expect(parseTraceparent('not-a-traceparent')).toBeNull();
    expect(parseTraceparent('00-badtrace-badspan-01')).toBeNull();
    expect(parseTraceparent('ff-00-00-00')).toBeNull(); // unknown version
  });

  it('withRemoteTraceContext continues an upstream trace', async () => {
    const upstream = '00-00112233445566778899aabbccddeeff-aabbccddeeff0011-01';
    let spanCtx: { traceId: string; spanId: string } | null = null;
    await withRemoteTraceContext(upstream, { name: 'child' }, async (span) => {
      spanCtx = span.context;
    });
    expect(spanCtx).not.toBeNull();
    expect(spanCtx!.traceId).toBe('00112233445566778899aabbccddeeff');
    expect(spanCtx!.spanId).not.toBe('aabbccddeeff0011'); // new span id
    expect(spanCtx!.spanId).toMatch(HEX16);
  });

  it('withRemoteTraceContext falls back to a fresh trace on bad header', async () => {
    let spanCtx: { traceId: string; spanId: string } | null = null;
    await withRemoteTraceContext('garbage', { name: 't' }, async (span) => {
      spanCtx = span.context;
    });
    expect(spanCtx).not.toBeNull();
    expect(spanCtx!.traceId).toMatch(HEX32); // freshly minted
  });

  it('withDetachedContext clears the active span', async () => {
    await withSpan({ name: 'outer' }, async () => {
      expect(getActiveTraceContext()).not.toBeNull();
      await withDetachedContext(async () => {
        expect(getActiveTraceContext()).toBeNull();
      });
      // After exit, outer span is restored.
      expect(getActiveTraceContext()).not.toBeNull();
    });
  });
});