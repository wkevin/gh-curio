/**
 * IF-03-05 — Taxonomy renderer extracted from `lib/llm.ts:taxonomyForPrompt`
 * (kept private there) so the prompt builder + eval script can use it
 * without importing the whole Anthropic SDK.
 */
import { listTags } from '@/lib/taxonomy';
import type { Tag } from '@/lib/taxonomy';

export const MAX_TAGS_IN_PROMPT = 80;

export interface TaxonomyPromptResult {
  text: string;
  truncated: boolean;
  originalCount: number;
  sampledCount: number;
}

/**
 * Group tags by dimension and emit a compact, description-rich representation
 * for the model. Each line is `  - slug — name (under parent)` followed by
 * an indented `      desc: <description>` line.
 *
 * If the total tag count exceeds `MAX_TAGS_IN_PROMPT`, sample evenly across
 * dimensions: every dimension keeps at least one slot, and the rest of the
 * budget is split by current share. Within a dimension we interval-sample
 * (stable order preserved).
 */
export async function taxonomyForPrompt(
  tagsInput?: Tag[],
): Promise<TaxonomyPromptResult> {
  const tags = tagsInput ?? (await listTags());
  const sections: string[] = [];
  const byDim: Record<string, Tag[]> = {};
  for (const t of tags) {
    if (!byDim[t.dimension]) byDim[t.dimension] = [];
    byDim[t.dimension].push(t);
  }
  const dims = Object.keys(byDim);
  const total = tags.length;
  const sampledTotal = Math.min(total, MAX_TAGS_IN_PROMPT);
  const truncated = total > MAX_TAGS_IN_PROMPT;

  let allocated = 0;
  const linesPerDim: Record<string, Tag[]> = {};
  for (const dim of dims) {
    const share = byDim[dim].length / total;
    const q = Math.max(1, Math.floor(share * sampledTotal));
    const capped = Math.min(q, byDim[dim].length);
    linesPerDim[dim] = intervalSample(byDim[dim], capped);
    allocated += capped;
  }
  let leftover = sampledTotal - allocated;
  for (const dim of dims) {
    if (leftover <= 0) break;
    const room = byDim[dim].length - linesPerDim[dim].length;
    if (room <= 0) continue;
    const extra = Math.min(room, leftover);
    linesPerDim[dim] = linesPerDim[dim].concat(
      byDim[dim].slice(linesPerDim[dim].length, linesPerDim[dim].length + extra),
    );
    leftover -= extra;
  }

  let sampledCount = 0;
  for (const dim of dims) {
    const list = linesPerDim[dim];
    if (!list || list.length === 0) continue;
    sampledCount += list.length;
    const lines: string[] = [`### ${dim}`];
    for (const t of list) {
      // IF-15-01 步 4: hierarchy is encoded in slug — the `under parent`
      // clause is redundant. Path-style slugs (`ocr/scene-text`) already
      // convey the parent via the first segment.
      lines.push(`  - ${t.slug} — ${t.name_i18n?.zh ?? t.slug}`);
      if (t.description) {
        lines.push(`      desc: ${t.description}`);
      }
    }
    sections.push(lines.join('\n'));
  }

  return {
    text: sections.join('\n\n'),
    truncated,
    originalCount: total,
    sampledCount,
  };
}

function intervalSample<T>(arr: T[], n: number): T[] {
  if (n >= arr.length) return arr.slice();
  if (n <= 1) return [arr[0]];
  const step = (arr.length - 1) / (n - 1);
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(arr[Math.round(i * step)]);
  return out;
}