import type { RepoFrontmatter } from './frontmatter';

/**
 * Pure exporters for the whole-library download endpoint.
 *
 * Kept separate from `app/api/export/route.ts` so the CSV escaping + JSON
 * wrapping logic can be unit-tested without spinning up a Next.js route
 * handler. The route handler is a thin shell that resolves the format,
 * calls `lib/repo-store.ts:readAllFullFrontmatter` (NOT `listRepos` —
 * that's the denormalized summary view, which lacks fields like
 * `personalRating` / `references` / `topics` / `pushedAt`), and adds
 * the right `Content-Type` / `Content-Disposition` headers.
 *
 * Format choice:
 *   - `csv` → human-friendly spreadsheet view. Flat row shape; one column
 *     per frontmatter field plus four columns for the `tags` buckets.
 *   - `json` → machine-friendly, lossless, round-trippable. Wraps the raw
 *     `RepoFrontmatter[]` array in `{ exportedAt, format, count, repos }`
 *     so a re-importer can sanity-check before applying.
 */

/** Supported export formats. `csv` first because it's the most-asked-for
 *  shape; `json` is the safe default for any unrecognized value. */
export type ExportFormat = 'csv' | 'json';

/** Resolve `?format=...` to a known value, defaulting to `json` for
 *  anything missing or unrecognized. Case-insensitive. */
export function parseExportFormat(raw: string | null | undefined): ExportFormat {
  if (!raw) return 'json';
  const lower = raw.trim().toLowerCase();
  if (lower === 'csv' || lower === 'json') return lower;
  return 'json';
}

/** Filename (no path) for the download — used by the route handler as the
 *  `Content-Disposition` attachment name. Date in `YYYY-MM-DD` (server
 *  local time) keeps multi-day exports from clobbering each other on disk. */
export function exportFilename(format: ExportFormat, now: Date = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `gh-curio-repos-${yyyy}-${mm}-${dd}.${format}`;
}

/** What `reposToJson` returns. Exported so callers / tests don't have to
 *  re-derive the shape by hand. */
export interface ExportedJson {
  exportedAt: string;
  format: 'json';
  count: number;
  repos: RepoFrontmatter[];
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  JSON                                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Wrap the raw frontmatter array in a small metadata envelope.
 *
 * The wrapper exists so a re-importer can verify the file's provenance
 * (when was it exported, did the format even match?) before blasting the
 * `repos` array into the store. We deliberately do NOT bend the `repos`
 * shape — that's still `RepoFrontmatter[]` byte-for-byte.
 */
export function reposToJson(repos: RepoFrontmatter[], exportedAt: Date = new Date()): ExportedJson {
  return {
    exportedAt: exportedAt.toISOString(),
    format: 'json',
    count: repos.length,
    repos,
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CSV                                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

/** Column order for the CSV. The first columns are user-recognizable
 *  identifiers (`slug` / `title` / `stars` / `url`), then the four tag
 *  dimensions, then every other frontmatter field, with `description`
 *  last because it can run very long and is the least useful in a
 *  spreadsheet pivot. Stable ordering keeps re-imports deterministic. */
const CSV_COLUMNS = [
  'slug',
  'title',
  'url',
  'stars',
  'forks',
  'watchers',
  'openIssues',
  'language',
  'languages',
  'license',
  'defaultBranch',
  'tag_shape',
  'tag_modality',
  'tag_task',
  'tag_domain_app',
  'reviewStatus',
  'priority',
  'confidence',
  'personalRating',
  'createdAt',
  'pushedAt',
  'fetchedAt',
  'sizeKB',
  'topics',
  'relatedRepos',
  'references',
  'llmSuggestedTags',
  'description',
  'readme',
] as const;

/** Render a single value as a CSV cell. Rules (RFC 4180 §2):
 *  - `null` / `undefined` → empty string (no `"NULL"` literal — it spreads
 *    confusingly across spreadsheets).
 *  - `boolean` / finite `number` → `String(value)` (no quoting unless the
 *    result happens to contain `,` / `"` / newline, which a real number
 *    won't).
 *  - non-finite numbers (`NaN`, `Infinity`) → empty (Excel can't parse
 *    `NaN` and would treat the cell as poisoned text).
 *  - arrays of primitives → joined with `";"`. The whole joined result
 *    is then quoted/unquoted per RFC 4180.
 *  - objects (incl. nested `RepoFrontmatter.languages` /
 *    `references` / `llmSuggestedTags`) → `JSON.stringify(value)`.
 *    Downstream tooling is better at reading JSON-in-cell than hand-rolled
 *    CSV dialects.
 *  - strings → quoted with embedded `"` doubled, ALWAYS (safer to over-
 *    quote than to under-quote; Excel/Numbers both accept this). The
 *    exception is the empty string, which becomes the bare empty field.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') {
    // JSON.stringify handles NaN/Infinity safely ("null"); without this a
    // bad scraped value would emit the literal `NaN` which Excel can't
    // parse as a number.
    return Number.isFinite(value) ? String(value) : '';
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '';
    const joined = value
      .map((v) => {
        if (v === null || v === undefined) return '';
        if (typeof v === 'string') return v;
        if (typeof v === 'number' || typeof v === 'boolean') return String(v);
        return JSON.stringify(v);
      })
      .join(';');
    return csvQuote(joined);
  }
  if (typeof value === 'object') return csvQuote(JSON.stringify(value));
  // string
  return csvQuote(String(value));
}

/** Quote a single CSV field per RFC 4180. Empty string is left bare
 *  (no quotes), which still represents an empty cell. */
function csvQuote(s: string): string {
  if (s === '') return '';
  // Always quote strings — over-quoting is harmless; under-quoting breaks
  // Excel the moment a title contains a comma.
  return `"${s.replace(/"/g, '""')}"`;
}

/** Project a `RepoFrontmatter` to a flat row keyed by `CSV_COLUMNS`. */
function projectRow(r: RepoFrontmatter): Record<(typeof CSV_COLUMNS)[number], unknown> {
  const tags = r.tags ?? { shape: [], modality: [], task: [], 'domain': [], industry: [] };
  return {
    slug: r.slug ?? '',
    title: r.title ?? '',
    url: r.url ?? '',
    stars: r.stars ?? 0,
    forks: r.forks ?? 0,
    watchers: r.watchers ?? 0,
    openIssues: r.openIssues ?? 0,
    language: r.language,
    languages: r.languages ?? {},
    license: r.license,
    defaultBranch: r.defaultBranch ?? 'main',
    tag_shape: tags.shape ?? [],
    tag_modality: tags.modality ?? [],
    tag_task: tags.task ?? [],
    tag_domain_app: tags['domain'] ?? [],
    reviewStatus: r.reviewStatus,
    priority: r.priority,
    confidence: r.confidence,
    personalRating: r.personalRating,
    createdAt: r.createdAt ?? '',
    pushedAt: r.pushedAt ?? '',
    fetchedAt: r.fetchedAt ?? '',
    sizeKB: r.sizeKB ?? 0,
    topics: r.topics ?? [],
    relatedRepos: r.relatedRepos ?? [],
    references: r.references ?? [],
    llmSuggestedTags: r.llmSuggestedTags ?? [],
    description: r.description ?? '',
    readme: r.readme ?? '',
  };
}

/** Serialize the full library to a CSV string (header + rows, CRLF line
 *  endings per RFC 4180). Empty input → header-only output. */
export function reposToCsv(repos: RepoFrontmatter[]): string {
  const header = CSV_COLUMNS.map(csvCell).join(',');
  const rows = repos.map((r) => {
    const flat = projectRow(r);
    return CSV_COLUMNS.map((c) => csvCell(flat[c])).join(',');
  });
  // RFC 4180 specifies CRLF; Excel + Numbers both cope with either, but
  // CRLF is the canonical choice for tools that ship from a Windows-era
  // background. Always emit a trailing CRLF so downstream tools see the
  // same shape whether the library has zero repos or a thousand.
  return [header, ...rows].join('\r\n') + '\r\n';
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Server-side request helpers                                              */
/* ────────────────────────────────────────────────────────────────────────── */

/** Resolve the export format from a Next.js `Request`. Centralized so the
 *  route handler stays a one-liner. */
export function formatFromRequest(req: Request): ExportFormat {
  const url = new URL(req.url);
  return parseExportFormat(url.searchParams.get('format'));
}
