/**
 * IF-03-05 — User prompt builder, extracted from `lib/llm.ts:584`.
 *
 * The output schema and "do not wrap in fences" rules are duplicated in
 * `lib/ai-schemas.ts` (the JSON Schema that runs server-side validation). Keep
 * them in sync if you change either side.
 */
import { truncateReadme, README_MAX_CHARS, fmtStars, fmtRecency } from '@/lib/llm-text';
import type { SuggestInput } from '@/lib/llm';

export function buildUserPrompt(
  input: SuggestInput,
  taxonomyText: string,
  constraintsText?: string | null,
): string {
  const lines: string[] = [];
  lines.push('## Repository metadata');
  if (input.repoTitle) lines.push(`- Name: ${input.repoTitle}`);
  lines.push(`- Description: ${input.description || '(none)'}`);
  lines.push(`- Language: ${input.language ?? 'unknown'}`);
  if (input.license) lines.push(`- License: ${input.license}`);
  const popularity = fmtStars(input.stars);
  if (popularity) lines.push(`- Popularity: ${popularity}`);
  const recency = fmtRecency(input.pushedAt);
  if (recency) lines.push(`- Last push: ${recency}`);
  if (input.topics.length > 0) {
    lines.push(`- Topics (${input.topics.length}): ${input.topics.slice(0, 20).join(', ')}`);
  } else {
    lines.push('- Topics: (none)');
  }

  lines.push('');
  lines.push(`## README (smart-truncated to first ${String(README_MAX_CHARS)} chars)`);
  const readme = truncateReadme(input.readme || '', README_MAX_CHARS);
  lines.push('"""');
  lines.push(readme);
  lines.push('"""');

  lines.push('');
  lines.push('## Taxonomy (closed vocabulary — pick by exact slug)');
  lines.push(taxonomyText);

  // UC-10-03 / IF-11-02 — dimension dependency constraints, injected only when
  // the repo's shape triggers a hide/require rule. Placed after the taxonomy
  // so the model reads "here's the vocabulary; here's what NOT to fill".
  if (constraintsText) {
    lines.push('');
    lines.push(constraintsText);
  }

  lines.push('');
  lines.push('## Output (CRITICAL — follow exactly)');
  lines.push('Return a SINGLE JSON object with this exact shape:');
  lines.push('{');
  lines.push('  "tags": [');
  lines.push(
    '    { "slug": "<tag-slug>", "dimension": "shape|modality|task|domain|industry", "confidence": 0.0–1.0, "rationale": "<≤280 chars citing a SPECIFIC signal>" },',
  );
  lines.push('    ...');
  lines.push('  ],');
  lines.push('  "needsReview": true|false');
  lines.push('}');
  lines.push('Do NOT return a per-dimension object (e.g. {"shape": {...}, "modality": {...}}).');
  lines.push('Do NOT wrap in ```json``` fences — return raw JSON only.');
  lines.push('One JSON object, no prose before or after.');

  return lines.join('\n');
}