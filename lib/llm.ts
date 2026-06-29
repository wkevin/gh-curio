import Anthropic from '@anthropic-ai/sdk';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { SUGGEST_TAGS_SCHEMA, type SuggestTagsRawOutput } from './ai-schemas';
import { listTags, validateTagExists, type Tag } from './taxonomy';
import type { Dimension } from './path';

/**
 * Anthropic Claude wrapper for repo tagging.
 *
 * Strategy:
 * - One model call per repo (or per "AI Suggest" click). No background jobs.
 * - Use `claude-haiku-4-5` by default — cheap, fast, and the right tier for closed-vocabulary
 *   classification. Override with the `GALLAY_LLM_MODEL` env var.
 * - Force structured output via `output_config.format` so we never need to
 *   retry-on-parse-fail. The schema enforces enum-closed dimension; the slug
 *   is checked client-side against the live taxonomy.
 * - Enable prompt cache on the system prompt (taxonomy is the stable prefix);
 *   cache reads cost 0.10x input. Saves ~$0.001 per call after the first.
 * - SDK `maxRetries: 5` handles 429/5xx automatically with exponential backoff.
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
}

export interface SuggestInput {
  readme: string;
  topics: string[];
  language: string | null;
  description: string;
}

const DEFAULT_MODEL = 'claude-haiku-4-5';
const RATIONALE_MAX = 280;
const CONFIDENCE_THRESHOLD = 0.6;

let client: Anthropic | null = null;

function getClient(): Anthropic | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  if (!client) {
    // Anthropic SDK on Node uses `node-fetch` which doesn't read HTTPS_PROXY.
    // But Node 18+ globalThis.fetch is undici, which ignores `agent` and only
    // accepts `dispatcher`. The safest approach: route ALL fetches through
    // undici with a ProxyAgent dispatcher — works for both code paths.
    const proxyUrl = pickProxyUrl();
    const opts: ConstructorParameters<typeof Anthropic>[0] = {
      apiKey,
      maxRetries: 5,
    };
    if (proxyUrl) {
      const dispatcher = new ProxyAgent({ uri: proxyUrl });
      // The Anthropic SDK's `Fetch` type is a bit stricter than undici's.
      // Cast through `unknown` so the two slightly different RequestInfo
      // shapes (Request.duplex property) don't cause a type error.
      opts.fetch = ((
        url: Parameters<typeof undiciFetch>[0],
        init: Parameters<typeof undiciFetch>[1] = {},
      ) =>
        undiciFetch(url, { ...(init as object), dispatcher } as never)) as unknown as typeof opts.fetch;
    }
    client = new Anthropic(opts);
  }
  return client;
}

function pickProxyUrl(): string | null {
  return (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    null
  );
}

/** True when ANTHROPIC_API_KEY is set (or GALLAY_LLM_ENABLED is truthy). */
export function isLlmEnabled(): boolean {
  if (process.env.GALLAY_LLM_ENABLED === 'false') return false;
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/** Re-export the client-safe variant for back-compat. Prefer importing
 *  from `lib/llm-status` directly in client components. */
export { isLlmEnabled as isLlmEnabledServerOnly } from './llm-status';

function getModel(): string {
  return process.env.GALLAY_LLM_MODEL || DEFAULT_MODEL;
}

/** Build a compact representation of the taxonomy for the prompt. */
function taxonomyForPrompt(tags: Tag[]): string {
  // Group by dimension so the model can see one dimension at a time.
  const byDim: Record<Dimension, Tag[]> = {
    shape: [],
    modality: [],
    task: [],
    'domain-app': [],
  };
  for (const t of tags) byDim[t.dimension].push(t);
  const sections = Object.entries(byDim).map(([dim, list]) => {
    if (list.length === 0) return null;
    const lines = list.map((t) => {
      const indent = t.parent ? '  ' : '- ';
      return `${indent}${t.slug} — ${t.name}${t.parent ? ` (under ${t.parent})` : ''}`;
    });
    return `### ${dim}\n${lines.join('\n')}`;
  });
  return sections.filter(Boolean).join('\n\n');
}

const SYSTEM_PROMPT = `You are a tagger for a personal knowledge base of GitHub repositories.
Your task: given a repo's README, topics, language and description, pick tags from the PROVIDED taxonomy only.
Rules:
- Never invent slugs. If nothing fits, return tags with the most relevant existing slugs and a low confidence.
- Use the dimension declared in the taxonomy for each slug; do not guess.
- confidence in [0,1]: 1.0 = obvious, 0.6 = plausible, < 0.6 = speculative.
- rationale: one short sentence (< 280 chars) citing the README signal you used.
- needsReview=true if any confidence < 0.6 OR the README is too vague to tag confidently.`;

/**
 * Ask Claude to suggest tags for a repo.
 *
 * Returns a `SuggestResult` with:
 * - `tags`: validated suggestions (every entry is in the live taxonomy).
 * - `dropped`: items the LLM emitted that we couldn't accept.
 * - `needsReview`: true if any low-confidence suggestion exists.
 * - `skipped`: true if the LLM is disabled (no API key).
 */
export async function suggestTags(input: SuggestInput): Promise<SuggestResult> {
  const llm = getClient();
  if (!llm) {
    return { tags: [], needsReview: true, dropped: [], skipped: true };
  }

  const tags = await listTags();
  const taxonomyText = taxonomyForPrompt(tags);

  const userPrompt = `Repository metadata:

- Description: ${input.description || '(none)'}
- Topics: ${input.topics.length > 0 ? input.topics.join(', ') : '(none)'}
- Language: ${input.language ?? 'unknown'}

README (truncated to first 2000 chars):
"""
${(input.readme || '').slice(0, 2000)}
"""

Taxonomy (closed vocabulary — pick by exact slug):
${taxonomyText}

Return JSON per the schema.`;

  // Cast the whole params object to any because the SDK's TypeScript types
  // for `output_config.format` and `cache_control` on system blocks haven't
  // caught up with the runtime; the API accepts both as-is.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await llm.messages.create({
    model: getModel(),
    max_tokens: 1024,
    system: [
      {
        type: 'text',
        text: SYSTEM_PROMPT,
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: [{ role: 'user', content: userPrompt }],
    output_config: { format: SUGGEST_TAGS_SCHEMA },
  } as any);

  // Parse the structured output
  const text = res.content
    .map((block) => ('text' in block ? block.text : ''))
    .join('')
    .trim();
  let raw: SuggestTagsRawOutput;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(
      `LLM returned invalid JSON despite structured outputs: ${(err as Error).message}\nText: ${text.slice(0, 500)}`,
    );
  }

  return validateAndNormalize(raw);
}

/** Filter raw LLM output against the live taxonomy. */
async function validateAndNormalize(raw: SuggestTagsRawOutput): Promise<SuggestResult> {
  const out: TagSuggestion[] = [];
  const dropped: { slug: string; reason: string }[] = [];

  for (const item of raw.tags) {
    if (!isDimension(item.dimension)) {
      dropped.push({ slug: item.slug, reason: `invalid dimension: ${item.dimension}` });
      continue;
    }
    const exists = await validateTagExists(item.dimension, item.slug);
    if (!exists) {
      dropped.push({ slug: item.slug, reason: 'not in taxonomy' });
      continue;
    }
    out.push({
      slug: item.slug,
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

function isDimension(d: string): d is Dimension {
  return d === 'shape' || d === 'modality' || d === 'task' || d === 'domain-app';
}

function clamp(n: number, min: number, max: number): number {
  if (Number.isNaN(n)) return min;
  return Math.max(min, Math.min(max, n));
}
