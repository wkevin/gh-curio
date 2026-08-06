'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { Check, ChevronDown, ChevronRight, ChevronsDown, Circle, X, XCircle } from 'lucide-react';
import { TagChip } from './tag-chip';
import {
  type TagEntry,
  type TagMode,
  type TagSelection,
  type FilterState,
  type Operators,
  type DimOperator,
  serializeTagSelection,
  parseOperatorParam,
  serializeOperatorParam,
  hasActiveFilter,
} from '@/lib/repo-filter';
import type { ClientTag as Tag } from '@/lib/taxonomy-schema';
import { displayName as displayTagName } from '@/lib/taxonomy-schema';
import { buildTagTree, type TagNode } from '@/lib/tag-tree';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import { cn } from '@/lib/utils';
import type { DependencyRule } from '@/lib/tag-dependencies-core';
import { useTagDependencies } from './hooks/use-tag-dependencies';
import {
  SHORTCUT_EVENT,
  type ShortcutEventDetail,
} from '@/lib/shortcut-map';
import { useLocale } from '@/lib/i18n/locale-client';

interface TagFilterBarProps {
  /** The full taxonomy (all tags across all dims). Used to build the tree
   *  and the per-dimension sections. */
  tags: Tag[];
  /** The user's current per-tag selections (click order preserved, mode
   *  intact). The bar cycles a tag's mode on click and pushes the
   *  serialized form back to the URL. */
  selection: TagSelection;
  /**
   * UC-10-02 — tag-dimension dependency rules. When the active `shape`
   * selection triggers a rule that hides a dimension, that dimension's
   * filter section is grayed out (prevents filtering on a dimension the
   * selected shape doesn't use → avoids surprising empty result sets).
   * Default `[]` → no rules → all dims shown (v1 backward compatible).
   */
  dependencies?: DependencyRule[];
  /**
   * UC-20-01 / IF-23-01 — per-dimension include operator (sparse map; missing
   * dims default to OR). When the parent page derives this from a saved view
   * (`view.operators`), the bar reflects and persists the saved choice.
   */
  operators?: Operators;
}

/**
 * URL-synced tag filter. Click a tag to cycle it through (UC-13-03):
 *
 *  off  →  include (self + descendants)  →  exclude  →  off
 *
 * Default for a fresh click is `include` (expand self + descendants) — this
 * matches the user's expectation that selecting a parent tag brings in all
 * its children. A second click flips it to `exclude`; a third clears it.
 * (The old 4-state cycle had an `only` precision state between include and
 * exclude; it was dropped to lighten the click burden.)
 *
 * Multi-dimensional: within a dim the tags are OR, across dims they are AND.
 * Excludes also live in a per-dim OR bag and short-circuit matches.
 * See `lib/repo-filter.ts` for the full semantics.
 *
 * Rendering: tags are grouped by dimension and laid out as a tree (parents
 * appear before children, with children indented). The tree comes from
 * `buildTagTree(taxonomy)`. Path-style slugs (M11-T3) render with the `/`
 * separator visually dimmed so `foo/bar` reads as `foo / bar` and the
 * hierarchy jumps out. The current mode of a tag is shown as a small icon
 * on the right of the chip:
 *
 *   - `Check`       include (self + descendants)
 *   - `XCircle`     exclude
 *   - (nothing)     off
 */
export function TagFilterBar({ tags, selection, dependencies = [], operators }: TagFilterBarProps) {
  const router = useRouter();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [query, setQuery] = useState('');
  // UC-07-06 — read the live locale so the TagChip displayName re-renders
  // immediately on toggle without waiting for a server round-trip.
  const { locale } = useLocale();

  // UC-20-01 / IF-23-01 — the prop is the source of truth when supplied
  // (page derives it from the saved view, so the bar reflects `view.operators`
  // even though the URL may not yet have `?op=...` on a fresh navigation).
  // When the prop is absent, fall back to the live `?op=...` so direct URL
  // edits stay in sync. This keeps the saved-view round-trip coherent without
  // duplicating parsing logic in two places.
  // `params.get(...)` returns `string | null`; `parseOperatorParam` accepts
  // `undefined` so `null` collapses to the same "no operator map" path.
  const urlOperators = useMemo(
    () => parseOperatorParam(params?.get('op') ?? undefined),
    [params],
  );
  const activeOperators: Operators = operators ?? urlOperators;

  // UC-02-01 (优化升级) — each dimension section collapses independently.
  // Default is FOLDED (all closed) so the sidebar stays short and the page
  // keeps a single scrollbar (IF-01-07 / DA-23). Open state persists to
  // localStorage so the user's expand choices survive navigation. We start
  // from the folded default on both server and first client render, then
  // hydrate from localStorage in an effect to avoid a hydration mismatch.
  const DIM_OPEN_KEY = 'curio.sidebar.dim-open';
  const [openDims, setOpenDims] = useState<Partial<Record<Dimension, boolean>>>({});
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DIM_OPEN_KEY);
      if (raw) setOpenDims(JSON.parse(raw) as Partial<Record<Dimension, boolean>>);
    } catch {
      /* private-mode / corrupt JSON → keep the folded default */
    }
  }, []);
  const toggleDim = useCallback((dim: Dimension) => {
    setOpenDims((prev) => {
      const next = { ...prev, [dim]: !(prev[dim] ?? false) };
      try {
        localStorage.setItem(DIM_OPEN_KEY, JSON.stringify(next));
      } catch {
        /* ignore persistence failures (private mode) */
      }
      return next;
    });
  }, []);

  // UC-13-02 优化升级 #1 — collapse-all shortcut. Writes the same
  // `localStorage.curio.sidebar.dim-open` key as `toggleDim`, so a per-dim
  // toggle after a collapse-all picks up where the user left off (not
  // "rewriting" the persisted state on subsequent clicks).
  const collapseAll = useCallback(() => {
    setOpenDims({});
    try {
      localStorage.setItem(DIM_OPEN_KEY, JSON.stringify({}));
    } catch {
      /* ignore persistence failures */
    }
  }, []);

  // Disables the collapse-all button when there's nothing to collapse.
  // Note: this derives from the open state on a single render — a fresh
  // per-dim expand after a collapse-all flips the disabled state correctly
  // without any extra effect.
  const anyDimOpen = ALL_DIMS.some((dim) => openDims[dim] === true);

  // Index selection by `dim/slug` for O(1) mode lookup. Order preserved in
  // `selection` so the URL round-trips click-order; we don't depend on it
  // for filtering (OR within dim).
  const modeByKey = useMemo(() => {
    const map = new Map<string, TagMode>();
    for (const e of selection) map.set(`${e.dim}/${e.slug}`, e.mode);
    return map;
  }, [selection]);

  /**
   * Push the current tag selection (and possibly operator map) to the URL.
   * The operator map is only re-serialized when supplied; passing
   * `undefined` keeps whatever operators are currently active. The
   * `?op=` query param is omitted when no dim is set to AND (so an OR-only
   * view doesn't pollute the URL).
   *
   * UC-02-01 + IF-23-01 polish (2026-08-05 flesh v2): `tag=` values are
   * concatenated manually — `URLSearchParams.toString()` would turn the
   * wire-format `:` and `/` into `%3A` / `%2F`. By appending `?tag=...`
   * as raw strings we keep the URL fully readable and avoid the
   * `+` → `%2B` rule (`+` is the form-urlencoded space).
   */
  const updateUrl = useCallback(
    (next: TagSelection, nextOps?: Operators) => {
      const sp = new URLSearchParams(params.toString());
      // Tag slots are rewritten manually below, so clear them out of
      // the URLSearchParams instance to avoid double-work.
      const tagSlots = serializeTagSelection(next);
      sp.delete('tag');
      const ops = nextOps ?? activeOperators;
      const opParam = serializeOperatorParam(ops);
      if (opParam) sp.set('op', opParam);
      else sp.delete('op');
      const tailQs = sp.toString();
      const tagQs = tagSlots.map((t) => `tag=${t}`).join('&');
      const merged = [tagQs, tailQs].filter(Boolean).join('&');
      startTransition(() => {
        router.replace(merged ? `/?${merged}` : '/', { scroll: false });
      });
    },
    [params, router, activeOperators],
  );

  const cycle = useCallback(
    (dim: Dimension, slug: string) => {
      const key = `${dim}/${slug}`;
      const current = modeByKey.get(key);
      const next: TagSelection = selection.filter(
        (e) => `${e.dim}/${e.slug}` !== key,
      );
      const advanced = advanceMode(current);
      if (advanced != null) next.push({ dim, slug, mode: advanced });
      updateUrl(next);
    },
    [modeByKey, selection, updateUrl],
  );

  /**
   * UC-20-01 — flip one dimension's include operator between OR and AND.
   * Cyclic: OR → AND → OR. Selection is unchanged. We persist via the
   * dedicated `updateUrl(next, ops)` path so the URL stays canonical
   * regardless of which dim triggered the change.
   */
  const setDimOperator = useCallback(
    (dim: Dimension, op: DimOperator) => {
      const nextOps: Operators = { ...activeOperators };
      if (op === 'OR') {
        delete nextOps[dim];
      } else {
        nextOps[dim] = 'AND';
      }
      updateUrl(selection, nextOps);
    },
    [activeOperators, selection, updateUrl],
  );

  const clear = useCallback(() => updateUrl([], {}), [updateUrl]);

  // M12-T1: keyboard-shortcut integration. The global listener dispatches
  // `kbd:shortcut` CustomEvents on `window`; we translate `focus-filter`
  // into a focus call on our local search input and `clear-filter` into
  // the same `clear()` used by the "清空全部" button so the two stay in
  // sync.
  const queryInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    function onShortcut(e: Event) {
      const detail = (e as CustomEvent<ShortcutEventDetail>).detail;
      if (!detail) return;
      if (detail.action === 'focus-filter') {
        queryInputRef.current?.focus();
        queryInputRef.current?.select();
        return;
      }
      if (detail.action === 'clear-filter') {
        clear();
        return;
      }
    }
    window.addEventListener(SHORTCUT_EVENT, onShortcut);
    return () => window.removeEventListener(SHORTCUT_EVENT, onShortcut);
  }, [clear]);

  // Build the per-dim tree once; reuse across renders. Cheap for our
  // taxonomy sizes (a few hundred tags max).
  const treesByDim = useMemo(() => {
    const out: Record<Dimension, TagNode[]> = {
      shape: [],
      modality: [],
      task: [],
      'domain': [],
      industry: [],
    };
    for (const dim of ALL_DIMS) {
      out[dim] = buildTagTree({ dimensions: [], tags }, dim);
    }
    return out;
  }, [tags]);

  // Apply the local search filter to each tree. We filter both the root
  // and any descendants of a kept root so a query for a child still shows
  // its parent (so the indentation context isn't lost).
  const filteredTrees = useMemo(() => {
    const q = query.toLowerCase();
    const out: Record<Dimension, TagNode[]> = {
      shape: [],
      modality: [],
      task: [],
      'domain': [],
      industry: [],
    };
    for (const dim of ALL_DIMS) {
      if (!q) {
        out[dim] = treesByDim[dim];
        continue;
      }
      const matches = (n: TagNode): boolean =>
        n.tag.slug.includes(q) ||
        displayTagName(n.tag, 'zh').toLowerCase().includes(q) ||
        displayTagName(n.tag, 'en').toLowerCase().includes(q);
      const filterTree = (n: TagNode): TagNode | null => {
        const keptChildren = n.children
          .map(filterTree)
          .filter((c): c is TagNode => c != null);
        if (matches(n) || keptChildren.length > 0) {
          return { tag: n.tag, children: keptChildren };
        }
        return null;
      };
      out[dim] = treesByDim[dim]
        .map(filterTree)
        .filter((n): n is TagNode => n != null);
    }
    return out;
  }, [treesByDim, query]);

  const hasAnyActive = hasActiveFilter(toFilterState(selection));

  // UC-10-02 — the active shape selection (include/only modes) drives which
  // dims the dependency rules hide. `exclude` doesn't assert a shape, so it's
  // ignored here.
  const activeShape = useMemo(
    () =>
      selection
        .filter((e) => e.dim === 'shape' && e.mode === 'include')
        .map((e) => e.slug),
    [selection],
  );
  const deps = useTagDependencies({ shape: activeShape }, dependencies);

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3" aria-label="标签筛选">
      {/* Search input — full width of the sidebar */}
      <input
        ref={queryInputRef}
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="筛选标签…"
        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm placeholder:text-muted-foreground focus:outline-none"
      />

      {/* Tag count + Clear all. Repo count (filtered/total) lives in the main
          SearchBar (UC-02-01 优化升级) — the sidebar is about the tag vocab. */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {`共 ${tags.length} 个 tag`}
          {selection.length > 0 && ` · 已选 ${selection.length} 个`}
        </span>
        {hasAnyActive && (
          <button
            type="button"
            onClick={clear}
            className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-accent focus:outline-none"
          >
            <X className="h-3 w-3" />
            清空全部
          </button>
        )}
      </div>

      {/* Dimension sections — vertical stack, each dim gets its own block */}
      <div className={cn('space-y-2.5', isPending && 'opacity-60 transition-opacity')}>
        {ALL_DIMS.map((dim) => {
          const tree = filteredTrees[dim];
          if (tree.length === 0) return null;
          // UC-10-02 — a dim hidden by the active shape's dependency rules is
          // grayed out and non-interactive, so the user can't filter on a
          // dimension the selected shape doesn't use.
          if (deps.isHidden(dim)) {
            return (
              <div key={dim} className="space-y-1.5" data-dim-hidden="true">
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {dim}
                </div>
                <div
                  role="note"
                  title={`当前 shape 不要求「${dim}」维度，已禁用该维度筛选`}
                  className="rounded-md border border-dashed bg-muted/40 px-2 py-1.5 text-xs italic text-muted-foreground"
                >
                  当前 shape 不适用此维度
                </div>
              </div>
            );
          }
          return (
            <div key={dim} className="space-y-1.5">
              <DimHeader
                dim={dim}
                open={query.trim() ? true : (openDims[dim] ?? false)}
                onToggle={() => toggleDim(dim)}
                operator={activeOperators[dim] ?? 'OR'}
                onOperatorToggle={(op) => setDimOperator(dim, op)}
              />
              {(query.trim() ? true : (openDims[dim] ?? false)) && (
                <div className="space-y-1">
                  {tree.map((node) => (
                    <TagRow
                      key={`${node.tag.dimension}:${node.tag.slug}`}
                      node={node}
                      depth={0}
                      modeByKey={modeByKey}
                      onCycle={cycle}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Active filter chips with × — moved to <TagFavoritesBar> at the
          TOP of the sidebar (2026-08-05 polish, was duplicated visual
          against the active-favorite hero card). TagFilterBar now
          only renders the per-dim groups + collapse-all shortcut. */}

      {/* UC-13-02 优化升级 #1 — collapse-all shortcut. Always rendered so
          the affordance sits in a stable position; disabled when every
          dim is already collapsed (re-clicking would be a no-op). State
          shares the existing `localStorage.curio.sidebar.dim-open` key
          so a per-dim toggle after a collapse-all continues correctly. */}
      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={collapseAll}
          disabled={!anyDimOpen}
          className="inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed"
          title={
            anyDimOpen
              ? '一键收起全部 4 个 dim 段'
              : '所有 dim 已收起'
          }
        >
          <ChevronsDown className="h-3 w-3" />
          {anyDimOpen ? '收起全部' : '已全收起'}
        </button>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Sub-components                                                             */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Collapsible dimension header. Clicking the chevron / label toggles the
 * section open/closed (UC-02-01 优化升级 — folding keeps the sidebar short
 * so the page holds a single scrollbar per IF-01-07). The dim title row
 * also hosts the UC-20-01 OR / AND toggle on the right.
 */
function DimHeader({
  dim,
  open,
  onToggle,
  operator,
  onOperatorToggle,
}: {
  dim: Dimension;
  open: boolean;
  onToggle: () => void;
  /** UC-20-01 — current include operator for this dim. */
  operator: DimOperator;
  /** UC-20-01 — flip OR ↔ AND and persist via the parent's URL updater. */
  onOperatorToggle: (next: DimOperator) => void;
}) {
  const Icon = open ? ChevronDown : ChevronRight;
  const orActive = operator === 'OR';
  const andActive = operator === 'AND';
  return (
    <div className="flex w-full items-center justify-between gap-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex flex-1 items-center gap-1 rounded-md text-xs font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground focus:outline-none"
      >
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{dim}</span>
      </button>
      {/*
        UC-20-01 / IF-23-01 — per-dim OR / AND segmented control. Cycles OR ↔
        AND on click. Compact 2-button so the dim title stays the visual
        anchor; the current operator uses the same brand-tinted background
        as an active tag chip for visual consistency. The inner click is
        stop-propagated so it doesn't also trigger the dim toggle.
      */}
      <div
        role="group"
        aria-label={`${dim} 内部组合方式`}
        className="inline-flex shrink-0 rounded-md border border-dashed text-[10px] font-medium uppercase"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-pressed={orActive}
          aria-label={`${dim} 维度内 OR（任一命中）`}
          onClick={() => onOperatorToggle('OR')}
          className={cn(
            'rounded-l-md px-1.5 py-0.5 focus:outline-none',
            orActive
              ? 'bg-muted-foreground text-background'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          OR
        </button>
        <button
          type="button"
          aria-pressed={andActive}
          aria-label={`${dim} 维度内 AND（全部命中）`}
          onClick={() => onOperatorToggle('AND')}
          className={cn(
            'rounded-r-md px-1.5 py-0.5 focus:outline-none',
            andActive
              ? 'bg-muted-foreground text-background'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          AND
        </button>
      </div>
    </div>
  );
}

interface TagRowProps {
  node: TagNode;
  depth: number;
  modeByKey: Map<string, TagMode>;
  onCycle: (dim: Dimension, slug: string) => void;
}

/** Recursive tree row. Renders the tag at this node, then any children with
 *  one extra indent level. */
function TagRow({ node, depth, modeByKey, onCycle }: TagRowProps) {
  const { tag } = node;
  const mode = modeByKey.get(`${tag.dimension}/${tag.slug}`);
  return (
    <>
      <TagPill
        tag={tag}
        depth={depth}
        mode={mode}
        onCycle={onCycle}
      />
      {node.children.map((child) => (
        <TagRow
          key={`${child.tag.dimension}:${child.tag.slug}`}
          node={child}
          depth={depth + 1}
          modeByKey={modeByKey}
          onCycle={onCycle}
        />
      ))}
    </>
  );
}

interface TagPillProps {
  tag: Tag;
  depth: number;
  mode: TagMode | undefined;
  onCycle: (dim: Dimension, slug: string) => void;
}

function TagPill({ tag, depth, mode, onCycle }: TagPillProps) {
  const active = mode != null;
  return (
    <div
      className="flex items-center gap-1.5"
      style={{ paddingLeft: `${depth * 0.85}rem` }}
    >
      <button
        type="button"
        onClick={() => onCycle(tag.dimension, tag.slug)}
        className={cn(
          'flex flex-1 items-center justify-between gap-1.5 rounded-md px-2 py-0.5 text-xs transition-all focus:outline-none',
          active
            ? 'ring-2 ring-foreground/30 ring-offset-1 ring-offset-background'
            : '',
        )}
        style={{
          background: `hsl(var(--tag-${tag.dimension}) / 0.15)`,
          color: `hsl(var(--tag-${tag.dimension}-fg))`,
        }}
        title={displayTagName(tag, 'zh')}
        aria-pressed={active}
        aria-label={`${tag.slug}（${mode ?? '未选'}）`}
      >
        <span className="truncate">{displayTagName(tag, 'zh')}</span>
        <ModeIcon mode={mode} />
      </button>
    </div>
  );
}

function ModeIcon({ mode }: { mode: TagMode | undefined }) {
  if (mode === 'include') return <Check className="h-3 w-3 shrink-0" aria-hidden="true" />;
  if (mode === 'exclude') return <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
  return <Circle className="h-3 w-3 shrink-0 opacity-40" aria-hidden="true" />;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Helpers                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

/** Cycle: off → include → exclude → off (UC-13-03; the old `only` middle
 *  state was removed). */
function advanceMode(current: TagMode | undefined): TagMode | null {
  if (current == null) return 'include';
  if (current === 'include') return 'exclude';
  return null; // 'exclude' → off
}

/**
 * Build a synthetic `FilterState` view of the user's `TagSelection` so we
 * can use the existing `hasActiveFilter` predicate. The expansion (children)
 * is only relevant for filtering, which the page does server-side; the bar
 * just needs to know "are any tags active at all?".
 */
function toFilterState(sel: TagSelection): FilterState {
  const include: FilterState['include'] = {};
  const exclude: FilterState['exclude'] = {};
  for (const e of sel) {
    const bag = e.mode === 'exclude' ? exclude : include;
    (bag[e.dim] ??= []).push(e.slug);
  }
  return { include, exclude };
}
