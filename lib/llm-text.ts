/**
 * IF-03-05 — Text-formatting utilities shared between the prompt builder
 * (`lib/prompts/user.ts`) and the live LLM call site (`lib/llm.ts`).
 *
 * Pulled out so the prompt template can be authored + golden-set-tested
 * without pulling in the full `lib/llm.ts` (which transitively imports
 * Anthropic / OpenAI SDKs).
 */
export const README_MAX_CHARS = 4000;

/**
 * Truncate a README at a graceful boundary — prefer section breaks
 * (`## `), then paragraph breaks, then a hard cut. We only cut at the
 * 50% mark or later so the model still sees a meaningful window.
 */
export function truncateReadme(readme: string, max: number): string {
  if (readme.length <= max) return readme;
  const window = readme.slice(0, max);
  const sectionBreak = window.lastIndexOf('\n## ');
  if (sectionBreak > max * 0.5) return window.slice(0, sectionBreak);
  const paragraphBreak = window.lastIndexOf('\n\n');
  if (paragraphBreak > max * 0.5) return window.slice(0, paragraphBreak);
  return window;
}

export function fmtStars(n: number | undefined): string {
  if (typeof n !== 'number') return '';
  if (n >= 10000) return `${Math.round(n / 1000)}k stars (very popular)`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k stars (popular)`;
  if (n > 0) return `${n} stars`;
  return '';
}

export function fmtRecency(iso: string | undefined | null): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const days = Math.floor((Date.now() - t) / (24 * 60 * 60 * 1000));
  const d = new Date(t).toISOString().slice(0, 10);
  if (days < 30) return `${d} (actively maintained, ${days}d ago)`;
  if (days < 365) return `${d} (${Math.round(days / 30)}mo ago)`;
  return `${d} (${Math.round(days / 365)}y ago — possibly stale)`;
}