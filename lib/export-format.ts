/**
 * IF-22-02 — md / csv / txt formatters for repo list exports.
 *
 * Three pure formatters, no React / no Node IO. Each takes an
 * `ExportSnapshot` (defined in `lib/export-snapshot.ts`) and returns
 * the formatted string. Composition: the dialog calls these directly
 * when the user clicks "preview / copy / download".
 *
 * **Why three separate functions, not one switch:**
 *   - Each format has its own escaping rules and alignment scheme.
 *     Putting them behind a `format(snapshot)` dispatcher would
 *     hide the per-format edge cases (CSV quote-doubling, txt width
 *     measurement, md separator-row syntax) behind a stringly-typed
 *     switch — the kind of structure that grows an `if` chain every
 *     time a format-specific quirk surfaces.
 *   - The formatters are independently unit-testable. Each one has
 *     its own escape rules and column-width math; sharing a test
 *     file would force every test to set up cases the others don't
 *     care about.
 *
 * **Why no "preview / sample" mode here:**
 *   - The dialog renders a live preview by passing the same snapshot
 *     through these functions on every render. There's no need for a
 *     truncation knob inside the formatter; the caller can slice
 *     `snapshot.repos` if it wants a 5-row preview.
 *
 * The export-time tail line (ISO 8601 timestamp) is added in
 * `lib/export-deliver.ts` (IF-22-03) — keeping pure format output
 * free of any "when" information makes the formatters trivially
 * diffable in tests.
 */
import type { ExportColumn, ExportFormat, ExportSnapshot } from './export-snapshot';
import type { RepoSummary } from './repo-store';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Shared cell-level helpers                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

/** Replace newlines with a single space — every format refuses raw
 *  newlines (csv needs them quoted, md breaks the table, txt
 *  breaks column-width math). This is the universal "single line"
 *  normaliser; format-specific escaping happens after. */
function stripNewlines(s: string): string {
  return s.replace(/[\r\n]+/g, ' ').trim();
}

/** Visual width of a string in monospace cells. ASCII = 1, anything
 *  else = 2. We don't attempt full East Asian Width — the data is
 *  repo titles / slugs / descriptions which are dominantly CJK
 *  text; a rough 2-per-non-ASCII approximation keeps the column
 *  alignment readable. */
function displayWidth(s: string): number {
  let w = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    w += c < 0x80 ? 1 : 2;
  }
  return w;
}

/** Right-pad (or left-pad for right-aligned) a string to a given
 *  display width with spaces. Truncates if input exceeds the
 *  requested width — better a clean cut than a misaligned column. */
function padCell(s: string, width: number, align: 'left' | 'right'): string {
  const w = displayWidth(s);
  if (w > width) {
    // Truncate at width-1 and append '…' (1 display unit) so the
    // cell still fits. Char-by-char to honour display width.
    let acc = 0;
    let cut = s.length;
    for (let i = 0; i < s.length; i++) {
      const cw = s.charCodeAt(i) < 0x80 ? 1 : 2;
      if (acc + cw > width - 1) {
        cut = i;
        break;
      }
      acc += cw;
    }
    return align === 'right' ? '…' + s.slice(0, cut) : s.slice(0, cut) + '…';
  }
  const pad = ' '.repeat(width - w);
  return align === 'right' ? pad + s : s + pad;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Markdown                                                                  */
/* ────────────────────────────────────────────────────────────────────────── */

/** Escape a cell for md table use. `|` is the column separator and
 *  must be escaped to `\|` (or the cell wrapped in backticks). We
 *  use backtick-wrapping when the cell already contains a backtick
 *  to avoid clashing; otherwise `\` escape. Newlines are squashed
 *  by `stripNewlines` first. */
function mdEscape(s: string): string {
  const flat = stripNewlines(s);
  if (flat.includes('`')) {
    return flat.replace(/\|/g, '\\|');
  }
  if (flat.includes('|')) {
    return `\`${flat}\``;
  }
  return flat;
}

/** Render the snapshot as a GitHub-flavoured markdown table. Right-aligned
 *  columns use the `:--` reversed form so the rendered output respects
 *  numeric alignment. */
export function formatMarkdown(snapshot: ExportSnapshot): string {
  const cols = snapshot.columns;
  if (cols.length === 0) return '';
  const rows = snapshot.repos;

  const header = `| ${cols.map((c) => mdEscape(c.label)).join(' | ')} |`;
  const sep = `| ${cols
    .map((c) => (c.alignment === 'right' ? '----:' : '----'))
    .join(' | ')} |`;
  const body = rows.map(
    (r) =>
      `| ${cols
        .map((c) => {
          const v = c.get(r);
          return mdEscape(v === null || v === undefined ? '' : String(v));
        })
        .join(' | ')} |`,
  );
  return [header, sep, ...body].join('\n');
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CSV (RFC 4180 flavour)                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

/** Escape a CSV field per RFC 4180: wrap in double quotes if the
 *  field contains a comma, double-quote, CR, or LF; double any
 *  embedded quotes. We always quote every field — easier to reason
 *  about than "quote if needed", and the size cost is trivial for
 *  personal-data-sized exports. */
function csvEscape(s: string): string {
  const flat = stripNewlines(s);
  return `"${flat.replace(/"/g, '""')}"`;
}

/** Render the snapshot as CRLF-separated rows (RFC 4180 expects
 *  CRLF line endings — Excel / Google Sheets / Numbers all accept
 *  this; most unix tools handle it transparently). Empty rows
 *  produce an empty header line, not a single-column row. */
export function formatCsv(snapshot: ExportSnapshot): string {
  const cols = snapshot.columns;
  if (cols.length === 0) return '';
  const rows = snapshot.repos;

  const header = cols.map((c) => csvEscape(c.label)).join(',');
  const body = rows.map((r) =>
    cols
      .map((c) => {
        const v = c.get(r);
        return csvEscape(v === null || v === undefined ? '' : String(v));
      })
      .join(','),
  );
  return [header, ...body].join('\r\n');
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Plain text (fixed-width columns)                                          */
/* ────────────────────────────────────────────────────────────────────────── */

/** Per-column display width. The strategy: compute the max content
 *  width per column (header label + every cell), capped at a sane
 *  upper bound so a single insanely long description doesn't blow
 *  the whole table. */
const TXT_MAX_COL_WIDTH = 40;

function columnWidth(col: ExportColumn, rows: readonly RepoSummary[]): number {
  const labelW = displayWidth(col.label);
  const maxCellW = rows.reduce((acc, r) => {
    const v = col.get(r);
    const s = v === null || v === undefined ? '' : String(v);
    return Math.max(acc, displayWidth(s));
  }, 0);
  return Math.min(TXT_MAX_COL_WIDTH, Math.max(labelW, maxCellW));
}

/** Render the snapshot as fixed-width plain text. The header is
 *  always rendered even when there are zero rows — that way the
 *  user gets a clear "the table is empty" shape rather than a
 *  blank page. */
export function formatTxt(snapshot: ExportSnapshot): string {
  const cols = snapshot.columns;
  if (cols.length === 0) return '';
  const rows = snapshot.repos;

  const widths = cols.map((c) => columnWidth(c, rows));
  const headerCells = cols.map((c, i) => padCell(c.label, widths[i]!, c.alignment));
  const bodyRows = rows.map((r) =>
    cols.map((c, i) => {
      const v = c.get(r);
      const s = v === null || v === undefined ? '' : String(v);
      // Strip newlines BEFORE width measurement so a multi-line
      // description doesn't blow the column budget.
      const flat = stripNewlines(s);
      return padCell(flat, widths[i]!, c.alignment);
    }),
  );

  return [headerCells.join('  '), ...bodyRows.map((cells) => cells.join('  '))].join('\n');
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Dispatcher (used by the dialog preview / deliver layer)                   */
/* ────────────────────────────────────────────────────────────────────────── */

/** Format the snapshot in the requested format. The dispatcher is
 *  intentionally trivial — see the file-level comment for why we
 *  keep the three formatters as separate functions. */
export function formatExport(snapshot: ExportSnapshot): string {
  switch (snapshot.format) {
    case 'md':
      return formatMarkdown(snapshot);
    case 'csv':
      return formatCsv(snapshot);
    case 'txt':
      return formatTxt(snapshot);
  }
}

export type { ExportFormat };