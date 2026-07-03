/**
 * Anthropic Message Batches API wrapper.
 *
 * The Batch API is the right tool for "retag N repos overnight at 50% off".
 * We submit a single batch of N Message requests (one per repo), poll
 * `messages.batches.retrieve(id)` until `processing_status === 'ended'`,
 * then `messages.batches.results(id)` returns a JSONL stream we decode
 * line-by-line into `{ custom_id, tags }` pairs.
 *
 * The Batch API has two important constraints versus the streaming Messages
 * API:
 *
 *   1. **No prompt caching.** `cache_control` markers are silently
 *      ignored. We accept this — batch jobs are cheap enough (50% off
 *      list price) that prompt-cache savings don't matter for the
 *      overnight-backfill use case.
 *
 *   2. **Up to 10,000 requests per batch.** We never exceed that. If
 *      a CLI run wants more, the caller chunks them and submits
 *      multiple batches sequentially.
 *
 * `lib/llm.ts` owns the single-call path and the system prompt +
 * taxonomy rendering. We reuse those by importing `buildSuggestPrompt`
 * and `validateSuggestTagsOutput` so the batch path can't drift from
 * the synchronous path's prompt or filter rules.
 *
 * Telemetry:
 *   - Every batch submit / poll cycle logs a JSON line via pino (see
 *     `childLogger('llm-batch')`), with `batch_id`, `request_count`,
 *     `succeeded`, `errored`, `canceled`, `expired` for the final
 *     state. Trace_id is attached automatically when called inside
 *     a `withSpan`.
 *   - Successful request usage is appended to the per-month LLM stats
 *     file via `recordUsage()` so the settings page reflects batch
 *     spend alongside single-call spend.
 *
 * This module does NOT touch the filesystem for frontmatter writes —
 * that lives in `scripts/batch-retag.ts` so the lib stays pure (and
 * testable without disk I/O).
 */
import Anthropic from '@anthropic-ai/sdk';
import {
  buildSuggestPrompt,
  clampConfidence,
  isValidDimension,
  validateSuggestTagsOutput,
  type SuggestInput,
  type SuggestResult,
  type TagSuggestion,
} from './llm';
import { SUGGEST_TAGS_SCHEMA, type SuggestTagsRawOutput } from './ai-schemas';
import type { Dimension } from './path';
import type { LlmUsage } from './llm-provider';
import { childLogger } from './logger';
import { withSpan } from './tracer';
import { recordUsage } from './llm-stats';
import { stripModelPrefix } from './llm-provider';

const llmBatchLog = childLogger('llm-batch');

/* ────────────────────────────────────────────────────────────────────────── */
/*  Public types                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * One repo to submit as part of a batch. `slug` doubles as the
 * Anthropic `custom_id` (it's unique within the batch, <= 64 chars,
 * ASCII-safe — all three are guaranteed by `lib/path.ts:repoSlug`).
 *
 * `input` carries the same `SuggestInput` shape `suggestTags()` accepts,
 * so the two paths can't drift in what they feed the model.
 */
export interface BatchRepoTarget {
  slug: string;
  input: SuggestInput;
}

/**
 * Internal: the rendered form of a `BatchRepoTarget` after prompt
 * assembly. Exposed so tests can pin down `buildBatchRequests` without
 * depending on the full prompt-render pipeline (which has its own
 * tests in `llm.test.ts`).
 */
export interface RenderedBatchRequest {
  slug: string;
  userPrompt: string;
}

/**
 * One successfully-decoded batch result. `suggestion` mirrors the
 * shape `suggestTags()` returns so the CLI can write frontmatter without
 * branching on "single vs batch" source.
 */
export interface BatchResultEntry {
  slug: string;
  result: SuggestResult;
  /** Normalized token usage for the request. Zero for failed/errored
   *  lines (which surface in `dropped` instead). */
  usage: LlmUsage;
}

/**
 * Final, post-poll summary returned by `runBatch()`. `succeeded` is the
 * primary deliverable — `dropped` is just for operator visibility.
 */
export interface BatchRunSummary {
  batchId: string;
  succeeded: BatchResultEntry[];
  /** Repos the model never produced a usable response for (errored,
   *  canceled, expired, JSON parse fail, all tags dropped by the
   *  taxonomy filter). The CLI typically skips writing frontmatter
   *  for these. */
  dropped: { slug: string; reason: string }[];
  /** Final request counts reported by Anthropic. */
  counts: {
    succeeded: number;
    errored: number;
    canceled: number;
    expired: number;
    processing: number;
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Build batch requests                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Build the Anthropic `requests[]` payload from a list of `BatchRepoTarget`s.
 * Pure — no network calls — so the CLI can log "going to submit N repos"
 * before spending an API call.
 *
 * Each request's `params` mirrors the shape used by `suggestTags()`'s
 * synchronous path (`messages.create`), minus `cache_control` (which
 * the Batch API silently ignores anyway).
 */
export function buildBatchRequests(
  targets: RenderedBatchRequest[],
  model: string,
  systemPrompt: string,
): Array<{
  custom_id: string;
  params: {
    model: string;
    max_tokens: number;
    system: { type: 'text'; text: string }[];
    messages: { role: 'user'; content: string }[];
    output_config: { format: Record<string, unknown> };
  };
}> {
  return targets.map((t) => ({
    custom_id: t.slug,
    params: {
      model: stripModelPrefix(model),
      max_tokens: 1024,
      system: [{ type: 'text' as const, text: systemPrompt }],
      messages: [{ role: 'user' as const, content: t.userPrompt }],
      output_config: { format: SUGGEST_TAGS_SCHEMA as unknown as Record<string, unknown> },
    },
  }));
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Submit + poll                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

/** Anthropic batch hard cap per docs. We assert (rather than silently chunk)
 *  so a misconfigured CLI fails loudly instead of submitting a partial batch. */
const MAX_BATCH_SIZE = 10_000;

/**
 * Build an Anthropic client honouring the same env-var conventions as
 * `lib/llm-provider.ts:AnthropicProvider`. Kept here as a helper so the
 * batch path doesn't depend on the provider cache (the batch flow is
 * long-running — submit, poll, fetch — and tying it to a cached provider
 * that may be torn down on HMR would be surprising).
 */
export function createBatchClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      'createBatchClient: ANTHROPIC_API_KEY (or ANTHROPIC_AUTH_TOKEN) is not set',
    );
  }
  const opts: ConstructorParameters<typeof Anthropic>[0] = {
    apiKey,
    // We do the polling ourselves; let the SDK still retry transient
    // socket glitches on individual HTTP calls (poll + results fetch).
    maxRetries: 3,
  };
  if (process.env.ANTHROPIC_BASE_URL) {
    opts.baseURL = process.env.ANTHROPIC_BASE_URL;
  }
  return new Anthropic(opts);
}

export interface SubmitOptions {
  client?: Anthropic;
  /** Poll interval in ms. Default 30s — conservative enough to keep the
   *  API request rate down for overnight batches but quick enough to
   *  pick up completion within ~1 minute of the batch finishing. */
  pollIntervalMs?: number;
  /** Hard timeout (ms) for the whole poll loop. Default 24h, matching
   *  Anthropic's own batch-expiry window — a batch that hasn't ended
   *  by then won't end at all. */
  pollTimeoutMs?: number;
}

/**
 * Submit `targets` as a single Message Batch, poll until the batch
 * `processing_status === 'ended'`, fetch and decode the results, and
 * return a `BatchRunSummary`.
 *
 * Errors are categorized the same way `suggestTags()` does (via the
 * SDK error shape) so a CLI can surface them to the user. We do NOT
 * retry the whole batch on transient failures — Anthropic handles
 * per-request retries internally.
 */
export async function runBatch(
  targets: BatchRepoTarget[],
  model: string,
  opts: SubmitOptions = {},
): Promise<BatchRunSummary> {
  if (targets.length === 0) {
    throw new Error('runBatch: targets is empty (nothing to submit)');
  }
  if (targets.length > MAX_BATCH_SIZE) {
    throw new Error(
      `runBatch: ${targets.length} targets exceeds Anthropic's per-batch cap of ${MAX_BATCH_SIZE}`,
    );
  }

  // Validate custom_id uniqueness up front — Anthropic returns a 400 if any
  // two custom_ids collide, but we'd rather fail fast in our own code.
  const seen = new Set<string>();
  for (const t of targets) {
    if (seen.has(t.slug)) {
      throw new Error(`runBatch: duplicate slug in batch: ${t.slug}`);
    }
    seen.add(t.slug);
  }

  return withSpan({ name: 'llm.batch.run', attributes: { 'llm.batch.size': targets.length, 'llm.model': model } }, async (span) => {
    // Render every prompt up front. Doing this BEFORE the submit call
    // means a prompt-render bug (e.g. broken taxonomy) is caught here
    // instead of after a 30s submit.
    const rendered = await Promise.all(
      targets.map(async (t) => {
        const prompt = await buildSuggestPrompt(t.input);
        return { slug: t.slug, system: prompt.system, userPrompt: prompt.user };
      }),
    );
    const systemPrompt = rendered[0]?.system ?? '';
    const requests = buildBatchRequests(
      rendered.map((r) => ({ slug: r.slug, userPrompt: r.userPrompt })),
      model,
      systemPrompt,
    );

    const client = opts.client ?? createBatchClient();
    const pollInterval = opts.pollIntervalMs ?? 30_000;
    const pollTimeout = opts.pollTimeoutMs ?? 24 * 60 * 60 * 1000;

    llmBatchLog.info(
      {
        ts: new Date().toISOString(),
        status: 'submitting',
        size: requests.length,
        model,
      },
      'llm.batch.submitting',
    );

    const created = await client.messages.batches.create({ requests });
    span.setAttribute('llm.batch.id', created.id);

    llmBatchLog.info(
      {
        ts: new Date().toISOString(),
        status: 'submitted',
        batchId: created.id,
        size: requests.length,
      },
      'llm.batch.submitted',
    );

    const final = await pollUntilEnded(client, created.id, pollInterval, pollTimeout);
    if (final.processing_status !== 'ended') {
      throw new Error(
        `runBatch: batch ${created.id} ended in unexpected status "${final.processing_status}"`,
      );
    }

    if (!final.results_url) {
      throw new Error(`runBatch: batch ${created.id} ended with no results_url`);
    }

    llmBatchLog.info(
      {
        ts: new Date().toISOString(),
        status: 'fetching-results',
        batchId: created.id,
        counts: final.request_counts,
      },
      'llm.batch.fetching_results',
    );

    // `messages.batches.results()` returns a JSONLDecoder we can stream;
    // we collect all lines into an array since the totals are small
    // (max 10k lines × ~1KB = ~10MB worst case).
    type BatchResultLine = {
      custom_id: string;
      result: unknown;
    };
    const lines: BatchResultLine[] = [];
    const decoder = await client.messages.batches.results(created.id);
    // The decoder exposes Symbol.asyncIterator; iterate it into an array.
    // Using a manual asyncIterator (vs. for-await) lets TypeScript pick
    // up the result type without the iterator-returning-an-iterable
    // ambiguity that crops up across SDK minor versions.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const iter = (decoder as any)[Symbol.asyncIterator]() as AsyncIterator<BatchResultLine>;
    while (true) {
      const { value, done } = await iter.next();
      if (done) break;
      lines.push(value);
    }

    const summary = await decodeBatchResults(lines, final.request_counts, created.id, model);

    llmBatchLog.info(
      {
        ts: new Date().toISOString(),
        status: 'completed',
        batchId: created.id,
        succeeded: summary.succeeded.length,
        dropped: summary.dropped.length,
        counts: summary.counts,
      },
      'llm.batch.completed',
    );

    // Record batch usage into the monthly stats file. We use the first
    // succeeded request's model string; the Batch API doesn't surface a
    // per-batch usage object so we settle for "one recordUsage call per
    // request". recordUsage() is best-effort — it swallows its own errors.
    for (const s of summary.succeeded) {
      await recordUsage(model, s.usage);
    }

    return summary;
  });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Poll loop                                                                  */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Poll `messages.batches.retrieve(id)` until `processing_status` is one of
 * the terminal states (`ended`, `canceling` — we treat the latter as a
 * no-result-yielding terminal too, since once cancellation is initiated
 * no new results appear).
 *
 * Exported for tests that want to drive the polling loop with a fake clock.
 */
export async function pollUntilEnded(
  client: Anthropic,
  batchId: string,
  intervalMs: number,
  timeoutMs: number,
): Promise<Awaited<ReturnType<typeof client.messages.batches.retrieve>>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const current = await client.messages.batches.retrieve(batchId);
    if (current.processing_status === 'ended' || current.processing_status === 'canceling') {
      return current;
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `pollUntilEnded: batch ${batchId} did not end within ${timeoutMs}ms (last status: ${current.processing_status})`,
      );
    }
    await sleep(intervalMs);
  }
}

/** `setTimeout`-based sleep. Exposed for tests that want to stub it. */
export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/* ────────────────────────────────────────────────────────────────────────── */
/*  Result decoding                                                            */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Convert one JSONL row from `messages.batches.results()` into either a
 * `BatchResultEntry` (on `succeeded`) or a dropped-slug entry (on the
 * other terminal types / parse failures).
 *
 * Pure: takes the row + nothing else, returns a typed outcome. Exported
 * so the tests can pin down each branch individually without spinning up
 * a fake SDK.
 */
export function decodeBatchRow(row: {
  custom_id: string;
  result: unknown;
}): { kind: 'ok'; entry: BatchResultEntry } | { kind: 'dropped'; reason: string } {
  const r = row.result as
    | { type: 'succeeded'; message: { content: Array<{ type: string; text?: string }>; usage?: unknown } }
    | { type: 'errored'; error: { message?: string } }
    | { type: 'canceled' }
    | { type: 'expired' }
    | undefined;
  if (!r) return { kind: 'dropped', reason: 'missing result field' };

  if (r.type === 'errored') {
    return { kind: 'dropped', reason: `errored: ${r.error?.message ?? 'unknown'}` };
  }
  if (r.type === 'canceled') {
    return { kind: 'dropped', reason: 'canceled' };
  }
  if (r.type === 'expired') {
    return { kind: 'dropped', reason: 'expired' };
  }
  if (r.type !== 'succeeded') {
    return { kind: 'dropped', reason: `unknown result type: ${(r as { type: string }).type}` };
  }

  const text = (r.message?.content ?? [])
    .map((block) => (block.type === 'text' ? block.text ?? '' : ''))
    .join('')
    .trim();
  if (!text) return { kind: 'dropped', reason: 'empty text in succeeded result' };

  let raw: SuggestTagsRawOutput;
  try {
    raw = JSON.parse(text) as SuggestTagsRawOutput;
  } catch (err) {
    return {
      kind: 'dropped',
      reason: `JSON parse error: ${(err as Error).message}; text head: ${text.slice(0, 120)}`,
    };
  }
  if (!raw || !Array.isArray(raw.tags)) {
    return { kind: 'dropped', reason: 'result is not a SuggestTagsRawOutput object' };
  }

  // Normalize + filter against the taxonomy. We can't `await` here
  // (decodeBatchRow is sync) — so we do the lightweight shape checks
  // inline and let `validateSuggestTagsOutput` finish the job in the
  // outer async wrapper `decodeBatchResults`.
  const filtered: TagSuggestion[] = [];
  const inlineDropped: string[] = [];
  for (const item of raw.tags) {
    if (!isValidDimension(item.dimension)) {
      inlineDropped.push(`${item.slug}:invalid-dimension`);
      continue;
    }
    if (typeof item.slug !== 'string' || !item.slug) {
      inlineDropped.push('<empty slug>');
      continue;
    }
    filtered.push({
      slug: item.slug,
      dimension: item.dimension as Dimension,
      confidence: clampConfidence(item.confidence),
      rationale: String(item.rationale ?? '').slice(0, 280),
    });
  }

  const usage = normalizeBatchUsage(r.message?.usage);

  return {
    kind: 'ok',
    entry: {
      slug: row.custom_id,
      usage,
      // A stub SuggestResult — the real one is filled in by
      // `decodeBatchResults` (which awaits `validateSuggestTagsOutput`).
      result: {
        tags: filtered,
        needsReview: raw.needsReview === true || filtered.some((t) => t.confidence < 0.6),
        dropped: inlineDropped.map((s) => ({ slug: s, reason: 'shape-filter' })),
      },
    },
  };
}

/**
 * Async wrapper around `decodeBatchRow` that resolves the full
 * `SuggestResult` (with closed-vocabulary validation) for succeeded rows.
 */
export async function decodeBatchResults(
  rows: Array<{ custom_id: string; result: unknown }>,
  counts: {
    succeeded: number;
    errored: number;
    canceled: number;
    expired: number;
    processing: number;
  },
  batchId: string,
  _model: string,
): Promise<BatchRunSummary> {
  const succeeded: BatchResultEntry[] = [];
  const dropped: { slug: string; reason: string }[] = [];

  for (const row of rows) {
    const decoded = decodeBatchRow(row);
    if (decoded.kind === 'dropped') {
      dropped.push({ slug: row.custom_id, reason: decoded.reason });
      continue;
    }
    // Re-run the closed-vocabulary filter so the final tags only include
    // slugs that exist in the live taxonomy. The inline pass above only
    // checked shape (dimension is valid, slug is non-empty); the real
    // existence check needs `validateSuggestTagsOutput`.
    const validated = await validateSuggestTagsOutput({
      tags: decoded.entry.result.tags.map((t) => ({
        slug: t.slug,
        dimension: t.dimension,
        confidence: t.confidence,
        rationale: t.rationale,
      })),
      needsReview: decoded.entry.result.needsReview,
    });
    // Merge: keep the inline "shape-filter" drops (so operators can see
    // them) AND any taxonomy-mismatch drops the validator found.
    const combined: BatchResultEntry = {
      slug: decoded.entry.slug,
      usage: decoded.entry.usage,
      result: {
        tags: validated.tags,
        needsReview: validated.needsReview,
        dropped: [...decoded.entry.result.dropped, ...validated.dropped],
      },
    };
    if (combined.result.tags.length === 0) {
      dropped.push({
        slug: decoded.entry.slug,
        reason: 'no tags survived taxonomy validation',
      });
      continue;
    }
    succeeded.push(combined);
  }

  // Suppress the unused-batchId warning by threading it into the log path;
  // we keep it as an explicit input so callers can correlate the returned
  // summary with the stderr line that announced "fetching-results".
  void batchId;

  return { batchId, succeeded, dropped, counts };
}

/** Map the SDK's per-request `usage` shape onto our normalized `LlmUsage`.
 *  Tolerates missing fields (older SDK versions, mocked usage, etc.). */
function normalizeBatchUsage(raw: unknown): LlmUsage {
  const u = (raw ?? {}) as {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
  return {
    inputTokens: typeof u.input_tokens === 'number' ? u.input_tokens : 0,
    outputTokens: typeof u.output_tokens === 'number' ? u.output_tokens : 0,
    cacheWriteTokens: typeof u.cache_creation_input_tokens === 'number' ? u.cache_creation_input_tokens : 0,
    cacheReadTokens: typeof u.cache_read_input_tokens === 'number' ? u.cache_read_input_tokens : 0,
  };
}