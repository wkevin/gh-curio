import fs from 'node:fs/promises';
import path from 'node:path';
import { createGzip } from 'node:zlib';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { auditLogPath } from './path';

/**
 * UC-09-05 — append-only audit log.
 *
 * Every write-path server action records one line to
 * `$USER_ROOT/.audit-log.jsonl` so the owner can reconstruct "what changed
 * when" without diffing git + frontmatter. The admin timeline
 * (`app/admin/audit/page.tsx`) reads it back newest-first with slug/action
 * filters.
 *
 * ## Why JSONL + append
 *
 * One JSON object per line means a concurrent append never corrupts a prior
 * record (POSIX guarantees atomicity for `O_APPEND` writes below `PIPE_BUF`
 * — our lines are tiny), and a partially-written trailing line is simply
 * skipped on read. No lock needed for the append path.
 *
 * ## Rotation
 *
 * When the live file grows past {@link MAX_BYTES} we gzip it to
 * `.audit-log.<ts>.jsonl.gz` and start a fresh live file. Reads only look at
 * the live file (archives are for cold storage / manual inspection), which
 * keeps the timeline query O(recent) rather than O(all history).
 *
 * ## Failure mode
 *
 * Auditing is best-effort: `appendAudit` never throws. Losing an audit line
 * must never break the user's actual write. Corrupt lines on read are
 * skipped.
 */

/** The set of write actions we audit. Keep in sync with the server-action
 *  hook sites. */
export type AuditAction =
  | 'addRepo'
  | 'deleteRepo'
  | 'restoreRepo'
  | 'purgeRepo'
  | 'updateRepoTags'
  | 'updateRepoNotes'
  | 'updateRepoStatus'
  | 'refreshRepo'
  | 'reSuggestTags'
  | 'addTag'
  | 'deleteTag'
  | 'moveTag'
  | 'updateTagNote';

export interface AuditRecord {
  /** ISO timestamp (caller supplies; kept out of this module so it stays
   *  deterministic in tests). */
  ts: string;
  action: AuditAction;
  /** Repo/tag slug the action targeted, when applicable. */
  slug?: string;
  /** Which fields changed (best-effort; e.g. `['tags']`). */
  fields?: string[];
  /** Client IP if known (from the request headers). */
  ip?: string;
  /** 'ok' | 'error' — whether the underlying action succeeded. */
  result: 'ok' | 'error';
  /** Short error note when `result === 'error'`. */
  error?: string;
}

/** Rotate the live log to a gzip archive once it exceeds this many bytes. */
export const MAX_BYTES = 10 * 1024 * 1024; // 10MB

/**
 * Append one audit record. Never throws. Rotates the file to a gzip archive
 * first if it has grown past {@link MAX_BYTES}.
 */
export async function appendAudit(record: AuditRecord): Promise<void> {
  const file = auditLogPath();
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await maybeRotate(file);
    await fs.appendFile(file, JSON.stringify(record) + '\n', 'utf8');
  } catch {
    // Best-effort telemetry — swallow so the real write isn't affected.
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
  // Name the archive with a monotonic-ish suffix. Timestamp comes from the
  // filesystem mtime so this module needs no clock (Date is banned in some
  // runtimes and keeps tests deterministic-ish).
  const stamp = Date.now();
  const archive = file.replace(/\.jsonl$/, `.${stamp}.jsonl.gz`);
  try {
    await pipeline(createReadStream(file), createGzip(), createWriteStream(archive));
    await fs.rm(file, { force: true });
  } catch {
    // If rotation fails, leave the file in place — better an oversized log
    // than a lost one.
  }
}

/**
 * Fire-and-forget convenience for server actions: stamps `ts` with the
 * current time and appends. Does not await (the caller shouldn't block on
 * telemetry). Defaults `result` to `'ok'`.
 */
export function recordAudit(
  action: AuditAction,
  extra: Omit<AuditRecord, 'ts' | 'action' | 'result'> & { result?: AuditRecord['result'] } = {},
): void {
  const { result = 'ok', ...rest } = extra;
  void appendAudit({ ts: new Date().toISOString(), action, result, ...rest });
}

export interface ReadAuditOptions {
  /** Filter to this action. */
  action?: AuditAction;
  /** Filter to this slug (exact match). */
  slug?: string;
  /** Max records to return (newest-first). Default 500. */
  limit?: number;
}

/**
 * Read the live audit log, newest-first, applying optional filters. Never
 * throws — a missing / unreadable file returns `[]`, and corrupt lines are
 * skipped.
 */
export async function readAudit(opts: ReadAuditOptions = {}): Promise<AuditRecord[]> {
  const file = auditLogPath();
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch {
    return [];
  }
  const limit = opts.limit ?? 500;
  const out: AuditRecord[] = [];
  const lines = raw.split('\n');
  // Walk from the end so we can stop early once we hit the limit.
  for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
    const line = lines[i]!.trim();
    if (!line) continue;
    let rec: AuditRecord;
    try {
      rec = JSON.parse(line) as AuditRecord;
    } catch {
      continue; // skip a torn / hand-edited line
    }
    if (!rec || typeof rec !== 'object' || !rec.action) continue;
    if (opts.action && rec.action !== opts.action) continue;
    if (opts.slug && rec.slug !== opts.slug) continue;
    out.push(rec);
  }
  return out;
}
