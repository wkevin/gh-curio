import Link from 'next/link';
import { AlertTriangle, Check, Sparkles, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TagMode } from '@/lib/repo-filter';
import type { Dimension } from '@/lib/tag-types';
import { displayName as displayTagName, type ClientTag as Tag } from '@/lib/taxonomy-schema';

interface TagChipProps {
  dimension: Dimension;
  slug: string;
  /** Optional: pass the full Tag object so the chip can show its
   *  locale-aware display name (zh by default, falling back to en /
   *  slug). When omitted, only the slug is rendered.
   *
   *  IF-15-01 polish 步 4 (2026-07): `tag.parent` was removed — the
   *  parent is now derived from the slug's path-style first segment.
   *  Chip rendering reads only `slug` + `name_i18n` from this prop. */
  tag?: Pick<Tag, 'slug' | 'name_i18n'>;
  /** Locale for picking the display name. Defaults to 'zh'. */
  locale?: string;
  /** When set, the chip body becomes a navigable link to this href. The ×
   *  button (when `onRemove` is also set) stays outside the anchor so removal
   *  doesn't navigate. */
  href?: string;
  /** When true, render a small "removable" badge (for filter pills, etc). */
  onRemove?: () => void;
  /** Override for the × button's `aria-label`. Default: "Remove <slug> filter"
   *  (matches the filter-bar use case). Pass a different wording when the
   *  chip is used as a "remove from collection" affordance. */
  removeLabel?: string;
  className?: string;
  size?: 'sm' | 'md';
  /** Filter mode — when set, a small mode icon appears before the slug
   *  (`Check` / `XCircle`). Used by `TagFilterBar` to surface
   *  the three-state selection in the "Active:" pill row. */
  mode?: TagMode;
  /** M14-T1 — render the chip as an LLM suggestion. Adds a `Sparkles`
   *  prefix, a dashed border, and `data-llm-suggested` / `data-llm-rationale`
   *  data attributes for downstream tooling (E2E assertions, hover
   *  tooltips). Used by `TagEditor` to render `llmSuggestedTags` inline. */
  suggested?: boolean;
  /** Optional rationale string, attached as `data-llm-rationale` when
   *  `suggested` is true. */
  rationale?: string;
  /** M14-T1 — toggle the `{dim}:` prefix. Default `true` (preserves the
   *  historical `shape:lib` shape for filter-bar / repo-card usages). The
   *  TagEditor "current tags" section passes `false` because the dim is
   *  already implied by the chip's color. */
  showDim?: boolean;
  /** IF-19-01 优化升级 #1 — true when the slug no longer exists in the
   *  merged taxonomy (the repo's frontmatter still references a slug that
   *  was renamed or removed in `data/taxonomy.yml`). Renders a ⚠ marker
   *  + tooltip "该 tag 已被 taxonomy 移除". Visible to everyone; admin
   *  follow-up is the reconcile panel at `/admin/tags/reconcile`. */
  orphan?: boolean;
  /** M14-T1 — toggle the `<code>`-style visual. Default `true`. When
   *  `false`, the chip body renders the displayName-path text in plain
   *  span (no `<code>` styling). The actual visible text doesn't
   *  differ between true/false any more — both now prefer displayName
   *  per the 2026-07-16 re-scope — this prop is kept for API stability
   *  and lets the TagEditor's "current tags" row opt out of the
   *  mono font if needed. */
  showSlug?: boolean;
  /** When true, drop the parent/ prefix and render only the leaf
   *  segment of path-style slugs (e.g. `foo/bar/baz` → `baz`,
   *  resolved through the slug's own `name_i18n`). Used by dense list
   *  views like the repo-list table where the parent hierarchy is
   *  implied by color / surrounding context — repeated parent names
   *  eat horizontal budget without adding information. */
  lastSegmentOnly?: boolean;
  /** UC-13-01 — explicit parent override. The chip's parent-resolution
   *  chain is, in order: this `parent` prop > derived from `slug.split('/')`
   *  first segment > `null`. Slug or `null` for top-level.
   *
   *  IF-15-01 polish 步 4: the previous `tag.parent` / `tagMap.parent`
   *  fallbacks are gone — hierarchy is encoded in slug itself. */
  parent?: string | null;
  /** UC-13-01 (upgrade 2026-07-16) — per-tag metadata lookup used as a
   *  fallback when the caller has only `(dim, slug)` and no `tag` object.
   *  Keys are `${dim}:${slug}` (the *tag's* own key, applies equally to
   *  the rendered chip and to its parent lookup); values carry the tag's
   *  `slug` and the locale-aware `name_i18n` map. Built once on the
   *  server (e.g. in `app/page.tsx`, `repo-detail-body.tsx`,
   *  `TagEditor`) so client components can render displayName chips
   *  without shipping the full taxonomy array.
   *
   *  IF-15-01 polish 步 4: removed `parent` from the value shape. */
  tagMap?: Record<string, Pick<Tag, 'slug' | 'name_i18n'>>;
}

/**
 * A tag chip with the dimension's color. Click-to-filter wiring lives in
 * `tag-filter-bar.tsx`; this component is purely presentational.
 *
 * When `href` is set the chip body is rendered as a `next/link` so the chip
 * is click-through to a tag detail page (or any other URL). When `onRemove`
 * is also set the × sits outside the anchor to keep navigation and removal
 * independent.
 *
 * Display name: when a `tag` prop is provided the chip renders its locale-
 * aware display name next to the slug (e.g. `shape:lib · 库`). Falls back
 * through `name_i18n[locale] → name_i18n.zh → name_i18n.en → slug`.
 *
 * `showDim` / `showSlug` are toggle-offs so the same primitive can serve
 * the filter bar (full `shape:lib · 库`), the repo card (slug only), and
 * the TagEditor "current tags" section (displayName only — the dim is
 * already conveyed by color).
 */
export function TagChip({
  dimension,
  slug,
  tag,
  locale = 'zh',
  href,
  onRemove,
  removeLabel,
  className,
  size = 'sm',
  mode,
  suggested = false,
  rationale,
  showDim = true,
  lastSegmentOnly = false,
  showSlug = true,
  parent: parentProp,
  tagMap,
  orphan = false,
}: TagChipProps) {
  // Local helper — IF-15-01 polish 步 4. Path-style slug already
  // encodes the parent (first segment before `/`). Returns null for
  // top-level tags so callers can branch on truthiness.
  function extractParentSlug(s: string): string | null {
    const idx = s.indexOf('/');
    return idx === -1 ? null : s.slice(0, idx);
  }
  const sizeClass = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-sm';
  const style = {
    background: `hsl(var(--tag-${dimension}) / 0.15)`,
    color: `hsl(var(--tag-${dimension}-fg))`,
  };
  const ModeIcon =
    mode === 'include' ? Check : mode === 'exclude' ? XCircle : null;
  // 2026-07-16 — displayLabel resolution chain:
  //   1. `tag` prop (full Tag object)
  //   2. `tagMap[childKey]` (built once server-side; carries name_i18n)
  //   3. bare slug
  const childKey = `${dimension}:${slug}`;
  const childMeta = tag ?? tagMap?.[childKey];
  // IF-19-01 优化升级 #1 — auto-detect orphan when caller passed a
  // `tagMap` that lacks the (dim, slug) key (i.e. the slug is no longer in
  // the merged taxonomy). Explicit `tag` prop wins (it's authoritative).
  // Explicit `orphan` prop forces the marker on regardless of map.
  const autoOrphan = tagMap != null && !tagMap[childKey] && !tag;
  const isOrphan = orphan || autoOrphan;
  const displayLabel = childMeta ? displayTagName(childMeta, locale) : null;
  // M14-T1: dashed border + Sparkles icon when rendered as an AI suggestion.
  const suggestedClass = suggested ? 'border border-dashed' : '';
  // UC-13-01 — parent resolution (IF-15-01 polish 步 4):
  //   1. explicit `parent` prop (legacy API; caller may still pass it)
  //   2. derived from `slug.split('/')` first segment (path-style slug)
  // Top-level tags (no `/` in slug) render bare; chips never break on
  // a stale taxonomy because we never read `parent` from the Tag itself.
  const resolvedParentSlug =
    parentProp !== undefined && parentProp !== null
      ? parentProp
      : extractParentSlug(slug);
  // Visible parent text: prefer the parent's DISPLAYNAME (per the
  // 2026-07-16 re-scope), fall back to the parent slug. The parent
  // lookup uses `tagMap[parentKey]` to get its `name_i18n`.
  const parentKey = resolvedParentSlug
    ? `${dimension}:${resolvedParentSlug}`
    : null;
  const parentMeta = parentKey ? tagMap?.[parentKey] : undefined;
  const resolvedParentLabel = resolvedParentSlug
    ? (parentMeta ? displayTagName(parentMeta, locale) : resolvedParentSlug)
    : null;
  const hasParentPrefix = resolvedParentLabel != null && resolvedParentLabel.length > 0;
  // Path-style string used inside the chip body — **always** in
  // displayName (zh by default; falls through to slug only when the
  // taxonomy lookup misses). The 2026-07-16 re-scope moved both
  // showSlug=true and showSlug=false modes onto the displayName path.
  //
  // `lastSegmentOnly` opts the chip into "leaf-only" mode used by
  // dense list views (parent hierarchy implied by color / context).
  // The label is still the tag's own name_i18n (NOT a stripped
  // slug) — the display was already single-segment for leaf tags,
  // this just removes the parent/ prefix for nested ones.
  const leafLabel = displayLabel ?? slug.split('/').pop() ?? slug;
  const pathLabel = lastSegmentOnly
    ? leafLabel
    : hasParentPrefix
      ? `${resolvedParentLabel}/${displayLabel ?? slug}`
      : (displayLabel ?? slug);
  // Slug-form (locale-neutral) for screen readers / copy-paste.
  const ariaPath = hasParentPrefix ? `${resolvedParentSlug}/${slug}` : slug;
  const inner = (
    <>
      {isOrphan && (
        <AlertTriangle
          className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
          data-orphan="true"
        />
      )}
      {suggested && <Sparkles className="h-3 w-3 shrink-0 text-amber-500 dark:text-amber-400" aria-hidden="true" />}
      {ModeIcon && <ModeIcon className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {showDim && <span className="opacity-85">{dimension}:</span>}
      {showSlug ? (
        <code className="font-mono" aria-label={ariaPath}>{pathLabel}</code>
      ) : (
        <span className="font-mono" aria-label={ariaPath}>{pathLabel}</span>
      )}
    </>
  );
  const tooltipTitle = isOrphan
    ? `该 tag 已被 taxonomy 移除(taxonomy.yml 里已不存在);可在 /admin/tags/reconcile 处理`
    : undefined;
  const removeButton = onRemove ? (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onRemove();
      }}
      className="ml-0.5 rounded-sm opacity-60 hover:opacity-100 focus:outline-none"
      aria-label={removeLabel ?? `移除 ${slug} 筛选`}
    >
      ×
    </button>
  ) : null;

  // M14-T1: data attributes for E2E + hover tooltip.
  const dataAttrs: Record<string, string> = {};
  if (suggested) {
    dataAttrs['data-llm-suggested'] = 'true';
    if (rationale) dataAttrs['data-llm-rationale'] = rationale;
  }
  if (isOrphan) dataAttrs['data-orphan'] = 'true';

  if (href) {
    return (
      <span className="inline-flex items-center gap-1">
        <Link
          href={href}
          className={cn(
            'inline-flex items-center gap-1 rounded-md font-medium',
            sizeClass,
            suggestedClass,
            className,
          )}
          style={style}
          title={tooltipTitle}
          {...dataAttrs}
        >
          {inner}
        </Link>
        {removeButton}
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md font-medium',
        sizeClass,
        suggestedClass,
        className,
      )}
      style={style}
      title={tooltipTitle}
      {...dataAttrs}
    >
      {inner}
      {removeButton}
    </span>
  );
}