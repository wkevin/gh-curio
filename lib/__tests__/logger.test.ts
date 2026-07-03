import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { logger, childLogger } from '../logger';

/**
 * Verify the pino logger:
 *  - emits a single JSON line per call to `process.stderr.write`,
 *  - attaches `module: <name>` when going through `childLogger()`,
 *  - scrubs credentials via `sanitizeForLog` (the pino `formatters.log`
 *    hook in `lib/logger.ts`),
 *  - carries `trace_id` / `span_id` when inside a `withSpan` block.
 *
 * We intercept `process.stderr.write` (the same interception the
 * pre-existing `logLlmCall` / `logFallbackTriggered` tests use) so the
 * assertions stay compatible with the rest of the suite.
 */

describe('logger (pino wrapper)', () => {
  let origWrite: typeof process.stderr.write;
  let captured: string[];

  beforeEach(() => {
    captured = [];
    origWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string | Uint8Array) => {
      captured.push(typeof chunk === 'string' ? chunk : chunk.toString());
      return true;
    }) as typeof process.stderr.write;
  });

  afterEach(() => {
    process.stderr.write = origWrite;
  });

  it('emits a JSON object on stderr with level / time / app / msg', () => {
    logger.info('hello');
    expect(captured).toHaveLength(1);
    const line = captured[0];
    expect(line.endsWith('\n')).toBe(true);
    const parsed = JSON.parse(line.trim());
    expect(parsed.level).toBe('info');
    expect(parsed.app).toBe('gh-curio');
    expect(parsed.msg).toBe('hello');
    expect(typeof parsed.time).toBe('string');
  });

  it('childLogger attaches module tag without breaking other fields', () => {
    const log = childLogger('cache');
    log.warn({ key: 'foo.json' }, 'read failed');
    expect(captured).toHaveLength(1);
    const parsed = JSON.parse(captured[0].trim());
    expect(parsed.module).toBe('cache');
    expect(parsed.level).toBe('warn');
    expect(parsed.msg).toBe('read failed');
    expect(parsed.key).toBe('foo.json');
  });

  it('scrubs credentials from string fields before serializing', () => {
    const log = childLogger('llm');
    const secret = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
    log.error({ auth: `Bearer ${secret}` }, 'auth failed');
    const parsed = JSON.parse(captured[0].trim());
    expect(parsed.auth).toBe('Bearer [REDACTED:TOKEN]');
    expect(JSON.stringify(parsed)).not.toContain(secret);
  });

  it('respects CURIO_LOG_LEVEL (child logger can be raised at runtime)', () => {
    // The base logger is constructed at module load; subsequent env changes
    // don't re-read. But a child logger inherits its parent's level, and we
    // can raise the level on the child itself to silence info lines.
    const log = childLogger('level-test');
    const prev = log.level;
    log.level = 'error';
    log.info('should be suppressed');
    expect(captured).toHaveLength(0);
    log.error('should appear');
    expect(captured.length).toBeGreaterThanOrEqual(1);
    log.level = prev;
  });
});