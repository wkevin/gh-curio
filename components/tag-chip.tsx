import Link from 'next/link';
import { Check, CircleDot, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TagMode } from '@/lib/repo-filter';
import type { Dimension } from '@/lib/tag-types';
import { displayName as displayTagName, type ClientTag as Tag } from '@/lib/taxonomy-schema';

interface TagChipProps {
  dimension: Dimension;
  slug: string;
  /** Optional: pass the full Tag object so the chip can show its
   *  locale-aware display name (zh by default, falling back to en /
   *  slug). When omitted, only the slug is rendered. */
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
   *  (`Check` / `CircleDot` / `XCircle`). Used by `TagFilterBar` to surface
   *  the three-state selection in the "Active:" pill row. */
  mode?: TagMode;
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
}: TagChipProps) {
  const sizeClass = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-sm';
  const style = {
    background: `hsl(var(--tag-${dimension}) / 0.15)`,
    color: `hsl(var(--tag-${dimension}-fg))`,
  };
  const ModeIcon =
    mode === 'include' ? Check : mode === 'only' ? CircleDot : mode === 'exclude' ? XCircle : null;
  const displayLabel = tag ? displayTagName(tag, locale) : null;
  const inner = (
    <>
      {ModeIcon && <ModeIcon className="h-3 w-3 shrink-0" aria-hidden="true" />}
      <span className="opacity-85">{dimension}:</span>
      <code className="font-mono">{slug}</code>
      {displayLabel && (
        <span className="opacity-90" aria-label={`显示名: ${displayLabel}`}>
          · {displayLabel}
        </span>
      )}
    </>
  );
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

  if (href) {
    return (
      <span className="inline-flex items-center gap-1">
        <Link
          href={href}
          className={cn(
            'inline-flex items-center gap-1 rounded-md font-medium',
            sizeClass,
            className,
          )}
          style={style}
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
        className,
      )}
      style={style}
    >
      {inner}
      {removeButton}
    </span>
  );
}
