import fs from 'node:fs/promises';
import path from 'node:path';
import { createGzip } from 'node:zlib';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { refreshLogArchiveDir, refreshLogPath } from './path';

/**
 * IF-25-02 — append-only refresh log (UC-01-04 升级,2026-08-05 flesh).
 *
 * Every refresh outcome — whether triggered by the in-process daemon
 * (IF-25-01), a manual "Refresh" click on the detail page, or the admin
 * "Refresh All Stale Now" button (IF-25-03) — records one line to
 * `$USER_ROOT/.refresh-log.jsonl`. The admin `/admin/refresh` page reads it
 * newest-first for its viewer / filter / status cards.
 *
 * ## Why JSONL + append
 *
 * Mirror of `lib/audit-log.ts` — one JSON object per line, POSIX
 * `O_APPEND` atomicity guarantees that a concurrent append never corrupts a
 * prior record (lines well below `PIPE_BUF`), and a partially-written
 * trailing line is skipped on read. No lock needed for the append path.
 *
 * ## Rotation
 *
 * When the live file grows past {@link MAX_BYTES} (1MB) we gzip it to
 * `$USER_ROOT/.refresh-log.archive/<ts>.jsonl.gz` and start a fresh live
 * file. Reads only look at the live file — archives are for manual
 * inspection only — which keeps the viewer query O(recent) and prevents
 * the table from ballooning across months of refreshes.
 *
 * ## Failure mode
 *
 * Logging is best-effort: `appendRefreshEntry` never throws. Losing a
 * refresh line must never break the actual refresh. Corrupt lines on read
 * are skipped.
 *
 * ## PII / secrets
 *
 * Callers MUST NOT pass GitHub tokens, LLM API keys, or raw HTTP response
 * bodies into `error` — the daemon surfaces friendly Chinese messages via
 * `lib/friendly-error.ts` before they reach this module.
 */

/** What kicked off the refresh. */
export type RefreshTrigger = 'daemon' | 'manual' | 'admin';

/** Why the refresh fired. Daemon uses the threshold + readme-rule reasons,
 *  manual / admin clicks are tagged separately so the viewer can show the
 *  reason column without ambiguity. */
export type RefreshReason =
  | 'fetchedAt>Nd'
  | 'readme-truncated'
  | 'size<5kb'
  | 'manual-click'
  | 'admin-batch';

/** One row of refresh-log.jsonl — see IF-25-02. */
export interface RefreshLogEntry {
  /** ISO timestamp of when the refresh finished (caller-supplied so this
   *  module stays deterministic in tests, mirroring `lib/audit-log.ts`). */
  ts: string;
  /** Who fired the refresh. */
  trigger: RefreshTrigger;
  /** Slug in `owner/name` form (matches `repo-store` conventions). */
  slug: string;
  /** Which rule picked this repo. */
  reason: RefreshReason;
  /** Whether the underlying refresh succeeded. */
  result: 'ok' | 'failed';
  /** Short, friendly error note when `result === 'failed'`. MUST NOT
   *  contain tokens, API keys, raw SDK errors, or stack traces. */
  error?: string;
  /** Total wall-clock duration of the refresh in milliseconds (GH fetch +
   *  readme write + info.json write). */
  durationMs: number;
  /** Optional: the threshold (days) that was in effect when the daemon
   *  picked this repo. Lets the viewer show "rule: fetchedAt > 7d" without
   *  re-deriving from env. Manual / admin clicks leave this unset. */
  thresholdDays?: number;
}

/** Rotate the live log to a gzip archive once it exceeds this many bytes.
 *  1MB chosen to match the spec's "rotate on size" trigger; small enough
 *  that a 6-month-old live file is still cheap to scan. */
export const MAX_BYTES = 1 * 1024 * 1024; // 1MB

/** Append one refresh record. Never throws. Rotates to a gzip archive first
 *  if the live file has grown past {@link MAX_BYTES}. */
export async function appendRefreshEntry(entry: RefreshLogEntry): Promise<void> {
  const file = refreshLogPath();
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await maybeRotate(file);
    await fs.appendFile(file, JSON.stringify(entry) + '\n', 'utf8');
  } catch {
    // Best-effort telemetry — losing a refresh line must not break the
    // refresh itself. See lib/audit-log.ts for the same swallow policy.
  }
}

/** Gzip-rotate the live file if it's over the size cap. */
async function maybeRotate(file: string): Promise<void> {
  let size = 0;
  try {
    size = (await fs.stat(file)).size;
  } catch {
    return; // no file yet → nothing to rotate
  }
  if (size < MAX_BYTES) return;
  const stamp = Date.now();
  const archiveDir = refreshLogArchiveDir();
  const archive = path.join(archiveDir, `${stamp}.jsonl.gz`);
  try {
    await fs.mkdir(archiveDir, { recursive: true });
    await pipeline(createReadStream(file), createGzip(), createWriteStream(archive));
    await fs.rm(file, { force: true });
  } catch {
    // If rotation fails, leave the file in place — better an oversized log
    // than a lost one.
  }
}

/** Fire-and-forget convenience: stamps `ts` with the current time and
 *  appends. Does not await (the caller — typically the daemon — must not
 *  block on telemetry). */
export function recordRefreshEntry(
  entry: Omit<RefreshLogEntry, 'ts'>,
): void {
  void appendRefreshEntry({ ts: new Date().toISOString(), ...entry });
}

/** Filters that narrow the live log read. All filters are AND-ed. */
export interface ReadRefreshOptions {
  /** Filter to this slug (exact match). */
  slug?: string;
  /** Earliest ts to include (inclusive). */
  sinceMs?: number;
  /** Latest ts to include (inclusive). */
  untilMs?: number;
  /** Filter to one result state. */
  result?: 'ok' | 'failed';
  /** Filter to one trigger source. */
  trigger?: RefreshTrigger;
  /** Max records to return (newest-first). Default 500. */
  limit?: number;
}

/**
 * Read the live refresh log, newest-first, applying optional filters.
 * Never throws — a missing / unreadable file returns `[]`, and corrupt
 * lines are skipped.
 */
export async function readRefreshEntries(
  opts: ReadRefreshOptions = {},
): Promise<RefreshLogEntry[]> {
  const file = refreshLogPath();
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch {
    return [];
  }
  const limit = opts.limit ?? 500;
  const out: RefreshLogEntry[] = [];
  const lines = raw.split('\n');
  for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
    const line = lines[i]!.trim();
    if (!line) continue;
    let entry: RefreshLogEntry;
    try {
      entry = JSON.parse(line) as RefreshLogEntry;
    } catch {
      continue; // skip torn / hand-edited line
    }
    if (!entry || typeof entry !== 'object' || !entry.ts || !entry.slug) continue;
    if (opts.slug && entry.slug !== opts.slug) continue;
    if (opts.result && entry.result !== opts.result) continue;
    if (opts.trigger && entry.trigger !== opts.trigger) continue;
    if (opts.sinceMs !== undefined || opts.untilMs !== undefined) {
      const t = Date.parse(entry.ts);
      if (Number.isNaN(t)) continue;
      if (opts.sinceMs !== undefined && t < opts.sinceMs) continue;
      if (opts.untilMs !== undefined && t > opts.untilMs) continue;
    }
    out.push(entry);
  }
  return out;
}

/** IF-25-02 优化升级 — cursor-paginated read for the admin refresh viewer
 *  (IF-25-03). Walks the full filtered log newest-first, slices the page.
 *  Page / size are clamped so an out-of-range URL param can't error or
 *  return an empty page — it lands on the nearest valid page. */
export interface ReadRefreshPageOptions {
  slug?: string;
  sinceMs?: number;
  untilMs?: number;
  result?: 'ok' | 'failed';
  trigger?: RefreshTrigger;
  /** 1-based page number (clamped). Default 1. */
  page?: number;
  /** Records per page (clamped to 1..200). Default 50. */
  size?: number;
}

export interface RefreshPageResult {
  entries: RefreshLogEntry[];
  total: number;
  page: number;
  size: number;
  pages: number;
}

export async function readRefreshPage(
  opts: ReadRefreshPageOptions = {},
): Promise<RefreshPageResult> {
  const all = await readRefreshEntries({
    ...opts,
    limit: Number.MAX_SAFE_INTEGER,
  });
  const total = all.length;
  const size = Math.min(Math.max(Math.trunc(opts.size ?? 50), 1), 200);
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(Math.max(Math.trunc(opts.page ?? 1), 1), pages);
  const start = (page - 1) * size;
  return { entries: all.slice(start, start + size), total, page, size, pages };
}

/** Aggregate counters for the status cards on `/admin/refresh`. Used to
 *  avoid re-fetching the log twice — the viewer already calls
 *  `readRefreshEntries` for its table, but the cards want a separate summary
 *  that can be computed in O(n) over the same in-memory list. */
export interface RefreshSummary {
  total: number;
  ok: number;
  failed: number;
  /** Last successful refresh ISO ts. */
  lastOkAt?: string;
  /** Last failed refresh ISO ts. */
  lastFailedAt?: string;
}

export function summarizeRefreshEntries(
  entries: RefreshLogEntry[],
): RefreshSummary {
  let ok = 0;
  let failed = 0;
  let lastOkAt: string | undefined;
  let lastFailedAt: string | undefined;
  for (const entry of entries) {
    if (entry.result === 'ok') {
      ok++;
      if (!lastOkAt || entry.ts > lastOkAt) lastOkAt = entry.ts;
    } else {
      failed++;
      if (!lastFailedAt || entry.ts > lastFailedAt) lastFailedAt = entry.ts;
    }
  }
  return { total: entries.length, ok, failed, lastOkAt, lastFailedAt };
}
