/**
 * `GET /api/export?format=csv|json` — download the entire library.
 *
 * Browser-direct: visit the URL and the response's `Content-Disposition:
 * attachment` header triggers a file download with `gh-curio-repos-YYYY-MM-DD.{format}`
 * as the default filename.
 *
 *   `?format=csv`   → `text/csv; charset=utf-8`, RFC 4180 rows
 *   `?format=json`  → `application/json; charset=utf-8`, wrapped shape
 *   anything else   → falls back to `json` (and `parseExportFormat` honors this)
 *
 * The CSV / JSON serialization helpers live in `lib/export.ts` so the
 * (slightly tricky) escaping rules can be unit-tested without standing up
 * a Next.js runtime. This file is intentionally a thin shell.
 */

import { readAllFullFrontmatter } from '@/lib/repo-store';
import {
  exportFilename,
  formatFromRequest,
  reposToCsv,
  reposToJson,
  type ExportFormat,
} from '@/lib/export';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Per-format response headers. Kept as a small const map so the switch
 *  in `GET` is one obvious line. */
const HEADERS: Record<ExportFormat, { contentType: string; disposition: (name: string) => string }> = {
  csv: {
    contentType: 'text/csv; charset=utf-8',
    disposition: (name) => `attachment; filename="${name}"`,
  },
  json: {
    contentType: 'application/json; charset=utf-8',
    disposition: (name) => `attachment; filename="${name}"`,
  },
};

export async function GET(req: Request): Promise<Response> {
  const format = formatFromRequest(req);
  const repos = await readAllFullFrontmatter();
  const filename = exportFilename(format);

  if (format === 'csv') {
    // Prefix the BOM so Excel reliably auto-detects UTF-8 on Windows
    // (without it, non-ASCII titles render as mojibake). macOS Numbers
    // and Google Sheets both handle the BOM just fine.
    const body = '﻿' + reposToCsv(repos);
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': HEADERS.csv.contentType,
        'Content-Disposition': HEADERS.csv.disposition(filename),
        // No-store: the export is a snapshot, never reuse a cached copy.
        'Cache-Control': 'no-store',
      },
    });
  }

  const body = JSON.stringify(reposToJson(repos), null, 2);
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': HEADERS.json.contentType,
      'Content-Disposition': HEADERS.json.disposition(filename),
      'Cache-Control': 'no-store',
    },
  });
}
