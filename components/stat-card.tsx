import type { ReactNode } from 'react';

/**
 * A small sidebar card used in the detail pages to group related stats
 * (GitHub metrics, repository facts, activity dates, etc). Kept as a thin
 * presentational primitive so the repo and tag detail pages can share
 * the same look without duplicating markup.
 */
export function StatCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      <div className="mt-3 space-y-2">{children}</div>
    </div>
  );
}

/**
 * A single label/value row inside a `<StatCard>`. The icon is optional
 * (some rows in the tag detail page omit it for tighter typography).
 */
export function Stat({
  icon,
  label,
  value,
}: {
  icon?: ReactNode;
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        {icon}
        {label}
      </span>
      <span className="font-medium">{value}</span>
    </div>
  );
}
