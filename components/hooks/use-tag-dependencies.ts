'use client';

/**
 * `useTagDependencies` — client hook wrapping the pure dependency evaluator
 * (`lib/tag-dependencies.ts`) in a `useMemo`. Rules are loaded server-side
 * (`loadDependencies()`) and threaded down as a prop, so this hook stays
 * fs-free and re-computes only when the selection or rules change.
 *
 * @param selectedByDim  the slugs currently applied/selected per dimension
 *                       (in the TagEditor this is the applied `TagBuckets`;
 *                       in the filter bar it's the active shape selection).
 * @param rules          dependency rules from `taxonomy.yml` (default `[]` →
 *                       no rules → every dimension visible, v1 compatible).
 */
import { useMemo } from 'react';
import {
  evaluateDependencies,
  type DependencyRule,
} from '@/lib/tag-dependencies';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';

export interface TagDependencyState {
  hiddenDims: Dimension[];
  requiredDims: Dimension[];
  /** O(1) membership test for hidden dims. */
  isHidden: (dim: Dimension) => boolean;
  /** O(1) membership test for required dims. */
  isRequired: (dim: Dimension) => boolean;
  /** Convenience: the dims that remain visible. */
  visibleDims: Dimension[];
}

export function useTagDependencies(
  selectedByDim: Partial<Record<Dimension, readonly string[]>>,
  rules: readonly DependencyRule[] = [],
): TagDependencyState {
  // Stringify the selection so the memo key is stable across re-renders that
  // pass a fresh-but-equal object (common with derived `TagBuckets`).
  const selKey = useMemo(
    () => ALL_DIMS.map((d) => `${d}:${(selectedByDim[d] ?? []).join(',')}`).join('|'),
    [selectedByDim],
  );

  return useMemo(() => {
    const { hiddenDims, requiredDims } = evaluateDependencies(rules, selectedByDim);
    const hidden = new Set(hiddenDims);
    const required = new Set(requiredDims);
    return {
      hiddenDims,
      requiredDims,
      isHidden: (dim: Dimension) => hidden.has(dim),
      isRequired: (dim: Dimension) => required.has(dim),
      visibleDims: ALL_DIMS.filter((d) => !hidden.has(d)),
    };
    // `selKey` captures the selection; `rules` identity is stable per load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey, rules]);
}
