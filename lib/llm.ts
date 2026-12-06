import { SUGGEST_TAGS_SCHEMA, type SuggestTagsRawOutput } from './ai-schemas';
import { listTags, validateTagExists, type Tag } from './taxonomy';
import type { Dimension } from './path';
import { ALL_DIMS } from './tag-types';
import type { TagBuckets } from './frontmatter';
import { getProvider, stripModelPrefix } from './llm-provider';
import { childLogger } from './logger';
import { withSpan } from './tracer';
import { recordUsage } from './llm-stats';
import { getRepo } from './repo-store';
import { getSystemPrompt, buildUserPrompt, ACTIVE_PROMPT_VERSION } from './prompts';
import { pickPromptVersion } from './prompts/bucket';
import {
  loadDependencies,
  formatConstraintsForPrompt,
  getHiddenDims,
} from './tag-dependencies';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Error classification                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Coarse-grained error category for any failure inside `suggestTags()`. We
 * normalize everything to one of these so callers (the server layer, the UI)
 * can render a friendly message without re-implementing status-code sniffing.
 *
 * - `rate_limit`       — provider said 429; back off and retry.
 * - `network`          — transport failure (ECONNRESET, ETIMEDOUT, fetch failed).
 * - `auth`             — 401 / 403 — the API key is missing, wrong, or not
 *                        authorized for this model. User must fix config.
 * - `context_too_long` — 413 / `context_length_exceeded` — the prompt blew past
 *                        the model's context window. Not the user's fault.
 * - `invalid_response` — provider returned something we couldn't parse.
 *                        Indicates a structured-outputs bug or a model that
 *                        ignored the JSON schema.
 * - `unknown`          — anything else. Log and surface a generic message.
 */
export type LlmErrorCategory =
  | 'rate_limit'
  | 'network'
  | 'auth'
  | 'context_too_long'
  | 'invalid_response'
  | 'unknown';

/** Dedicated logger for LLM call telemetry. Tagged `module: llm` so a log
 *  filter can isolate LLM chatter from scraper / cache / repo-store logs. */
const llmLog = childLogger('llm');

/**
 * Error thrown by `suggestTags()` with a categorized `category` and the
 * original SDK error preserved in `cause` for debugging/logging. The
 * provider's `structuredCall()` is intentionally NOT allowed to throw its own
 * raw SDK errors here — it lets them bubble up and we classify them in one
 * place so we never miss a status code.
 */
export class LlmError extends Error {
  constructor(
    message: string,
    public readonly category: LlmErrorCategory,
    public readonly cause: unknown,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

/**
 * Map a thrown error from the provider to a `(category, message)` pair. We
 * look at HTTP status first (the Anthropic / OpenAI SDKs both expose
 * `error.status`), then at `error.code` (Node-style network codes), then fall
 * back to string-matching the message for `fetch failed` and the
 * `context_length_exceeded` code that the OpenAI SDK puts on the body.
 */
function classifyProviderError(err: unknown): { category: LlmErrorCategory; message: string } {
  const e = err as {
    status?: number;
    code?: string;
    error?: { code?: string; type?: string };
    message?: string;
  };
  const rawMessage = (e?.message ?? String(err)) as string;
  const status = typeof e?.status === 'number' ? e.status : undefined;
  const code = e?.code ?? e?.error?.code;
  const lowerMsg = rawMessage.toLowerCase();

  if (status === 401 || status === 403) {
    return { category: 'auth', message: `LLM auth failed (${status}): ${rawMessage}` };
  }
  if (status === 429) {
    return { category: 'rate_limit', message: `LLM rate limited: ${rawMessage}` };
  }
  if (status === 413 || code === 'context_length_exceeded' || lowerMsg.includes('context_length_exceeded')) {
    return {
      category: 'context_too_long',
      message: `LLM context too long: ${rawMessage}`,
    };
  }
  if (
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    lowerMsg.includes('fetch failed')
  ) {
    return { category: 'network', message: `LLM network error (${code ?? 'fetch failed'}): ${rawMessage}` };
  }
  return { category: 'unknown', message: `LLM call failed: ${rawMessage}` };
}

/**
 * Repo tagging — the "smart tagger". Vendor-agnostic; the actual LLM call
 * is delegated to an `LlmProvider` (see `lib/llm-provider.ts`).
 *
 * ## Strategy (revised for the M3 "smart tag" milestone)
 *
 * - One model call per repo (or per "AI Suggest" click). No background jobs.
 * - Use `anthropic:claude-haiku-4-5` by default — cheap, fast, and the right tier for
 *   closed-vocabulary classification. Override with the `CURIO_LLM_MODEL` env var
 *   (the legacy `BUB_MODEL` alias is also accepted, kept for compatibility with the
 *   chat-agent branch). The model string may carry a `vendor:` prefix to pick a
 *   provider:
 *     - `anthropic:claude-haiku-4-5`  → AnthropicProvider (default)
 *     - `openai:gpt-4o-mini`           → OpenAiProvider
 * - The provider handles structured outputs (Anthropic's `output_config.format`
 *   or OpenAI's `response_format.json_schema`) and prompt caching (Anthropic
 *   only — OpenAI's caching is automatic and we just don't claim a write).
 * - Feed MORE signals than just README + topics: stars/forks (popularity hint),
 *   license (domain hint), repo title (often encodes domain), pushedAt (activity).
 *   Bigger README window (4000 chars, truncated at last section break).
 * - Include each tag's `description` in the taxonomy prompt so the model can
 *   distinguish "embedding" (vector representation) from "retrieval" (find+rank)
 *   without guessing from the slug alone.
 * - System prompt asks for a 1-2-sentence "understanding" before mapping to
 *   tags; this gives measurably better signal/noise than a flat "pick tags".
 * - Rationale must cite a SPECIFIC signal (line, topic, name); no generic
 *   phrases like "looks like a library".
 * - SDK `maxRetries: 5` (in the provider) handles 429/5xx automatically with
 *   exponential backoff.
 */

export interface TagSuggestion {
  slug: string;
  dimension: Dimension;
  confidence: number;
  rationale: string;
}

export interface SuggestResult {
  tags: TagSuggestion[];
  needsReview: boolean;
  dropped: { slug: string; reason: string }[];
  /** True if the LLM call was skipped (no API key configured). */
  skipped?: boolean;
  /** Why the LLM call was skipped or short-circuited. */
  reason?: 'empty-input' | 'no-provider';
}

/**
 * Inputs to `suggestTags`. All fields beyond the bare minimum are best-effort
 * hints; the model treats missing fields as "no signal here". `repoTitle`,
 * `stars`, `forks`, `license`, `pushedAt` are passed through to the prompt
 * so the model can use them as context (e.g. a popular framework vs a niche
 * one-stop tool).
 */
export interface SuggestInput {
  readme: string;
  topics: string[];
  language: string | null;
  description: string;
  // Optional context (M3): extra signals for "smarter" tagging.
  repoTitle?: string; // e.g. "facebook/react"
  stars?: number;
  forks?: number;
  license?: string | null;
  pushedAt?: string; // ISO 8601
  /**
   * UC-10-03 / IF-11-02 — the repo's currently-applied `shape` slugs. Used to
   * inject dependency constraints (don't-fill / should-fill dims) into the
   * prompt and to drop LLM suggestions that land in a hidden dimension.
   * Empty / omitted → no constraints (v1 backward compatible).
   */
  currentShape?: string[];
}

/**
 * Build a `SuggestInput` directly from a slug's on-disk state.
 *
 * M11-T2: the README input to `suggestTags()` now comes from
 * `<slug>/readme.md` (the full file) rather than the legacy ≤2KB
 * seed carried in the frontmatter — which gives the LLM tagger a
 * much better signal at no extra cost.
 *
 * When `readme.md` is missing (e.g. an old `info.json` that was
 * imported before the M11 split, or a refresh that lost the README
 * because the upstream repo deleted it), we synthesize a minimal
 * "readme-like" string from `info.json`'s `description` + `topics`
 * so the LLM still has SOMETHING to classify and `isEmptyInput()`
 * does not short-circuit to a `reason: 'empty-input'` result. This
 * keeps the smart-tagger useful for repos with no README at all.
 *
 * Reads happen through `getRepo()`, which already lazy-migrates
 * legacy flat MDs into the per-repo directory layout and surfaces
 * `info.json` + `readme.md` consistently. Returns an all-empty
 * `SuggestInput` when the slug does not exist on disk (caller
 * treats that the same as before — no LLM call will be made).
 *
 * Pass `freshMeta` when the caller has just fetched a fresh
 * `RepoMeta` from GitHub but has not yet written it to disk (the
 * `addRepoAction` cold-fetch path is the canonical case: the parallel
 * `fetchRepoMeta` + `fetchRepoReadme` call lands in memory first, and
 * `readme.md` is written in the next step). When `freshMeta` is
 * provided AND the on-disk `readme.md` is missing, we prefer the
 * fresh `meta.readme` over the description+topics fallback — that
 * way a brand-new add still feeds the LLM the full README it just
 * fetched, instead of degrading to the small "no readme" stub.
 *
 * @example
 *   // Re-suggest path (slug already on disk; readme.md may or may not exist):
 *   const input = await buildSuggestInputForSlug('facebook/react');
 *
 *   // Add path (readme.md not yet written; freshly fetched meta in hand):
 *   const input = await buildSuggestInputForSlug('facebook/react', freshMeta);
 */
export async function buildSuggestInputForSlug(
  slug: string,
  freshMeta?: SuggestInput,
): Promise<SuggestInput> {
  const doc = await getRepo(slug);
  if (!doc) {
    return freshMeta
      ? { ...freshMeta, readme: freshMeta.readme ?? '' }
      : {
          readme: '',
          topics: [],
          language: null,
          description: '',
        };
  }
  // Resolve the README in priority order:
  //   1. On-disk `readme.md` (already-written, full content) — preferred
  //      because it matches the rest of the app's view of the repo.
  //   2. `freshMeta.readme` — the just-fetched GitHub payload, used when
  //      the action is in the middle of a write and `readme.md` has not
  //      landed yet (cold-fetch path of `addRepoAction`).
  //   3. `info.json` description + topics — the "no README anywhere"
  //      fallback that keeps `isEmptyInput()` from short-circuiting on
  //      a brand-new add whose parallel `fetchRepoReadme` failed.
  let readme = doc.readme ?? '';
  if (!readme.trim() && freshMeta?.readme && freshMeta.readme.trim()) {
    readme = freshMeta.readme;
  }
  if (!readme.trim()) {
    const parts: string[] = [];
    if (doc.description) parts.push(doc.description);
    if (doc.topics && doc.topics.length > 0) {
      parts.push(`Topics: ${doc.topics.join(', ')}`);
    }
    readme = parts.join('\n\n');
  }
  return {
    readme,
    topics: doc.topics ?? freshMeta?.topics ?? [],
    language: doc.language ?? freshMeta?.language ?? null,
    description: doc.description,
    repoTitle: doc.title,
    stars: doc.stars,
    forks: doc.forks,
    license: doc.license,
    pushedAt: doc.pushedAt,
    // UC-10-03 — the repo's already-applied shape drives the dependency
    // constraints injected into the prompt. On a fresh add the shape is
    // usually empty (no rules applied yet); on re-suggest it reflects the
    // user's current classification.
    currentShape: doc.tags?.shape ?? freshMeta?.currentShape ?? [],
  };
}

const DEFAULT_MODEL = 'anthropic:claude-haiku-4-5';
const RATIONALE_MAX = 280;
const CONFIDENCE_THRESHOLD = 0.6;
// IF-03-05 — README_MAX_CHARS now lives in `lib/llm-text.ts` so the prompt
// builder (`lib/prompts/user.ts`) can read it without pulling in this whole
// module (and the Anthropic / OpenAI SDKs that come with it).
/**
 * Cap on how many tags we render into the prompt. With descriptions, 80 tags
 * weigh in at ~10-15k chars — comfortable under most model context budgets and
 * the model's own "focus" window. When a user piles hundreds of tags into
 * `data/taxonomy.yml`, we sample down to this ceiling so the prompt doesn't
 * blow up. Each dimension is guaranteed at least 1 slot.
 */
const MAX_TAGS_IN_PROMPT = 80;

/* ────────────────────────────────────────────────────────────────────────── */
/*  Observability — minimal per-call telemetry (token + duration + cache)      */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Emit one structured JSON log line per `suggestTags()` call.
 *
 * Backed by `lib/logger.ts` (pino), so:
 *  - output is a single JSON line on stderr — Filebeat / Fluentd /
 *    Datadog Agent parse it without custom grok rules;
 *  - the active trace_id / span_id (set by `withSpan`) are attached
 *    automatically so log lines can be pivoted to traces in ELK / Datadog;
 *  - every string field is scrubbed of credentials via `sanitizeForLog`
 *    (the pino `formatters.log` hook in `lib/logger.ts` handles this).
 *
 * Set `CURIO_LLM_LOG=silent` to suppress (useful in tests / CI). Other
 * log levels stay on; only this LLM-call channel is silenced.
 *
 * We keep the legacy `ts` field name on every record so existing log
 * scrapers that grep for `ts` keep working.
 */
function logLlmCall(record: Record<string, unknown>): void {
  if (process.env.CURIO_LLM_LOG === 'silent') return;
  llmLog.info({ ts: new Date().toISOString(), ...record }, 'llm.call');
}

/**
 * True when every meaningful text signal in the input is blank. Used to
 * short-circuit `suggestTags()` BEFORE we even check for an API key, so we
 * don't waste a request (and 1-3s + a few cents) on a repo with literally
 * nothing to classify — e.g. a manually-imported empty repo, or a scrape
 * that failed after the repo row was already created.
 */
function isEmptyInput(input: SuggestInput): boolean {
  return (
    !input.readme?.trim() &&
    !input.description?.trim() &&
    (!input.topics || input.topics.length === 0) &&
    !input.language?.trim()
  );
}

/**
 * Check whether a provider has the credentials it needs to run a call. We
 * read the env var directly (matching the provider's own check) instead of
 * instantiating the SDK client, so this stays a cheap, side-effect-free
 * predicate that callers can use in hot paths.
 */
function providerHasKey(model: string): boolean {
  const colon = model.indexOf(':');
  const prefix = colon > 0 ? model.slice(0, colon).toLowerCase() : 'anthropic';
  if (prefix === 'anthropic') {
    // The SDK accepts BOTH `ANTHROPIC_API_KEY` (legacy) and
    // `ANTHROPIC_AUTH_TOKEN` (current). Proxies configured by
    // `~/.claude/settings.json` typically use the new name — accept both so
    // users don't have to guess.
    return Boolean(process.env.ANTHROPIC_API_KEY) || Boolean(process.env.ANTHROPIC_AUTH_TOKEN);
  }
  if (prefix === 'openai') return Boolean(process.env.OPENAI_API_KEY);
  // Unknown prefix → behave like "enabled" and let `getProvider` throw on
  // actual use; the calling code surfaces a clear error message.
  return true;
}

/** True when the configured provider has its API key set (or CURIO_LLM_ENABLED is truthy). */
export function isLlmEnabled(): boolean {
  if (process.env.CURIO_LLM_ENABLED === 'false') return false;
  return providerHasKey(process.env.CURIO_LLM_MODEL || DEFAULT_MODEL);
}

/** Re-export the client-safe variant for back-compat. Prefer importing
 *  from `lib/llm-status` directly in client components. */
export { isLlmEnabled as isLlmEnabledServerOnly } from './llm-status';

function getModel(): string {
  // Prefer the new `CURIO_LLM_MODEL`. `BUB_MODEL` is kept as a back-compat
  // alias for the chat-agent branch's `.env`, which still ships that name.
  return (
    process.env.CURIO_LLM_MODEL ||
    process.env.BUB_MODEL ||
    DEFAULT_MODEL
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  README truncation (smart-cut at last section break)                       */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Truncate the README to `max` chars, preferring to end at a section break
 * (`\n##` or `\n\n`) so we don't slice a paragraph mid-sentence. Falls back
 * to a hard cut if the README has no natural break.
 */
// truncateReadme moved to `lib/llm-text.ts` (IF-03-05).

/* ────────────────────────────────────────────────────────────────────────── */
/*  Taxonomy prompt                                                           */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Group tags by dimension and emit a compact, description-rich representation
 * for the model. Each line is `  - slug — name (under parent)` followed by
 * an indented `      desc: <description>` line. This is the key M3 win: the
 * model now sees what each tag MEANS, not just its name.
 *
 * If the total tag count exceeds `MAX_TAGS_IN_PROMPT`, we sample evenly across
 * dimensions: every dimension keeps at least one slot, and the rest of the
 * budget is split by current share. Within a dimension we interval-sample
 * (stable order preserved) so the model sees a representative slice rather
 * than a random handful.
 *
 * Returns `{ text, truncated, originalCount, sampledCount }` so the caller can
 * emit observability when truncation kicked in.
 */
function taxonomyForPrompt(tags: Tag[]): {
  text: string;
  truncated: boolean;
  originalCount: number;
  sampledCount: number;
} {
  const byDim: Record<Dimension, Tag[]> = {
    shape: [],
    modality: [],
    task: [],
    'domain': [],
    industry: [],
  };
  for (const t of tags) byDim[t.dimension].push(t);

  const total = tags.length;
  if (total <= MAX_TAGS_IN_PROMPT) {
    return {
      text: renderTaxonomySections(byDim),
      truncated: false,
      originalCount: total,
      sampledCount: total,
    };
  }

  // Truncate: every dimension gets >= 1 slot; remainder split by current share.
  // We track `remaining` so the per-dim quota can absorb rounding dust and we
  // never under-fill the budget.
  const dims: readonly Dimension[] = ALL_DIMS;
  const nonEmpty = dims.filter((d) => byDim[d].length > 0);
  const nonEmptyTotal = nonEmpty.reduce((acc, d) => acc + byDim[d].length, 0);
  const quotas: Record<Dimension, number> = {
    shape: 0,
    modality: 0,
    task: 0,
    'domain': 0,
    industry: 0,
  };
  let allocated = 0;
  for (const d of nonEmpty) {
    const q = Math.max(1, Math.floor((byDim[d].length / nonEmptyTotal) * MAX_TAGS_IN_PROMPT));
    quotas[d] = q;
    allocated += q;
  }
  // Distribute leftover slots (rounding dust) to the biggest dimensions, one
  // per pass, until we either hit MAX_TAGS_IN_PROMPT or run out of room.
  let leftover = MAX_TAGS_IN_PROMPT - allocated;
  while (leftover > 0) {
    const order = [...nonEmpty].sort(
      (a, b) =>
        byDim[b].length - quotas[b] - (byDim[a].length - quotas[a]) ||
        a.localeCompare(b),
    );
    let progress = false;
    for (const d of order) {
      if (leftover <= 0) break;
      if (quotas[d] >= byDim[d].length) continue;
      quotas[d] += 1;
      leftover -= 1;
      progress = true;
    }
    if (!progress) break; // every dimension already at its actual size
  }

  const sampled: Record<Dimension, Tag[]> = {
    shape: [],
    modality: [],
    task: [],
    'domain': [],
    industry: [],
  };
  let sampledCount = 0;
  for (const d of dims) {
    const list = byDim[d];
    if (list.length === 0) continue;
    const q = quotas[d];
    sampled[d] = q >= list.length ? list : intervalSample(list, q);
    sampledCount += sampled[d].length;
  }

  return {
    text: renderTaxonomySections(sampled),
    truncated: true,
    originalCount: total,
    sampledCount,
  };
}

/**
 * Evenly pick `k` items from `list` preserving order. We use interval sampling
 * (a la down-sampling for plots) rather than `Math.floor(i * n / k)` step
 * indices so the result covers the full range, including the first and last
 * elements when `k >= 2`.
 */
function intervalSample<T>(list: T[], k: number): T[] {
  if (k <= 0) return [];
  if (k >= list.length) return list.slice();
  const out: T[] = [];
  for (let i = 0; i < k; i++) {
    const idx = Math.floor(((i + 0.5) * list.length) / k);
    out.push(list[idx]);
  }
  return out;
}

function renderTaxonomySections(byDim: Record<Dimension, Tag[]>): string {
  const sections = Object.entries(byDim).map(([dim, list]) => {
    if (list.length === 0) return null;
    const lines = list.map((t) => {
      // IF-15-01 步 4: depth derived from path-style slug's `/` count.
      const depth = (t.slug.match(/\//g) ?? []).length;
      const indent = depth > 0 ? '    '.repeat(depth) + '- ' : '  - ';
      const line = `${indent}${t.slug} — ${t.name_i18n.zh ?? t.name_i18n.en ?? t.slug}`;
      const linesOut = [line];
      if (t.description) {
        linesOut.push(`${' '.repeat(indent.length)}desc: ${t.description}`);
      }
      return linesOut.join('\n');
    });
    return `### ${dim}\n${lines.join('\n')}`;
  });
  return sections.filter(Boolean).join('\n\n');
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  System / User prompts                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

/* IF-03-05 — `SYSTEM_PROMPT`, `buildUserPrompt`, `fmtStars`, `fmtRecency`
 * all moved out so the prompt template can be versioned (system.v1.md /
 * system.v2.md) and golden-set-tested without pulling in this whole module
 * (Anthropic / OpenAI SDKs). See:
 *   - `lib/prompts/system.v1.md`        — versioned system prompt
 *   - `lib/prompts/user.ts`             — buildUserPrompt + formatters
 *   - `lib/prompts/index.ts`            — ACTIVE_PROMPT_VERSION + getSystemPrompt()
 *   - `lib/llm-text.ts`                 — README_MAX_CHARS + truncateReadme + fmt*
 */

/* ────────────────────────────────────────────────────────────────────────── */
/*  Public entry                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Ask Claude (or OpenAI, per `CURIO_LLM_MODEL`) to suggest tags for a repo.
 *
 * Returns a `SuggestResult` with:
 * - `tags`: validated suggestions (every entry is in the live taxonomy).
 * - `dropped`: items the LLM emitted that we couldn't accept (not in taxonomy,
 *   invalid dimension, etc.).
 * - `needsReview`: true if any low-confidence suggestion exists.
 * - `skipped`: true if the LLM is disabled (no API key).
 *
 * Short-circuits without calling the API when:
 * - All text signals are empty → `{ skipped: false, reason: 'empty-input' }`
 * - Provider has no key → `{ skipped: true, reason: 'no-provider' }`
 *
 * Throws `LlmError` (categorized: `rate_limit` | `network` | `auth` |
 * `context_too_long` | `invalid_response` | `unknown`) on real failures —
 * the caller maps that to a friendly UI message.
 *
 * @example
 *   // Typical call from `addRepoAction` after scraping:
 *   const result = await suggestTags({
 *     readme: doc.readme,
 *     topics: doc.topics,
 *     language: doc.language,
 *     description: doc.description,
 *     repoTitle: 'facebook/react',
 *     stars: doc.stars,
 *     license: doc.license,
 *   });
 *
 *   if (result.skipped) {
 *     console.log('LLM disabled; user picks tags manually.');
 *   } else {
 *     const confident = result.tags.filter(t => t.confidence >= 0.6);
 *     await upsertRepo({ ...input, tags: pickBuckets(confident) });
 *   }
 */
export async function suggestTags(input: SuggestInput): Promise<SuggestResult> {
  // Trace the entire suggestTags call so all log lines emitted below share
  // a single trace_id — operators can pivot from a request log to all
  // per-attempt events in ELK / Datadog without a join key.
  return withSpan({ name: 'llm.suggestTags' }, async (span) => {
    if (isEmptyInput(input)) {
      logLlmCall({ status: 'skipped', reason: 'empty-input' });
      return {
        tags: [],
        needsReview: true,
        dropped: [],
        skipped: false,
        reason: 'empty-input',
      };
    }
    const model = getModel();
    if (!providerHasKey(model)) {
      logLlmCall({ status: 'skipped', reason: 'no api key' });
      return {
        tags: [],
        needsReview: true,
        dropped: [],
        skipped: true,
        reason: 'no-provider',
      };
    }
    span.setAttribute('llm.model', model);
    const t0 = performance.now();
    const provider = getProvider(model);

    const tags = await listTags();
    const taxonomyResult = taxonomyForPrompt(tags);
    // UC-10-03 — inject dependency constraints derived from the repo's current
    // shape, and compute the hidden dims used to drop violating suggestions.
    const rules = await loadDependencies();
    const shape = input.currentShape ?? [];
    const constraintsText = formatConstraintsForPrompt(rules, shape);
    const hiddenDims = new Set<Dimension>(getHiddenDims(rules, { shape }));
    const userPrompt = buildUserPrompt(input, taxonomyResult.text, constraintsText);

    let usage: {
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
    };
    let text: string;
    try {
      // The provider handles structured outputs + (Anthropic) prompt caching.
      // We pass the JSON Schema as a plain object — Anthropic's SDK accepts it
      // directly, OpenAI's SDK wraps it under `response_format.json_schema`.
      const result = await provider.structuredCall({
        model: stripModelPrefix(model),
        system: getSystemPrompt(pickPromptVersion(input.repoTitle ?? 'unknown')),
        user: userPrompt,
        maxTokens: 1024,
        jsonSchema: SUGGEST_TAGS_SCHEMA as unknown as Record<string, unknown>,
        cacheControl: true,
      });
      text = result.text;
      usage = result.usage;
    } catch (err) {
      const durationMs = Math.round(performance.now() - t0);
      // `provider.structuredCall()` does NOT classify its own errors — it lets
      // the raw SDK error bubble up. We categorize here so the call site only
      // ever sees `LlmError`.
      const { category, message } = classifyProviderError(err);
      span.setAttribute('llm.error_category', category);
      logLlmCall({ model, durationMs, status: 'error', error: message, category });
      throw new LlmError(message, category, err);
    }

    let raw: SuggestTagsRawOutput;
    try {
      const parsed = JSON.parse(stripMarkdownFence(text));
      // Some models ignore `output_config.format` and return a per-dimension
      // object instead of `{tags: [...], needsReview}`. Normalize both shapes
      // so the downstream validation path can stay strict.
      raw = normalizeTagShape(parsed);
    } catch (err) {
      const durationMs = Math.round(performance.now() - t0);
      const msg = `LLM returned invalid JSON despite structured outputs: ${(err as Error).message}\nText: ${text.slice(0, 500)}`;
      logLlmCall({
        model,
        durationMs,
        status: 'error',
        error: msg,
        category: 'invalid_response',
      });
      throw new LlmError(msg, 'invalid_response', err);
    }

    const result = await validateAndNormalize(raw, hiddenDims);
    // IF-11-02 — surface (as warn) any suggestions dropped for violating a
    // dependency hide rule. Zod/enum (DA-7) is the hard gate; this is the
    // dependency-layer bookkeeping the task asks to log.
    const hiddenDropped = result.dropped.filter((d) => d.reason.startsWith('dimension hidden'));
    if (hiddenDropped.length > 0) {
      llmLog.warn(
        { slugs: hiddenDropped.map((d) => d.slug), shape },
        'dropped LLM suggestions violating dependency hide rule',
      );
    }
    logLlmCall({
      model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      durationMs: Math.round(performance.now() - t0),
      status: 'ok',
      ...(taxonomyResult.truncated
        ? {
            taxonomyTruncated: true,
            originalTagCount: taxonomyResult.originalCount,
            sampledTagCount: taxonomyResult.sampledCount,
          }
        : {}),
    });
    // Append this call's tokens to the monthly stats file. Best-effort —
    // `recordUsage` swallows its own errors so telemetry loss never breaks
    // the user's LLM call. We deliberately do NOT record skipped / empty
    // / no-provider calls (no usage was spent on them).
    await recordUsage(model, usage);
    return result;
  });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Validation + enrichment                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Pure prompt assembly — exported for the Batch API wrapper
 * (`lib/llm-batch.ts`) so we don't ship two divergent copies of the user
 * prompt or the taxonomy rendering. Both single-call `suggestTags()` and
 * the batch path funnel through this one function.
 *
 * Returns the same `{ text, truncated, ... }` shape that
 * `taxonomyForPrompt` returns, so a caller can log truncation statistics
 * uniformly across both paths.
 *
 * @internal
 */
export async function buildSuggestPrompt(input: SuggestInput): Promise<{
  system: string;
  user: string;
  taxonomyTruncated: boolean;
  originalTagCount: number;
  sampledTagCount: number;
}> {
  const tags = await listTags();
  const taxonomyResult = taxonomyForPrompt(tags);
  const rules = await loadDependencies();
  const constraintsText = formatConstraintsForPrompt(rules, input.currentShape ?? []);
  return {
    system: getSystemPrompt(pickPromptVersion(input.repoTitle ?? 'unknown')),
    user: buildUserPrompt(input, taxonomyResult.text, constraintsText),
    taxonomyTruncated: taxonomyResult.truncated,
    originalTagCount: taxonomyResult.originalCount,
    sampledTagCount: taxonomyResult.sampledCount,
  };
}

/**
 * Validate and normalize the raw JSON returned by the tagger (single-call
 * or batch path). Exported so the batch wrapper can apply the same
 * closed-vocabulary filter the single-call path uses — without diverging
 * rules across the two surfaces.
 *
 * @internal
 */
export async function validateSuggestTagsOutput(
  raw: SuggestTagsRawOutput,
): Promise<SuggestResult> {
  return validateAndNormalize(raw);
}

async function validateAndNormalize(
  raw: SuggestTagsRawOutput,
  hiddenDims: Set<Dimension> = new Set(),
): Promise<SuggestResult> {
  // 2026-07-25 — bug: 侧边栏中 "AI and framework" 这类标签选不上,
  // 只有 "skill" / "framework" 这种 leaf slug 有效。根因是 LLM 经常
  // 把 displayName 当 slug 写回(prompt 里 taxonomy 既给 slug 又给
  // name_i18n,模型优先记短的);validateTagExists 直接 false 后被
  // 丢到 dropped[],前端连"尝试 Apply"的感觉都没有。
  //
  // 在 DA-7 enum 校验之前加一个 best-effort resolver:
  //   1) 精确 slug → 通过
  //   2) 精确命中 name_i18n(zh|en) → 替换为规范 slug
  //   3) 命中 last segment(裸 slug 没 "/") → 候选唯一时采纳
  // 保守: 多候选模糊时 drop(避免错绑),不会偷偷兜底坏 slug。
  const fallback = await buildSlugFallbackResolver();
  const out: TagSuggestion[] = [];
  const dropped: { slug: string; reason: string }[] = [];

  for (const item of raw.tags) {
    if (!isDimension(item.dimension)) {
      dropped.push({ slug: item.slug, reason: `invalid dimension: ${item.dimension}` });
      continue;
    }
    // IF-11-02 — soft dependency rule: drop a suggestion that lands in a
    // dimension the current shape hides. DA-7 (enum + taxonomy membership)
    // still runs below for everything that survives.
    if (hiddenDims.has(item.dimension)) {
      dropped.push({
        slug: item.slug,
        reason: `dimension hidden by dependency rule: ${item.dimension}`,
      });
      continue;
    }
    const resolved = fallback(item.dimension, item.slug);
    if (resolved == null) {
      dropped.push({ slug: item.slug, reason: 'not in taxonomy' });
      continue;
    }
    if (resolved !== item.slug) {
      // Tag was a displayName-like slug; the resolved canonical slug
      // gets a one-step rationale tweak so the UI doesn't show "I
      // suggested X but applied Y" confusion. Keep the LLM's reasoning
      // as-is — the slug replacement is a normalization, not a re-decision.
      out.push({
        slug: resolved,
        dimension: item.dimension,
        confidence: clamp(item.confidence, 0, 1),
        rationale: String(item.rationale ?? '').slice(0, RATIONALE_MAX),
      });
      continue;
    }
    out.push({
      slug: resolved,
      dimension: item.dimension,
      confidence: clamp(item.confidence, 0, 1),
      rationale: String(item.rationale ?? '').slice(0, RATIONALE_MAX),
    });
  }

  const anyLow = out.some((t) => t.confidence < CONFIDENCE_THRESHOLD);
  return {
    tags: out,
    needsReview: raw.needsReview === true || anyLow,
    dropped,
  };
}

/**
 * Build a `(dim, slug) → canonical-slug-or-null` resolver that catches
 * the LLM's "I wrote the displayName back" failure mode (see the bug
 * note on `validateAndNormalize`). The returned slug is guaranteed to
 * exist in the merged taxonomy for the given dim — the downstream
 * `validateTagExists` check then becomes a no-op for resolved slugs.
 *
 * Conservative ambiguity handling: every match candidate set is required
 * to be a single tag in the dim; ambiguous candidates yield `null`
 * (which falls through to the standard "not in taxonomy" drop).
 */
async function buildSlugFallbackResolver(): Promise<
  (dimension: Dimension, slug: string) => string | null
> {
  const tags = await listTags();
  const bySlug = new Map<string, Tag>();
  const byNameZh = new Map<string, Tag[]>();
  const byNameEn = new Map<string, Tag[]>();
  const byLastSegment = new Map<string, Tag[]>();
  for (const t of tags) {
    const slugKey = `${t.dimension}:${t.slug}`;
    bySlug.set(slugKey, t);
    const zh = (t.name_i18n.zh ?? '').toLowerCase();
    if (zh) {
      const arr = byNameZh.get(zh) ?? [];
      arr.push(t);
      byNameZh.set(zh, arr);
    }
    const en = (t.name_i18n.en ?? '').toLowerCase();
    if (en) {
      const arr = byNameEn.get(en) ?? [];
      arr.push(t);
      byNameEn.set(en, arr);
    }
    const segments = t.slug.split('/');
    const leaf = segments[segments.length - 1].toLowerCase();
    if (leaf) {
      const arr = byLastSegment.get(leaf) ?? [];
      arr.push(t);
      byLastSegment.set(leaf, arr);
    }
  }
  return (dimension, slug) => {
    if (!slug) return null;
    // 1) Exact slug hit.
    if (bySlug.has(`${dimension}:${slug}`)) return slug;
    const lower = slug.toLowerCase();
    // 2) Exact displayName hit, scoped to the same dim.
    {
      const arr = byNameZh.get(lower) ?? [];
      const hit = arr.find((t) => t.dimension === dimension);
      if (hit) return hit.slug;
    }
    {
      const arr = byNameEn.get(lower) ?? [];
      const hit = arr.find((t) => t.dimension === dimension);
      if (hit) return hit.slug;
    }
    // 3) Last-segment match — only for plain (no `/`) inputs to avoid
    // amguity with already-correct path slugs; only adopt on a
    // unique slug in the requested dim.
    if (!slug.includes('/')) {
      const arr = byLastSegment.get(lower) ?? [];
      const hits = arr.filter((t) => t.dimension === dimension);
      if (hits.length === 1) return hits[0].slug;
    }
    return null;
  };
}

/**
 * Strip a leading/trailing markdown ```json ... ``` fence from LLM
 * output. Some models (notably MiniMax-M3 via the minimaxi proxy)
 * ignore the `response_format: { type: 'json_object' }` request and wrap
 * the JSON in a code fence anyway. The fence is a presentation
 * artifact — strip it before JSON.parse so the same parsing path works
 * for both styles.
 */
function stripMarkdownFence(text: string): string {
  // Match ```json\n...\n``` or ```\n...\n``` (case-insensitive on the
  // language tag). Captures just the inner content.
  const fenced = text.match(/^```(?:json)?\s*\n([\s\S]*?)\n```\s*$/i);
  if (fenced) return fenced[1].trim();
  // Single-line ```json { ... } ``` — less common but seen in tests.
  const inlineFenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (inlineFenced) return inlineFenced[1].trim();
  return text.trim();
}

/**
 * Normalize the raw LLM response into `SuggestTagsRawOutput`. Handles two
 * shapes we've seen in the wild:
 *   1. The expected: `{ "tags": [{slug, dimension, ...}, ...], "needsReview": bool }`
 *   2. A per-dimension object some models default to:
 *        `{ "shape": {slug, confidence, rationale}, "modality": {...}, ... }`
 *   In case 2, we flatten into the expected shape and default
 *   `needsReview` to true (ambiguous / non-conformant output).
 */
function normalizeTagShape(parsed: unknown): SuggestTagsRawOutput {
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;

    // Case 1 — already in the expected shape.
    if (Array.isArray(obj.tags) && typeof obj.needsReview === 'boolean') {
      return obj as unknown as SuggestTagsRawOutput;
    }

    // Case 2 — per-dimension keys. Each value should have
    // `{slug, confidence, rationale}` (sometimes wrapped in arrays).
    const tags: Array<{ slug: string; dimension: string; confidence: number; rationale: string }> = [];
    for (const dim of ALL_DIMS) {
      const entry = obj[dim];
      if (!entry) continue;
      const items = Array.isArray(entry) ? entry : [entry];
      for (const item of items) {
        if (item && typeof item === 'object' && typeof (item as { slug?: unknown }).slug === 'string') {
          const it = item as { slug: string; confidence?: number; rationale?: string };
          tags.push({
            slug: it.slug,
            dimension: dim,
            confidence: typeof it.confidence === 'number' ? it.confidence : 0.5,
            rationale: typeof it.rationale === 'string' ? it.rationale : '',
          });
        }
      }
    }
    if (tags.length > 0) {
      return { tags, needsReview: true };
    }
  }
  // Fall through: let downstream Zod validation surface the real error
  // (it has better error messages than we could produce here).
  return parsed as SuggestTagsRawOutput;
}

function isDimension(d: string): d is Dimension {
  return (ALL_DIMS as readonly string[]).includes(d);
}

/** Exported so the batch wrapper can apply the same per-item filter the
 *  single-call `suggestTags()` does. */
export function isValidDimension(d: string): d is Dimension {
  return isDimension(d);
}

/** Clamp `n` into `[min, max]`. NaN → `min`. Pure. */
export function clampConfidence(n: number, min = 0, max = 1): number {
  if (Number.isNaN(n)) return min;
  return Math.max(min, Math.min(n, max));
}

// `clamp` is kept as a thin alias for callers that already imported it
// historically; the body just delegates to `clampConfidence` so there's
// one source of truth.
const clamp = clampConfidence;

/* ────────────────────────────────────────────────────────────────────────── */
/*  Enrichment (used by Server Actions to give the UI tag name + description)  */
/* ────────────────────────────────────────────────────────────────────────── */

export interface EnrichedTagSuggestion extends TagSuggestion {
  name: string;
  description: string;
}

/**
 * Take the raw `TagSuggestion[]` from `suggestTags` and join each entry
 * against the live taxonomy so the UI can render `name` (e.g. "库") and
 * `description` (e.g. "可被集成/调用的代码库") without doing a second pass.
 * Entries whose slug is no longer in the taxonomy are dropped here too.
 */
export async function enrichSuggestions(
  raw: TagSuggestion[],
): Promise<EnrichedTagSuggestion[]> {
  if (raw.length === 0) return [];
  const tags = await listTags();
  const byKey = new Map<string, Tag>();
  for (const t of tags) byKey.set(`${t.dimension}:${t.slug}`, t);
  const out: EnrichedTagSuggestion[] = [];
  for (const r of raw) {
    const meta = byKey.get(`${r.dimension}:${r.slug}`);
    if (!meta) continue;
    out.push({
      ...r,
      // IF-15-01 polish 步 3: tag.name shim gone; surface `name_i18n.zh`
      // for LLM prompts (the prompt is zh-locale anyway).
      name: meta.name_i18n.zh ?? meta.name_i18n.en ?? meta.slug,
      description: meta.description ?? '',
    });
  }
  return out;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  IF-04-12 — applyLlmTop1() (UC-04-08 backend)                              */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * IF-04-12 / UC-04-08 — Given the LLM's `SuggestResult` and the repo's
 * current `TagBuckets`, return a merged `TagBuckets` where, **only for
 * dimensions the user has NOT already filled**, the highest-confidence
 * LLM suggestion per dim is applied.
 *
 * Rules (see `docs/tasks.md §IF-04-12` + `§UC-04-08`):
 *
 * 1. **Top-1 per dim.** For each dim, take the `TagSuggestion` with the
 *    highest `confidence`. Break ties by tag slug order (deterministic).
 * 2. **Confidence > 0.** A suggestion with `confidence ≤ 0` is treated
 *    as "the model abstained" and is dropped (the user shouldn't see
 *    a zero-confidence tag silently fill in).
 * 3. **Human-wins.** For any dim where `currentTags` is non-empty, the
 *    LLM suggestion is NOT applied. The user's existing picks are
 *    preserved verbatim.
 * 4. **Hide-dim redaction.** Suggestions landing in a `hiddenDim` (per
 *    the dependency-rule output of `getHiddenDims`) are dropped before
 *    the top-1 selection so we don't accidentally apply a tag in a
 *    dim that UC-10 says is impossible.
 *
 * Returns the merged `TagBuckets`; the caller is responsible for
 * writing it back to disk (`patchRepo({ tags })`).
 *
 * Pure function — no fs, no LLM. Safe to unit-test.
 *
 * @example
 *   const result = await suggestTags(input);
 *   const next = applyLlmTop1(result, currentBuckets, {
 *     hiddenDims: new Set(['modality']), // shape=lib was set
 *   });
 *   if (bucketsChanged(next, currentBuckets)) {
 *     await patchRepo(slug, { tags: next });
 *   }
 */
export function applyLlmTop1(
  result: SuggestResult,
  currentTags: TagBuckets,
  options: { hiddenDims?: ReadonlySet<Dimension> } = {},
): TagBuckets {
  const hiddenDims = options.hiddenDims ?? new Set<Dimension>();
  // Pick top-1 per dim from the suggestion list. Empty / filtered list
  // → "no suggestion" for that dim.
  const top1ByDim: Partial<Record<Dimension, TagSuggestion>> = {};
  for (const s of result.tags ?? []) {
    if (s.confidence <= 0) continue;
    if (hiddenDims.has(s.dimension)) continue;
    const have = top1ByDim[s.dimension];
    if (!have || s.confidence > have.confidence) {
      top1ByDim[s.dimension] = s;
    } else if (
      have && s.confidence === have.confidence && s.slug.localeCompare(have.slug) < 0
    ) {
      // Deterministic tie-break: lexicographically smaller slug wins.
      top1ByDim[s.dimension] = s;
    }
  }

  // Build the merged buckets dimension-by-dimension. The user's picks
  // (if any) are preserved; we only add the LLM's top-1 to EMPTY dims.
  const dims: readonly Dimension[] = ALL_DIMS;
  const next: TagBuckets = {
    shape: [...(currentTags.shape ?? [])],
    modality: [...(currentTags.modality ?? [])],
    task: [...(currentTags.task ?? [])],
    'domain': [...(currentTags['domain'] ?? [])],
    industry: [...(currentTags.industry ?? [])],
  };
  for (const dim of dims) {
    const userSlugs = next[dim];
    if (userSlugs.length > 0) continue; // human-wins
    const top1 = top1ByDim[dim];
    if (!top1) continue;
    next[dim] = [top1.slug];
  }
  return next;
}

/**
 * Convenience predicate: did `applyLlmTop1` actually add anything?
 * Callers use this to skip the `patchRepo` round-trip when the result
 * is identical to the current state (no write = no FS event = no
 * redundant router.refresh).
 */
export function llmTop1Changed(
  before: TagBuckets,
  after: TagBuckets,
): boolean {
  const dims: readonly Dimension[] = ALL_DIMS;
  for (const dim of dims) {
    const a = before[dim] ?? [];
    const b = after[dim] ?? [];
    if (a.length !== b.length) return true;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true;
  }
  return false;
}
