'use client';

import { Fragment } from 'react';
import { cn } from '@/lib/utils';

/**
 * Render `text` with case-insensitive substring matches of any term in
 * `terms` wrapped in a `<mark>`. Used by the search results to show the
 * user which fields matched their query.
 *
 * - Terms are matched as substrings, NOT word boundaries. We do this
 *   because the underlying MiniSearch index does prefix + fuzzy
 *   matching, so the user expects "neu" to highlight "neural",
 *   "neumorphism", etc., not just whole words.
 * - Overlapping matches: the splitter handles them by walking the string
 *   left-to-right, taking the EARLIEST match, then resuming from the
 *   end of that match. So "neural" + "neu" → the "neural" span wins
 *   (greedy at the left edge).
 * - Empty / no-terms input falls through to plain text. This is the
 *   common path (most rows are unhighlighted), so it should be cheap.
 */

export function Highlight({
  text,
  terms,
  className,
  markClassName,
}: {
  text: string;
  terms: readonly string[] | undefined;
  className?: string;
  markClassName?: string;
}) {
  if (!text) return null;
  const clean = terms?.filter((t) => t.length > 0) ?? [];
  if (clean.length === 0) {
    return <span className={className}>{text}</span>;
  }
  // Pre-lowercase terms for the scan; keep originals for the highlight so
  // we preserve the user's casing.
  const lowerTerms = clean.map((t) => t.toLowerCase());
  const parts = splitWithTerms(text, lowerTerms);
  return (
    <span className={className}>
      {parts.map((part, i) =>
        part.highlight ? (
          <mark
            key={i}
            className={cn(
              'rounded-sm bg-yellow-200/70 px-0.5 text-foreground dark:bg-yellow-500/30',
              markClassName,
            )}
          >
            {part.text}
          </mark>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        ),
      )}
    </span>
  );
}

interface TextPart {
  text: string;
  highlight: boolean;
}

/** Find the earliest match of any term in `lowerTerms` at or after `from`
 *  in the lowercased source. Returns the match position + the matched
 *  term, or `null` if no term appears from `from` onward. */
function findNextMatch(
  lower: string,
  lowerTerms: readonly string[],
  from: number,
): { start: number; end: number } | null {
  let best: { start: number; end: number } | null = null;
  for (const term of lowerTerms) {
    if (term.length === 0) continue;
    const idx = lower.indexOf(term, from);
    while (idx !== -1) {
      const end = idx + term.length;
      if (best == null || idx < best.start || (idx === best.start && end > best.end)) {
        best = { start: idx, end };
      }
      // Continue searching — there might be an even earlier match in the
      // next term. The outer "for term" loop will catch it.
      break;
    }
  }
  // The simple "first term wins" loop above misses cases where two
  // different terms have matches at the same offset. Walk the string
  // index-by-index to be sure.
  for (let i = from; i < lower.length; i++) {
    for (const term of lowerTerms) {
      if (term.length === 0) continue;
      if (lower.startsWith(term, i)) {
        const end = i + term.length;
        if (best == null || i < best.start || (i === best.start && end > best.end)) {
          best = { start: i, end };
        }
      }
    }
    if (best != null && best.start === i) break;
  }
  return best;
}

function splitWithTerms(text: string, lowerTerms: readonly string[]): TextPart[] {
  const lower = text.toLowerCase();
  const out: TextPart[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const match = findNextMatch(lower, lowerTerms, cursor);
    if (match == null) {
      out.push({ text: text.slice(cursor), highlight: false });
      break;
    }
    if (match.start > cursor) {
      out.push({ text: text.slice(cursor, match.start), highlight: false });
    }
    out.push({ text: text.slice(match.start, match.end), highlight: true });
    cursor = match.end;
  }
  return out;
}
