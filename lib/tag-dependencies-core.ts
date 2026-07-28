/**
 * Tag-dimension dependency rules — **client-safe core** (no Node imports).
 *
 * The pure evaluators here have zero dependencies on `lib/taxonomy` /
 * `proper-lockfile` / `node:fs` so they can be bundled into the browser
 * without dragging in Node modules. The server-only `loadDependencies()`
 * lives in `lib/tag-dependencies.ts` (which dynamically imports this file
 * and `lib/taxonomy`).
 *
 * See `lib/tag-dependencies.ts` for the full design context (DA-16 / UC-10).
 */
import type { Dimension } from './tag-types';
import type { TagBuckets } from './frontmatter';

/** Inline duplicate of `taxonomy-schema.DIMENSION_IDS` so this module
 *  doesn't pull the schema (and its eventual `taxonomy` chain) into the
 *  client bundle. The two lists MUST stay in sync — `taxonomy-schema`
 *  re-exports `ALL_DIMS` from `tag-types`, and that's the single source
 *  of truth. */
export const DIMENSION_IDS: readonly Dimension[] = [
  'shape',
  'modality',
  'task',
  'domain',
  'industry',
] as const;

/**
 * Re-declared here (instead of imported from `taxonomy-schema`) for the
 * same client-safety reason: importing the type is fine, but importing
 * from `./taxonomy-schema` also re-resolves the schema's runtime
 * exports (LOCALES, validators, etc.) into the client graph.
 *
 * Shape MUST match `taxonomy-schema.DependencyRuleSchema` — both are kept
 * in sync by the `tag-dependencies.test.ts` loader round-trip test.
 */
export type DependencyWhen = {
  dim: Dimension;
  op: 'in' | 'eq';
  values?: string[];
  value?: string;
};
export type DependencyRule = {
  when: DependencyWhen;
  hide?: Dimension[];
  require?: Dimension[];
  /**
   * UC-14-06 优化升级 (2026-07-28): `enabled: false` 让该规则处于「可选用」
   * 状态 —— 不会被 `evaluateDependencies` 计入。`data/taxonomy.yml` 里
   * 注释掉的 `shape ∈ {app, cli} → require: [industry]` 之类行业特定规则
   * 用此字段表达「默认不启用,用户可手动改 enabled: true」。
   */
  enabled?: boolean;
};

/**
 * Does a rule's `when` predicate match the slugs applied in that dimension?
 *
 * @param appliedSlugs the repo's slugs in `rule.when.dim` (may be empty).
 */
export function whenMatches(rule: DependencyRule, appliedSlugs: readonly string[]): boolean {
  const { op, values, value } = rule.when;
  if (op === 'eq') {
    return value != null && appliedSlugs.includes(value);
  }
  // op === 'in' → any overlap between applied slugs and the rule's value set.
  if (!values || values.length === 0) return false;
  const set = new Set(values);
  return appliedSlugs.some((s) => set.has(s));
}

/**
 * Given the full rule set and the slugs applied per dimension, return the
 * union of all dims to hide and all dims to require.
 */
export function evaluateDependencies(
  rules: readonly DependencyRule[],
  selectedByDim: Partial<Record<Dimension, readonly string[]>>,
): { hiddenDims: Dimension[]; requiredDims: Dimension[] } {
  const hidden = new Set<Dimension>();
  const required = new Set<Dimension>();
  for (const rule of rules) {
    // UC-14-06 优化升级: `enabled: false` 跳过该规则(可选用)
    if (rule.enabled === false) continue;
    const applied = selectedByDim[rule.when.dim] ?? [];
    if (!whenMatches(rule, applied)) continue;
    for (const d of rule.hide ?? []) hidden.add(d);
    for (const d of rule.require ?? []) required.add(d);
  }
  // A dim that is both hidden and required by different rules: hide wins for
  // UI purposes (don't show an editor for something we also say is required —
  // that's a contradictory config; hiding is the safer, quieter default).
  for (const d of hidden) required.delete(d);
  return {
    hiddenDims: DIMENSION_IDS.filter((d) => hidden.has(d)),
    requiredDims: DIMENSION_IDS.filter((d) => required.has(d)),
  };
}

/** The dims that should stay visible given the current selection. */
export function getVisibleDims(
  rules: readonly DependencyRule[],
  selectedByDim: Partial<Record<Dimension, readonly string[]>>,
): Dimension[] {
  const { hiddenDims } = evaluateDependencies(rules, selectedByDim);
  const hidden = new Set(hiddenDims);
  return DIMENSION_IDS.filter((d) => !hidden.has(d));
}

/** The dims that are hidden (not applicable) given the current selection. */
export function getHiddenDims(
  rules: readonly DependencyRule[],
  selectedByDim: Partial<Record<Dimension, readonly string[]>>,
): Dimension[] {
  return evaluateDependencies(rules, selectedByDim).hiddenDims;
}

/** The dims that are required (expected) given the current selection. */
export function getRequiredDims(
  rules: readonly DependencyRule[],
  selectedByDim: Partial<Record<Dimension, readonly string[]>>,
): Dimension[] {
  return evaluateDependencies(rules, selectedByDim).requiredDims;
}

/**
 * Is a full tag combination legal against the rules? A combination is illegal
 * when either:
 *   - a hidden dim carries any slug (a value in a dim the rules say is N/A), or
 *   - a required dim is empty (a missing value the rules say is expected).
 *
 * Used by the filter UI to distinguish "no data" from "illegal combination"
 * when a `shape=… + modality=…` query returns nothing. Soft: this reports,
 * it does not block writes.
 */
export function isLegalCombination(
  rules: readonly DependencyRule[],
  buckets: Partial<Record<Dimension, readonly string[]>>,
): boolean {
  const { hiddenDims, requiredDims } = evaluateDependencies(rules, buckets);
  for (const d of hiddenDims) {
    if ((buckets[d] ?? []).length > 0) return false;
  }
  for (const d of requiredDims) {
    if ((buckets[d] ?? []).length === 0) return false;
  }
  return true;
}

/**
 * Convenience for callers that hold a `TagBuckets`: coerce it into the
 * `selectedByDim` shape.
 */
export function bucketsToSelected(
  buckets: TagBuckets,
): Partial<Record<Dimension, readonly string[]>> {
  return {
    shape: buckets.shape ?? [],
    modality: buckets.modality ?? [],
    task: buckets.task ?? [],
    domain: buckets.domain ?? [],
    industry: buckets.industry ?? [],
  };
}

/**
 * Render a prompt-injectable constraints block for the LLM tagger (IF-11-02 /
 * UC-10-03), given the repo's current shape. Returns `null` when there's no
 * shape, no rules, or no applicable constraint — so callers omit the section
 * entirely and the prompt is unchanged (backward compatible).
 */
export function formatConstraintsForPrompt(
  rules: readonly DependencyRule[],
  shapeSlugs: readonly string[],
): string | null {
  if (rules.length === 0 || shapeSlugs.length === 0) return null;
  const { hiddenDims, requiredDims } = evaluateDependencies(rules, { shape: shapeSlugs });
  if (hiddenDims.length === 0 && requiredDims.length === 0) return null;
  const lines: string[] = [];
  lines.push(`## Dimension constraints (based on this repo's shape: ${shapeSlugs.join(', ')})`);
  if (hiddenDims.length > 0) {
    lines.push(
      `- Do NOT suggest tags in these dimensions (not applicable to this shape): ${hiddenDims.join(', ')}`,
    );
  }
  if (requiredDims.length > 0) {
    lines.push(
      `- You SHOULD suggest at least one tag in these dimensions (expected for this shape): ${requiredDims.join(', ')}`,
    );
  }
  // UC-15-02 / UC-15-03 / UC-15-04: 维度特定规则(只在 modality / task / domain 被要求时附加)
  if (requiredDims.includes('modality')) {
    lines.push('');
    lines.push('### Modality-specific rules (UC-15-02)');
    lines.push(
      '- Compound slugs `text/code` and `text/chat` are INDEPENDENT enum values (not children of `text`): use them to indicate the LLM type (code LLM vs chat LLM)',
    );
    lines.push(
      '- `multimodal` requires ≥ 2 single modalities (vision/image/text/audio/video); NEVER suggest `multimodal` alone',
    );
    lines.push(
      '- For pure-software repos with no I/O modality (e.g. JSON parser), leave modality empty',
    );
  }
  if (requiredDims.includes('task')) {
    lines.push('');
    lines.push('### Task-specific rules (UC-15-03)');
    lines.push(
      '- Task uses 10 top-level + 12 sub-level (path-style slug, e.g. `generation/code`); pick the SPECIFIC sub-level when applicable, NOT the parent',
    );
    lines.push(
      '- DO NOT suggest both a parent and its child (e.g. `generation` + `generation/code`); pick ONE level only',
    );
    lines.push(
      '- If only the top-level applies (no specific sub matches), pick the top-level alone',
    );
  }
  if (requiredDims.includes('domain')) {
    lines.push('');
    lines.push('### Domain-specific rules (UC-15-04)');
    lines.push(
      '- Domain uses 2-level hierarchy (大类 → 小类, path-style slug e.g. `finance/trading`); pick the SPECIFIC sub-level when applicable, NOT the 大类 alone',
    );
    lines.push(
      '- For repo whose README explicitly targets a specific industry/domain, suggest BOTH the 大类 AND its 小类 (e.g. `finance` + `finance/trading`)',
    );
    lines.push(
      '- For general-purpose tools with no specific domain focus, leave domain empty',
    );
  }
  return lines.join('\n');
}
