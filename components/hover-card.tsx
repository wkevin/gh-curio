'use client';

/**
 * IF-04-06 — Minimal hand-rolled hover card. Shows a tooltip after a 300ms
 * delay on pointer enter / focus; hides on leave / blur.
 *
 * Decision: hand-rolled rather than `@radix-ui/react-tooltip` (≈10KB gzip +
 * adds a Radix dependency) because:
 *  1. The only consumer today is the AI-suggested tag chip in `TagEditor`,
 *     which needs the rationale + confidence on hover.
 *  2. We don't need keyboard navigation between tooltips, controlled
 *     open state, or arrow-key handling — just hover/focus with a delay.
 *  3. Zero runtime deps keeps `pnpm install --frozen-lockfile` in CI fast.
 *
 * Swap to Radix if: we need multi-line rich content, controlled state,
 * portal rendering, or interactive content inside the tooltip.
 */
import { useRef, useState, type ReactNode } from 'react';

const SHOW_DELAY_MS = 300;

export interface HoverCardProps {
  /** Plain-text content shown inside the card. */
  content: string;
  /** The element that triggers the card on hover/focus. */
  children: ReactNode;
  /** Side of the trigger to render on. Default: bottom. */
  side?: 'top' | 'bottom';
}

export function HoverCard({ content, children, side = 'bottom' }: HoverCardProps) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setOpen(true), SHOW_DELAY_MS);
  };
  const hide = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setOpen(false);
  };

  // Side-specific positioning. Width-bounded so very long rationales wrap
  // rather than overflow the viewport.
  const positionClass =
    side === 'top'
      ? 'bottom-full left-1/2 mb-1 -translate-x-1/2'
      : 'top-full left-1/2 mt-1 -translate-x-1/2';

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {open && (
        <span
          role="tooltip"
          data-testid="hover-card"
          className={`pointer-events-none absolute z-50 w-max max-w-xs rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md ${positionClass}`}
        >
          {content}
        </span>
      )}
    </span>
  );
}