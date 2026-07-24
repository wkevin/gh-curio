/**
 * IF-22-01 — repo list export snapshot data model.
 *
 * The export dialog consumes three pieces of pure data:
 *
 *   1. The currently visible repos (filtered / sorted / searched by the
 *      page above). The dialog gets these as a `readonly RepoSummary[]`
 *      snapshot — capturing once at dialog open + re-syncing whenever
 *      the upstream list changes.
 *   2. The set of columns the user has selected (default + optional,
 *      plus whatever they toggle).
 *   3. The chosen output format (md / csv / txt).
 *
 * This module is pure type + helper code. No React, no Node IO, no
 * `next/*` imports — so it works under any runtime (server /
 * client / tests) and never contributes to bundle size when only
 * formatters or the dialog are pulled in.
 *
 * **Why a snapshot, not a live query:**
 *   - The user might toggle a tag, scroll, then reopen the dialog.
 *     The "export" button should reflect what they SAW when they
 *     clicked Export, not "everything ever matching the URL". A
 *     captured array pins that.
 *   - The dialog lives in a separate component subtree from the
 *     list; passing a live ref would couple them. A snapshot is the
 *     smallest contract that holds across re-renders.
 *
 * **Why "default selected" lives on the column:**
 *   - The export dialog opens with sensible defaults (name / slug /
 *     description / stars / forks / language / createdAt). The
 *     remaining columns (license / tags) are off-by-default but
 *     one-click to add. The `defaultSelected` flag drives that
 *     initial checkbox state without the dialog needing a hard-coded
 *     id list.
 */
import type { RepoSummary } from './repo-store';
import { ALL_DIMS, type Dimension } from './tag-types';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Types                                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

/** Output formats the dialog supports. */
export type ExportFormat = 'md' | 'csv' | 'txt';

/** Per-cell alignment in fixed-width outputs (txt). Markdown / csv don't
 *  need this signal — md uses separator-row syntax, csv is delimiter-based. */
export type ExportColumnAlignment = 'left' | 'right';

/**
 * One exportable column. The `get` accessor pulls a primitive value
 * out of a repo; the formatter functions in `lib/export-format.ts`
 * consume both the column and the value.
 */
export interface ExportColumn {
  /** Stable id — used as the column toggle key in the dialog + CSV header. */
  id: string;
  /** Human label shown in the dialog checkbox + table header row. */
  label: string;
  /** Whether the column is checked by default when the dialog opens. */
  defaultSelected: boolean;
  /** Right-align numeric columns in the txt output (md / csv are unaffected). */
  alignment: ExportColumnAlignment;
  /** Pull the cell value. Returns a primitive (string | number | null).
   *  `null` / `undefined` round-trip as empty cells — never as the literal
   *  string `"null"` / `"undefined"`. */
  get: (repo: RepoSummary) => string | number | null;
}

/**
 * The full snapshot the dialog passes to a formatter / copier /
 * downloader. Frozen so the dialog can hold onto it without a copy
 * step.
 */
export interface ExportSnapshot {
  readonly repos: readonly RepoSummary[];
  readonly columns: readonly ExportColumn[];
  readonly format: ExportFormat;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Default column set                                                        */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Format `repo.tags` (4-dim bucket object) into a single string for the
 * `tags` column. Dims in canonical order, slugs joined by `, ` so the
 * output is single-line (md tables + csv cells don't tolerate embedded
 * newlines without explicit escaping).
 *
 * `null` / empty buckets are skipped — an empty result returns `''`
 * (which renders as an empty cell in every format).
 */
export function joinTags(tags: RepoSummary['tags']): string {
  const parts: string[] = [];
  for (const dim of ALL_DIMS) {
    const slugs = tags[dim as Dimension];
    if (Array.isArray(slugs)) parts.push(...slugs);
  }
  return parts.join(', ');
}

/** Format an ISO datetime for the `createdAt` column — slice to `YYYY-MM-DD`
 *  so the txt column stays compact + the cell width is predictable. Empty
 *  for missing values (very old MD files predate the field). */
function formatCreatedAt(iso: string): string {
  if (!iso) return '';
  // Defensive: only slice when the input looks ISO-shaped. Falling
  // back to the raw value keeps the column populated rather than
  // blank for unexpected server-side formats.
  return iso.length >= 10 && iso[4] === '-' && iso[7] === '-' ? iso.slice(0, 10) : iso;
}

/**
 * The canonical column set the dialog offers. Order here = column
 * order in every output format.
 *
 * **Default selected**: name / slug / stars / forks / language /
 * createdAt — the "what is this repo" core.
 *
 * **Default off**: description / license / tags — the bulkier
 * fields the user can opt into per-export.
 */
export const DEFAULT_EXPORT_COLUMNS: readonly ExportColumn[] = [
  {
    id: 'name',
    label: '名称',
    defaultSelected: true,
    alignment: 'left',
    get: (r) => r.title,
  },
  {
    id: 'slug',
    label: 'Slug',
    defaultSelected: true,
    alignment: 'left',
    get: (r) => r.slug,
  },
  {
    id: 'description',
    label: '描述',
    defaultSelected: false,
    alignment: 'left',
    get: (r) => r.description ?? '',
  },
  {
    id: 'stars',
    label: 'Stars',
    defaultSelected: true,
    alignment: 'right',
    get: (r) => r.stars,
  },
  {
    id: 'forks',
    label: 'Forks',
    defaultSelected: true,
    alignment: 'right',
    get: (r) => r.forks ?? null,
  },
  {
    id: 'language',
    label: '语言',
    defaultSelected: true,
    alignment: 'left',
    get: (r) => r.language ?? '',
  },
  {
    id: 'license',
    label: '许可证',
    defaultSelected: false,
    alignment: 'left',
    get: (r) => r.license ?? null,
  },
  {
    id: 'createdAt',
    label: '创建时间',
    defaultSelected: true,
    alignment: 'right',
    get: (r) => formatCreatedAt(r.createdAt),
  },
  {
    id: 'tags',
    label: 'Tags',
    defaultSelected: false,
    alignment: 'left',
    get: (r) => joinTags(r.tags),
  },
];

/* ────────────────────────────────────────────────────────────────────────── */
/*  Helpers                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

/** Pick the columns the user has selected, in CATALOG order (not the
 *  order the user clicked the checkboxes). Stable column order is
 *  the contract the formatters + table renderers rely on — if the
 *  output rearranges columns based on click order, "name / stars"
 *  in two consecutive exports can land in different cells, which
 *  is the kind of regression that hides for months.
 *
 *  Unknown ids are silently dropped — guards the formatter against
 *  a stale checkbox that referenced a column since removed. */
export function pickColumns(
  selectedIds: readonly string[],
  catalog: readonly ExportColumn[] = DEFAULT_EXPORT_COLUMNS,
): readonly ExportColumn[] {
  const wanted = new Set(selectedIds);
  return catalog.filter((c) => wanted.has(c.id));
}

/** Default selected id set — what the dialog opens with on first show. */
export function defaultSelectedColumnIds(
  catalog: readonly ExportColumn[] = DEFAULT_EXPORT_COLUMNS,
): readonly string[] {
  return catalog.filter((c) => c.defaultSelected).map((c) => c.id);
}

/** Materialize one row of cell values for a column set + repo.
 *  Always returns a string — numeric cells get `String(n)` so the
 *  downstream formatter never has to handle mixed-type arrays. */
export function rowValues(
  repo: RepoSummary,
  columns: readonly ExportColumn[],
): readonly string[] {
  return columns.map((c) => {
    const v = c.get(repo);
    if (v === null || v === undefined) return '';
    return String(v);
  });
}