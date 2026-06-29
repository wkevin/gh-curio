import { cn } from '@/lib/utils';
import type { Dimension } from '@/lib/tag-types';

interface TagChipProps {
  dimension: Dimension;
  slug: string;
  /** When true, render a small "removable" badge (for filter pills). */
  onRemove?: () => void;
  className?: string;
  size?: 'sm' | 'md';
}

/**
 * A tag chip with the dimension's color. Click-to-filter wiring lives in
 * `tag-filter-bar.tsx`; this component is purely presentational.
 */
export function TagChip({ dimension, slug, onRemove, className, size = 'sm' }: TagChipProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md font-medium',
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-sm',
        className,
      )}
      style={{
        background: `hsl(var(--tag-${dimension}) / 0.15)`,
        color: `hsl(var(--tag-${dimension}))`,
      }}
    >
      <span className="opacity-70">{dimension}:</span>
      <code className="font-mono">{slug}</code>
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemove();
          }}
          className="ml-0.5 opacity-60 hover:opacity-100"
          aria-label={`Remove ${slug} filter`}
        >
          ×
        </button>
      )}
    </span>
  );
}
