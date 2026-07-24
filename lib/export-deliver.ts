/**
 * IF-22-03 — client-side export delivery layer.
 *
 * Three concerns, one module:
 *
 *   1. **Tail line** — append the ISO 8601 export time to a
 *      formatted string. Done HERE (not in the formatters) because
 *      the time is a property of "when the user clicked export",
 *      not of the data; keeping formatters time-free makes them
 *      diffable across renders in tests and previews.
 *
 *   2. **Filename** — `gh-curio-repos-YYYY-MM-DD.{ext}` derived
 *      from the current local date. The date uses local time (not
 *      UTC) because that's what the user sees on the calendar;
 *      a user exporting "today" at 11pm should get today's date,
 *      not tomorrow's UTC date.
 *
 *   3. **Browser delivery** — copy to clipboard + trigger download.
 *      Both are best-effort with explicit failure surfaces; the
 *      dialog renders a toast / inline error rather than throwing
 *      on a permission rejection or missing API.
 *
 * The browser-API helpers (`copyToClipboard`, `downloadText`) are
 * thin wrappers that catch every error and return a structured
 * result. The dialog calls these and renders the appropriate
 * success / error branch — no try/catch sprinkled in UI code.
 */
import type { ExportFormat } from './export-snapshot';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Tail line                                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

/** Format the export time as `YYYY-MM-DDTHH:MM:SSZ` — strict ISO 8601
 *  with `Z` suffix (UTC). The leading `Z` makes the timezone
 *  unambiguous: a parser that doesn't read the suffix still
 *  knows it's UTC because of the `Z`. */
function formatIsoUtc(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`
  );
}

/**
 * Append the export-time tail line in a format-appropriate way.
 *
 * The tail line is prefixed with `> ` for md (blockquote syntax,
 * visually distinct in the rendered table) and bare for csv / txt.
 * CSV gets a quoted single-column row so it doesn't break header
 * column-count parity for spreadsheet parsers; tools that can't
 * handle a mismatched column count will surface the row as a
 * one-cell entry, which is the cleanest failure mode for a
 * "trailing metadata" pattern.
 */
export function appendExportTime(
  formatted: string,
  format: ExportFormat,
  now: Date = new Date(),
): string {
  const stamp = formatIsoUtc(now);
  switch (format) {
    case 'md':
      // Blank line + blockquote — keeps it visually separated
      // from the table even in raw form.
      return `${formatted}\n\n> 导出时间: ${stamp}`;
    case 'csv':
      // Single-column row. Mismatched column count is the
      // documented limitation — see the function comment.
      return `${formatted}\r\n"导出时间: ${stamp}"`;
    case 'txt':
      // Bare line, prefixed with `> ` to mirror md.
      return `${formatted}\n> 导出时间: ${stamp}`;
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Filename                                                                  */
/* ────────────────────────────────────────────────────────────────────────── */

/** Build the canonical export filename. Uses LOCAL date — see the
 *  module-level note about why local time, not UTC, for the
 *  filename's date segment. */
export function buildExportFilename(
  format: ExportFormat,
  now: Date = new Date(),
): string {
  const d = now;
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `gh-curio-repos-${date}.${format}`;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Browser delivery                                                          */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Outcome of a clipboard / download attempt. The dialog maps these
 * to user-visible messages — the underlying call site stays a
 * straight-line `if/else`.
 */
export type DeliveryResult =
  | { ok: true }
  | { ok: false; reason: 'unsupported' | 'denied' | 'failed'; message: string };

/**
 * Copy `text` to the system clipboard via `navigator.clipboard`.
 *
 * **Why this exists as a wrapper** — three reasons:
 *   1. `navigator.clipboard` is `undefined` in non-secure contexts
 *      (http://, sandboxed iframes) and in older Safari. The dialog
 *      needs a graceful "fall back to download" branch.
 *   2. `writeText()` returns a promise that rejects on permission
 *      denial — we surface that as `{ ok: false, reason: 'denied' }`
 *      so the UI can offer the download alternative.
 *   3. Calling code should not import `navigator` directly — this
 *      module is the one place that touches the browser API,
 *      keeping the dialog component free of feature-detection noise.
 */
export async function copyToClipboard(text: string): Promise<DeliveryResult> {
  if (typeof navigator === 'undefined' || !navigator.clipboard) {
    return { ok: false, reason: 'unsupported', message: '当前环境不支持复制到剪切板' };
  }
  try {
    await navigator.clipboard.writeText(text);
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      reason: 'denied',
      message: `复制失败：${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

/**
 * Trigger a file download of `text` as `filename`. Pure browser API
 * — no server round-trip, no new tab, no popup blocker.
 *
 * The Blob MIME type is set per format so spreadsheet tools
 * (Excel, Numbers) can pick the right importer when the user
 * double-clicks the downloaded file.
 */
export function downloadText(
  text: string,
  filename: string,
  format: ExportFormat,
): DeliveryResult {
  if (typeof document === 'undefined') {
    return { ok: false, reason: 'unsupported', message: '当前环境不支持文件下载' };
  }
  const mime =
    format === 'csv'
      ? 'text/csv;charset=utf-8'
      : format === 'md'
        ? 'text/markdown;charset=utf-8'
        : 'text/plain;charset=utf-8';
  try {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    // Defer revoke past the click — Chromium needs the URL alive
    // long enough for the download to start. 0ms setTimeout is
    // enough; longer would leak.
    setTimeout(() => URL.revokeObjectURL(url), 0);
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      reason: 'failed',
      message: `下载失败：${e instanceof Error ? e.message : String(e)}`,
    };
  }
}