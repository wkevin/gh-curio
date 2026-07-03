/**
 * Centralized structured logger.
 *
 * Wraps `pino` with the conventions every other module in this codebase
 * assumes:
 *
 *  1. **JSON-line output to stderr.** stderr is preferred because Next.js's
 *     dev-server stdout is dominated by turbopack/webpack chatter. Each line
 *     is a single self-describing JSON object — Filebeat / Fluentd /
 *     Datadog Agent / Vector all parse it without custom grok rules.
 *
 *  2. **Sensitive-field scrubbing.** Every record is run through
 *     `sanitizeForLog` before serialization, so an SDK error that echoes
 *     `Authorization: …` headers (Octokit's classic 401/403 behavior) never
 *     leaks tokens into the log stream.
 *
 *  3. **Trace correlation.** When the calling code is inside a
 *     `tracer.startActiveSpan()` block (see `./tracer.ts`), the active
 *     `trace_id` and `span_id` are injected into every log line as top-level
 *     fields. ELK / Datadog can pivot from a log line to the full trace
 *     using these two fields.
 *
 *  4. **Backwards-compatible test interception.** Tests for `logLlmCall`
 *     and `logFallbackTriggered` swap `process.stderr.write` to capture
 *     output. To keep those assertions working, pino's destination is a
 *     tiny shim whose `write()` simply delegates to `process.stderr.write`
 *     (instead of `pino.destination(2)` which uses sonic-boom's own fd and
 *     bypasses the swap).
 *
 *  5. **`CURIO_LOG_LEVEL` override.** Defaults to `info`. Set to `debug` /
 *     `trace` for verbose output, `warn` / `error` for production-quiet.
 *
 *  6. **`CURIO_LLM_LOG=silent` suppression.** Mirrors the historical knob
 *     — when set, the LLM call logger (in `lib/llm.ts`) writes nothing.
 *     Other modules continue to log normally so genuine errors are not
 *     silenced.
 *
 * Usage:
 *
 *   import { logger } from './logger';
 *   const log = logger.child({ module: 'cache' });
 *   log.warn({ key }, 'read failed');
 *   // => {"level":40,"time":...,"module":"cache","key":"...","msg":"read failed","trace_id":"...","span_id":"..."}
 */

import { pino, type Logger } from 'pino';
import { sanitizeForLog } from './log-sanitizer';
import { getActiveTraceContext } from './tracer';

const LOG_LEVEL = process.env.CURIO_LOG_LEVEL ?? 'info';

/**
 * Minimal pino destination that goes through `process.stderr.write`. Pino's
 * default `pino.destination(2)` uses sonic-boom with its own fd, which
 * bypasses any `process.stderr.write` swap a test installs — so the
 * `logLlmCall` / `logFallbackTriggered` tests would silently capture
 * nothing. This shim keeps the test interception contract intact.
 */
const stderrStream = {
  write(chunk: string): void {
    if (typeof process !== 'undefined' && process.stderr) {
      process.stderr.write(chunk);
    }
  },
};

/**
 * Base pino logger. We layer the `formatters` hook so every record is
 * scrubbed of credentials before it leaves the process, regardless of which
 * child logger emits it. The `mixin` hook attaches the active trace
 * context (if any) on every line — log records get correlated with traces
 * automatically as long as the caller is inside a `startActiveSpan` block.
 */
const baseLogger: Logger = pino(
  {
    level: LOG_LEVEL,
    base: { app: 'gh-curio' },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      // Pino normally wraps the payload under `"msg": "..."` and uses a
      // numeric `level`. We keep both — `level` is the pino convention and
      // aggregators recognize it; `time` is ISO-8601 so Kibana / Datadog
      // can parse without a custom date format.
      level(label) {
        return { level: label };
      },
      // Wrap the whole payload in `sanitizeForLog` so any string field —
      // including interpolated `msg` — gets credential scrubbing.
      log(obj) {
        return sanitizeForLog(obj as Record<string, unknown>);
      },
    },
    mixin() {
      const ctx = getActiveTraceContext();
      if (!ctx) return {};
      return { trace_id: ctx.traceId, span_id: ctx.spanId };
    },
  },
  stderrStream,
);

/** Process-wide logger. Use `logger.child({ module: 'cache' })` to attach
 *  a module tag without re-instantiating pino. */
export const logger = baseLogger;

/**
 * Build a child logger tagged with `module: <name>`. Convention: every
 * module that logs uses this helper so module attribution is consistent
 * across the codebase.
 *
 * @example
 *   const log = childLogger('cache');
 *   log.warn({ key }, 'read failed');
 */
export function childLogger(module: string): Logger {
  return baseLogger.child({ module });
}