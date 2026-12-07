import type { AuditRecord } from './audit-log';

/**
 * IF-26-01 — RSS 2.0 feed generation (pure, no IO, no React).
 *
 * Three pure functions that together turn `AuditRecord[]` (newest-first) into
 * a standards-compliant RSS 2.0 XML document:
 *
 *   - `escapeXml(s)`              — XML 1.0 character escaping for tag bodies
 *                                   and attributes.
 *   - `auditRecordToItem(rec)`    — map one audit record to an `<item>` block.
 *                                   We deliberately keep item fields minimal
 *                                   (title + pubDate + link + guid) per
 *                                   UC-21-01 — notes / readme / description
 *                                   are NEVER exposed through the feed.
 *   - `generateFeedXml(opts)`     — assemble the full `<rss version="2.0">`
 *                                   envelope with channel metadata + items.
 *
 * The actual Route Handler lives at `app/feed.xml/route.ts`; this module is
 * deliberately free of Next.js / Node FS imports so it's trivially unit-
 * testable and reusable from server actions / scripts.
 *
 * ## Why we don't use a library
 *
 * The feed body is small and well-bounded; a few `<channel>` + `<item>`
 * stanzas. Pulling in `feed` (15+ transitive deps) for ~80 lines of straight
 * string concatenation is the wrong trade — it would also re-import its own
 * date / escape logic and drift away from ours over time. Anything more
 * elaborate (Atom 1.0, JSON Feed) is parked in IF-26-01 优化升级.
 */

const XML_PROLOGUE = '<?xml version="1.0" encoding="UTF-8"?>\n';

/**
 * RFC 3986 / RFC 3987 date for RSS `<pubDate>` and `<lastBuildDate>`. RFC 822
 * (`Sun, 19 Aug 2026 12:34:56 GMT`) is what RSS 2.0 actually mandates, so we
 * emit that. Falls back to the epoch string when `d` is invalid — RSS readers
 * still parse the timestamp; we never want to throw from this helper.
 */
function toRfc822(d: Date | string): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return new Date(0).toUTCString();
  return date.toUTCString();
}

/**
 * XML 1.0 character escaping. Mandatory for `<title>`, `<link>`, `<guid>`,
 * `<description>` — anything that goes inside a tag body or attribute.
 *
 * We also strip the XML 1.0 illegal control character range (`#x00..#x1F`
 * minus tab/CR/LF) so a corrupt audit line containing a stray ``
 * cannot break the feed document. RSS readers are forgiving but XML parsers
 * are not.
 */
export function escapeXml(input: string | null | undefined): string {
  if (input === null || input === undefined) return '';
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    // Strip C0 controls except tab(0x09), LF(0x0A), CR(0x0D).
    if (ch < 0x20 && ch !== 0x09 && ch !== 0x0a && ch !== 0x0d) continue;
    switch (ch) {
      case 0x26: out += '&amp;'; break;   // & first to avoid double-escaping
      case 0x3c: out += '&lt;'; break;
      case 0x3e: out += '&gt;'; break;
      case 0x22: out += '&quot;'; break;
      case 0x27: out += '&apos;'; break;
      default: out += input[i];
    }
  }
  return out;
}

/** One rendered `<item>` block. Kept minimal per UC-21-01. */
export interface FeedItem {
  title: string;
  pubDate: string;
  link: string;
  guid: string;
}

/**
 * Map one `AuditRecord` to a feed item. The shape is deliberately narrow:
 *
 *   - title: `[<action>] <slug>` — for `addRepo` with slug `vercel/next.js`
 *     this reads `[addRepo] vercel/next.js`. Records without a slug just
 *     show `[<action>]`.
 *   - pubDate: ISO `ts` → RFC 822 (`<pubDate>` requires the older format).
 *   - link: `/repos/<slug>` for repo-bearing actions, falls back to `/`.
 *   - guid: same as link, with `isPermaLink="false"` so the reader doesn't
 *     dedupe across `updateRepoTags` / `addRepo` for the same slug.
 *
 * `notes` / `readme` / `description` are NEVER read here — privacy boundary.
 */
export function auditRecordToItem(rec: AuditRecord): FeedItem {
  const title = rec.slug ? `[${rec.action}] ${rec.slug}` : `[${rec.action}]`;
  const link = rec.slug ? `/repos/${rec.slug}` : '/';
  return {
    title,
    pubDate: toRfc822(rec.ts),
    link,
    guid: `${rec.action}:${rec.slug ?? '_'}:${rec.ts}`,
  };
}

/**
 * Inputs to the top-level feed generator. `baseUrl` is used to fully-qualify
 * the channel `<link>` so RSS readers can resolve it from the `Origin`
 * header. `now` is exposed for deterministic tests — production callers pass
 * `new Date()` (or the request's `Date` header).
 */
export interface FeedOptions {
  /** Allowed action filter. The route handler passes the user's
   *  `rss.actions` config here. Empty = nothing matches → empty channel. */
  actions: readonly string[];
  /** Absolute base URL for the channel `<link>` (e.g.
   *  `http://localhost:3636`). No trailing slash. */
  baseUrl: string;
  /** Records to render, in any order. Filtered by `actions`, collapsed to
   *  one item per (action, slug), sorted newest-first, then capped by
   *  `limit` — all of that happens here, so callers may pass the whole
   *  matching history. */
  records: readonly AuditRecord[];
  /** Max `<item>` entries. Omit for no cap. */
  limit?: number;
  /** Override "now" for tests. */
  now?: Date;
}

const EMPTY_ITEM = '    <item></item>';

function renderItem(item: FeedItem): string {
  // guid isPermaLink="false" so readers don't dedupe across actions.
  return [
    '    <item>',
    `      <title>${escapeXml(item.title)}</title>`,
    `      <pubDate>${escapeXml(item.pubDate)}</pubDate>`,
    `      <link>${escapeXml(item.link)}</link>`,
    `      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>`,
    '    </item>',
  ].join('\n');
}

/** Epoch ms for an audit `ts`; unparseable timestamps sort oldest (they
 *  render as the epoch via {@link toRfc822} anyway). */
function timeOf(ts: string): number {
  const t = Date.parse(ts);
  return Number.isNaN(t) ? 0 : t;
}

/**
 * Build a complete RSS 2.0 document. Output starts with the XML prolog and
 * is newline-terminated so HTTP middleware that buffers lines doesn't get
 * tripped up.
 *
 * Channel-level fields:
 *   - title: "gh-curio activity" (matches the `<head>` link title)
 *   - link: `<baseUrl>/` — where RSS readers will send users who click through
 *   - description: short tagline
 *   - language: "zh-cn" (the app's default locale)
 *   - lastBuildDate: `now` in RFC 822
 *
 * ## De-duplication: one item per (action, slug), oldest wins
 *
 * The audit log records every *attempt*, and nothing stops the same repo
 * from being added again (`addRepoAction` upserts and logs a fresh
 * `addRepo` row), so a raw event stream shows `pstack` three times. The
 * first time a repo enters the library is the meaningful event, so for each
 * (action, slug) pair we keep the **oldest** matching record — its `ts`
 * becomes the item's `pubDate` and guid.
 *
 * Keying on action + slug (not slug alone) keeps multi-action configs
 * useful: with `rss.actions: ['addRepo', 'updateRepoTags']` a repo still
 * gets one first-add item and one first-tag-edit item instead of only
 * whichever happened first. Slug-less records can't collide and pass
 * through untouched.
 *
 * Items are then sorted newest-first by `ts` and capped at `limit`, so the
 * feed is "the most recent N first-occurrences".
 *
 * Returns an empty `<channel></channel>` when `records` is empty or when no
 * record's `action` is in `actions` — RSS 2.0 explicitly allows this.
 */
export function generateFeedXml(opts: FeedOptions): string {
  const { actions, baseUrl, records, limit, now = new Date() } = opts;
  const allowed = new Set(actions);

  const oldestByKey = new Map<string, AuditRecord>();
  const slugless: AuditRecord[] = [];
  for (const r of records) {
    if (!allowed.has(r.action)) continue;
    if (!r.slug) {
      slugless.push(r);
      continue;
    }
    const key = `${r.action} ${r.slug}`;
    const prev = oldestByKey.get(key);
    if (!prev || timeOf(r.ts) < timeOf(prev.ts)) oldestByKey.set(key, r);
  }

  const deduped = [...oldestByKey.values(), ...slugless].sort(
    (a, b) => timeOf(b.ts) - timeOf(a.ts),
  );
  const items = (limit === undefined ? deduped : deduped.slice(0, limit)).map(
    auditRecordToItem,
  );

  const channelLink = `${baseUrl.replace(/\/$/, '')}/`;

  // We intentionally omit the (technically required) `<description>` item
  // element inside `<item>` — items are minimal by UC-21-01 design.
  const itemXml = items.length === 0 ? `    ${EMPTY_ITEM}` : items.map(renderItem).join('\n');

  return [
    XML_PROLOGUE,
    '<rss version="2.0">',
    '  <channel>',
    '    <title>gh-curio activity</title>',
    `    <link>${escapeXml(channelLink)}</link>`,
    '    <description>Activity feed for gh-curio</description>',
    '    <language>zh-cn</language>',
    `    <lastBuildDate>${escapeXml(toRfc822(now))}</lastBuildDate>`,
    itemXml,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}