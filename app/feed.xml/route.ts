import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '@/lib/config';
import { readAudit, type AuditAction } from '@/lib/audit-log';
import { generateFeedXml } from '@/lib/rss';
import { auditLogPath, rssCachePath } from '@/lib/path';
import { startRssCacheInvalidator, invalidateRssCache } from '@/lib/rss-cache-invalidator';

/**
 * IF-26-01 / UC-21-01 — `GET /feed.xml` (RSS 2.0 activity feed).
 *
 * Public, no auth (N-3: single-user local app — assumes intranet / VPN
 * deployment). Returns 404 when `config.rss.enabled === false`.
 *
 * Flow:
 *   1. Load effective config → read `rss.enabled` + `rss.actions`.
 *   2. Disabled → 404.
 *   3. Check disk cache at `$USER_ROOT/.cache/feed.xml`. Hit → return as-is.
 *   4. Cache miss → read the audit records whose action is in
 *      `rss.actions`, render via `lib/rss.ts:generateFeedXml` (which keeps
 *      the oldest record per (action, slug) and caps at
 *      {@link FEED_ITEM_LIMIT}), write to cache, return.
 *   5. Errors anywhere fall back to an empty channel rather than 500-ing;
 *      RSS readers are forgiving and a transient IO blip shouldn't break
 *      the user's subscription.
 *
 * The on-disk cache is invalidated by `lib/rss-cache-invalidator.ts` which
 * watches `.audit-log.jsonl` via `fs.watch`. We also kick the invalidator
 * here on a fresh write (defensive — covers the append → fs.watch race).
 *
 * `runtime = 'nodejs'` is mandatory because we read from the filesystem and
 * import server-only modules. `dynamic = 'force-dynamic'` ensures we never
 * get statically cached by Next.js — the cache is ours, not the framework's.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * How many `<item>` entries the feed carries.
 *
 * Applied by `generateFeedXml` **after** the action filter and the
 * per-(action, slug) de-duplication, so the feed is always the 20 most
 * recent *first* occurrences. That is why the read below asks for the
 * whole matching history rather than 20 rows: a repo re-added several
 * times collapses to its first add, and that first add may be older than
 * the newest 20 raw events.
 */
const FEED_ITEM_LIMIT = 20;

function deriveBaseUrl(req: Request): string {
  // Prefer the explicit override; fall back to the request's origin. In dev
  // (no env), the request URL is enough — typically `http://localhost:3636`.
  const envBase = process.env.NEXT_PUBLIC_BASE_URL;
  if (envBase) return envBase.replace(/\/$/, '');
  try {
    const u = new URL(req.url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return 'http://localhost:3636';
  }
}

async function tryReadCache(): Promise<string | null> {
  try {
    return await fs.readFile(rssCachePath(), 'utf8');
  } catch {
    return null;
  }
}

async function writeCache(xml: string): Promise<void> {
  const file = rssCachePath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fs.writeFile(tmp, xml, 'utf8');
    await fs.rename(tmp, file);
  } catch {
    await fs.unlink(tmp).catch(() => {});
  }
}

export async function GET(req: Request): Promise<Response> {
  // Boot the audit-log watcher on first request so HMR doesn't keep the
  // stale handler around. Idempotent — subsequent calls are no-ops.
  startRssCacheInvalidator();

  // Config failures must not 500 — fall back to defaults (rss enabled,
  // addRepo only).
  let enabled = true;
  let actions: readonly AuditAction[] = ['addRepo'];
  try {
    const cfg = await loadConfig();
    enabled = cfg.rss.enabled;
    actions = cfg.rss.actions;
  } catch {
    // best-effort; fall through with defaults
  }

  if (!enabled) {
    return new Response('RSS feed disabled', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  // Cache hit?
  const cached = await tryReadCache();
  if (cached) {
    return new Response(cached, {
      status: 200,
      headers: {
        'Content-Type': 'application/rss+xml; charset=utf-8',
        // 60s soft cap so a misbehaving RSS reader can't pin a stale file
        // for too long. The watcher invalidates sooner on real changes.
        'Cache-Control': 'public, max-age=60',
      },
    });
  }

  // Cache miss — generate. Read audit log defensively; missing / unreadable
  // log is a valid RSS 2.0 empty channel, not an error. We read the whole
  // matching history (the live log is rotated at 10 MB) and let
  // `generateFeedXml` collapse re-adds to their first occurrence before
  // capping at FEED_ITEM_LIMIT — see the note on that constant.
  let records: Awaited<ReturnType<typeof readAudit>> = [];
  try {
    records = await readAudit({ actions, limit: Number.MAX_SAFE_INTEGER });
  } catch {
    records = [];
  }

  const xml = generateFeedXml({
    actions,
    baseUrl: deriveBaseUrl(req),
    records,
    limit: FEED_ITEM_LIMIT,
  });

  // Write cache + schedule invalidation as a defensive belt-and-braces.
  // The watcher's debounce handles the common case; this covers races
  // where the append happened but the fs.watch event hasn't fired yet.
  await writeCache(xml);
  invalidateRssCache();

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=60',
    },
  });
}

// Audit log path is referenced implicitly via readAudit — keep an import
// so a future logger / metrics hook has the symbol handy.
void auditLogPath;