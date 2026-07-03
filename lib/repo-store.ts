import fs from 'node:fs/promises';
import path from 'node:path';
import {
  atomicWrite,
  parseRepoMdOrThrow,
  readFileOrNull,
  serializeRepoMd,
  GitHubSourcedKeys,
  type GitHubSourcedKey,
  type RepoFrontmatter,
  type TagBuckets,
} from './frontmatter';
import { withFileLock } from './lock';
import {
  parseGitHubUrl,
  parseRepoFileName,
  repoAbsolutePath,
  repoFileName,
  repoSlug,
  trashPath,
  getRoot,
  getUserRoot,
  type RepoId,
} from './path';
import { runScraper, hasUserScraper } from './scraper';
import type { RepoMeta } from './github';
import { Lru } from './lru';
import { childLogger } from './logger';

/** Module-scoped pino child logger for repo-store events. */
const repoStoreLog = childLogger('repo-store');

/**
 * High-level CRUD for repo MD files. The user-facing `RepoSummary` / `RepoDoc`
 * shapes are intentionally denormalized (flat fields) so the table UI can render
 * them without traversing the full frontmatter every time.
 *
 * Operations are atomic and file-locked. Reads are NOT cached — we re-scan
 * the content directory each call. This is fine for the expected scale
 * (< 5k repos) and guarantees that an externally-edited file is reflected
 * immediately on the next request.
 */

export interface RepoSummary {
  slug: string;
  title: string;
  description: string;
  stars: number;
  forks?: number;
  language: string | null;
  tags: TagBuckets;
  reviewStatus: RepoFrontmatter['reviewStatus'];
  priority: RepoFrontmatter['priority'];
  confidence: RepoFrontmatter['confidence'];
  fetchedAt: string;
  /** ISO datetime when the repo was first created on GitHub. Empty string
   *  for very old MD files (pre-M2) that predate this field. */
  createdAt: string;
  /** Repository size in KB (from GitHub). Divide by 1024 for MB. */
  sizeKB?: number;
  license?: string | null;
  needsReview?: boolean;
  llmNeedsReview?: boolean;
}

export interface RepoDoc extends RepoSummary {
  url: string;
  body: string;
  forks: number;
  watchers: number;
  openIssues: number;
  defaultBranch: string;
  languages: Record<string, number>;
  license: string | null;
  createdAt: string;
  pushedAt: string;
  personalRating: number | null;
  relatedRepos: string[];
  references: { label: string; url: string }[];
  llmSuggestedTags?: RepoFrontmatter['llmSuggestedTags'];
  /** GitHub topics — kept off `RepoSummary` (table view) to avoid bloating
   *  the list payload. Used for re-tagging without a re-fetch. */
  topics: string[];
  /** First 2KB of README — input for the LLM tagger. Persisted so TTL
   *  cache hits in `addRepoAction` / `refreshRepoAction` can still re-run
   *  the tagger without hitting GitHub. */
  readme: string;
}

export interface NewRepoInput {
  url: string; // GitHub URL or owner/name
  // Pre-fetched GitHub metadata. If absent, the file is created with empty
  // GitHub-sourced fields and a subsequent refresh will populate them.
  scraped?: RepoMeta;
  // Optional pre-populated user fields (e.g., from AddRepo form)
  tags?: Partial<TagBuckets>;
  reviewStatus?: RepoFrontmatter['reviewStatus'];
  priority?: RepoFrontmatter['priority'];
  confidence?: RepoFrontmatter['confidence'];
  personalRating?: number | null;
  body?: string;
}

export interface RepoPatch {
  // Any subset of user-owned fields. GitHub-sourced fields are deliberately
  // not accepted here — use `refreshMeta` to update those.
  title?: string;
  description?: string;
  tags?: TagBuckets;
  reviewStatus?: RepoFrontmatter['reviewStatus'];
  priority?: RepoFrontmatter['priority'];
  confidence?: RepoFrontmatter['confidence'];
  personalRating?: number | null;
  relatedRepos?: string[];
  references?: { label: string; url: string }[];
  body?: string;
  llmNeedsReview?: boolean;
  llmSuggestedTags?: RepoFrontmatter['llmSuggestedTags'];
}

/** Minimal document shape fed to the full-text search index (see
 *  `lib/search.ts`). Kept intentionally tiny — it gets serialized to the
 *  client and re-indexed on every page load. The list view never displays
 *  the body, so we only carry it on the client to support matching; the
 *  rendered title/description still come from `RepoSummary`. */
export interface RepoSearchDoc {
  slug: string;
  title: string;
  description: string;
  /** Markdown note (a.k.a. body) — included so the user can find a repo by
   *  text they wrote in the note editor. */
  body: string;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  List                                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Read every `*.md` under `$USER_ROOT/repos/`, parse the frontmatter, and
 * return a denormalized `RepoSummary[]` (the shape the table UI consumes).
 *
 * Behavior:
 * - Missing `repos/` dir → returns `[]` (not an error).
 * - Corrupt files → skipped with a `console.warn` (single bad file must not
 *   break the whole list; see DA-5).
 * - 5-second TTL + LRU (size 1) cache. The cache is invalidated explicitly
 *   by `upsertRepo` / `patchRepo` / `deleteRepo` / `refreshMeta` so writes
 *   are visible immediately on the next call; the TTL is a backstop for
 *   edits made OUTSIDE the API (vim, our chokidar-style watcher in
 *   `lib/fs-watcher.ts`, etc.). 5s is short enough that a typing user
 *   won't notice staleness, long enough that a page-load storm (Next.js
 *   RSC re-render, table sort, filter change) collapses to one filesystem
 *   scan. The "edit MD externally → UI reflects" promise is preserved by
 *   the SSE bridge invalidating on the fs event — see `app/api/events`.
 * - Sort: `fetchedAt` desc (newest first); missing/empty `fetchedAt` sorts last.
 *
 * @example
 *   const repos = await listRepos();
 *   // => [{ slug: 'vercel/next.js', title: 'Next.js', stars: 128000, ... }, ...]
 *
 *   // In an RSC page:
 *   export default async function Page() {
 *     const repos = await listRepos();
 *     return <RepoTable data={repos} />;
 *   }
 */
/** TTL for the listRepos result cache. Short by design — see JSDoc above. */
const LIST_REPOS_TTL_MS = 5_000;
/** Single-slot cache. We never need more than one "full list" at a time. */
const listReposCache = new Lru<RepoSummary[]>({ max: 1, ttlMs: LIST_REPOS_TTL_MS });
const LIST_REPOS_KEY = 'default';

export async function listRepos(): Promise<RepoSummary[]> {
  const cached = listReposCache.get(LIST_REPOS_KEY);
  if (cached) return cached;
  const fresh = await readAllReposFromDisk();
  listReposCache.set(LIST_REPOS_KEY, fresh);
  return fresh;
}

/**
 * Read every `*.md` under `$USER_ROOT/repos/` and return the FULL frontmatter
 * (not the denormalized `RepoSummary` that `listRepos()` projects). Used by
 * the whole-library export endpoint (`app/api/export`), which needs to round-
 * trip `personalRating` / `references` / `relatedRepos` / `llmSuggestedTags` /
 * `topics` / `pushedAt` — fields that `RepoSummary` (the list view) doesn't
 * carry.
 *
 * Bypasses the `listRepos` result cache: that cache is keyed on the summary
 * shape, and re-using it would silently drop fields.
 *
 * - Missing `repos/` dir → returns `[]` (not an error).
 * - Corrupt files → skipped with a `repoStoreLog.warn` (single bad file must
 *   not break the whole export; same fail-soft policy as `listRepos`).
 * - Sort: `fetchedAt` desc (newest first), matching `listRepos`.
 */
export async function readAllFullFrontmatter(): Promise<RepoFrontmatter[]> {
  const dir = path.join(getUserRoot(), 'repos');
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const out: RepoFrontmatter[] = [];
  for (const entry of entries) {
    if (!entry.endsWith('.md')) continue;
    const abs = path.join(dir, entry);
    const raw = await readFileOrNull(abs);
    if (raw == null) continue;
    try {
      const { data } = parseRepoMdOrThrow(raw, abs);
      out.push(data);
    } catch (err) {
      repoStoreLog.warn(
        { file: abs, err: (err as Error).message },
        'skipping corrupt file (full frontmatter export)',
      );
    }
  }
  out.sort((a, b) => (b.fetchedAt || '').localeCompare(a.fetchedAt || ''));
  return out;
}

/**
 * Bypass the cache and re-scan the directory. Used internally by the
 * write paths (upsertRepo / patchRepo / deleteRepo / refreshMeta) before
 * they re-populate the cache with fresh data, and exposed for tests that
 * need to assert on disk state without going through `listRepos`.
 *
 * Reads every `.md` under `$USER_ROOT/repos/`, parses frontmatter, sorts by
 * `fetchedAt` desc. Missing dir → `[]`; corrupt files are warned-and-skipped.
 */
export async function readAllReposFromDisk(): Promise<RepoSummary[]> {
  const dir = path.join(getUserRoot(), 'repos');
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const out: RepoSummary[] = [];
  for (const entry of entries) {
    if (!entry.endsWith('.md')) continue;
    const abs = path.join(dir, entry);
    const raw = await readFileOrNull(abs);
    if (raw == null) continue;
    try {
      const { data } = parseRepoMdOrThrow(raw, abs);
      out.push(toSummary(data));
    } catch (err) {
      // Log and skip — corrupt files shouldn't break the whole list.
      repoStoreLog.warn(
        { file: abs, err: (err as Error).message },
        'skipping corrupt file',
      );
    }
  }
  out.sort((a, b) => (b.fetchedAt || '').localeCompare(a.fetchedAt || ''));
  return out;
}

/**
 * Invalidate the listRepos result cache. Called by every write path
 * (upsertRepo / patchRepo / deleteRepo / refreshMeta) so the next
 * `listRepos()` call sees the new state. Also exported so the SSE bridge
 * in `app/api/events` can invalidate on externally-detected fs events
 * (vim saves, Git-side renames, etc.) without waiting for the TTL.
 */
export function invalidateRepoListCache(): void {
  listReposCache.delete(LIST_REPOS_KEY);
}

/** Test-only: read the cache size (0 or 1) without modifying it. */
export function repoListCacheSize(): number {
  return listReposCache.size;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Search docs                                                                */
/* ────────────────────────────────────────────────────────────────────────── */

/** Single-slot cache for `getRepoSearchDocs()`. Mirrors `listReposCache`'s
 *  TTL + invalidation contract so write paths can blow both away together. */
const searchDocsCache = new Lru<RepoSearchDoc[]>({ max: 1, ttlMs: LIST_REPOS_TTL_MS });
const SEARCH_DOCS_KEY = 'default';

/**
 * Read every `*.md` under `$USER_ROOT/repos/` and return the minimal
 * `{slug, title, description, body}` shape the full-text search index needs.
 * Body is the markdown note (everything after the frontmatter).
 *
 * Kept separate from `listRepos()` because the list view does not need the
 * note text (and ships a much larger payload if it did). The two functions
 * are invalidated together by the write paths, so the search index stays
 * in sync with the displayed list.
 *
 * - Missing `repos/` dir → `[]`.
 * - Corrupt files → skipped (same fail-soft policy as `listRepos`).
 */
export async function getRepoSearchDocs(): Promise<RepoSearchDoc[]> {
  const cached = searchDocsCache.get(SEARCH_DOCS_KEY);
  if (cached) return cached;
  const fresh = await readAllSearchDocsFromDisk();
  searchDocsCache.set(SEARCH_DOCS_KEY, fresh);
  return fresh;
}

/** Invalidate the search-docs cache. Paired with `invalidateRepoListCache`
 *  by every write path so a single file edit refreshes both the list and
 *  the search index. */
export function invalidateSearchDocsCache(): void {
  searchDocsCache.delete(SEARCH_DOCS_KEY);
}

/** Test-only: read the search-docs cache size without modifying it. */
export function searchDocsCacheSize(): number {
  return searchDocsCache.size;
}

async function readAllSearchDocsFromDisk(): Promise<RepoSearchDoc[]> {
  const dir = path.join(getUserRoot(), 'repos');
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const out: RepoSearchDoc[] = [];
  for (const entry of entries) {
    if (!entry.endsWith('.md')) continue;
    const abs = path.join(dir, entry);
    const raw = await readFileOrNull(abs);
    if (raw == null) continue;
    try {
      const { data, content } = parseRepoMdOrThrow(raw, abs);
      out.push({
        slug: data.slug,
        title: data.title ?? '',
        description: data.description ?? '',
        body: content ?? '',
      });
    } catch (err) {
      repoStoreLog.warn(
        { file: abs, err: (err as Error).message },
        'skipping corrupt file (search docs)',
      );
    }
  }
  return out;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Get                                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Read a single repo's MD file and return the full `RepoDoc` (frontmatter +
 * body + topics + readme). Returns `null` if the file doesn't exist.
 *
 * @param slug  `owner/name` form, e.g. `"facebook/react"`. Owner / name may
 *              contain `.` / `_` / `-` but NOT `/` (which is the separator).
 *
 * @example
 *   const doc = await getRepo('facebook/react');
 *   if (doc) {
 *     console.log(doc.title, doc.body.length, doc.tags.shape);
 *   }
 *
 *   // In a Server Action:
 *   const doc = await getRepo(slug);
 *   if (!doc) throw new LlmUserError('NOT_FOUND', `未找到仓库 ${slug}`);
 */
export async function getRepo(slug: string): Promise<RepoDoc | null> {
  const id = slugToId(slug);
  const abs = repoAbsolutePath(id);
  const raw = await readFileOrNull(abs);
  if (raw == null) return null;
  const { data, content } = parseRepoMdOrThrow(raw, abs);
  return toDoc(data, content);
}

/** Same as `getRepo` but also returns the file path (for editor). */
export async function getRepoWithPath(slug: string): Promise<{ doc: RepoDoc; filePath: string } | null> {
  const id = slugToId(slug);
  const abs = repoAbsolutePath(id);
  const raw = await readFileOrNull(abs);
  if (raw == null) return null;
  const { data, content } = parseRepoMdOrThrow(raw, abs);
  return { doc: toDoc(data, content), filePath: abs };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Upsert                                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

/** Create or replace a repo file. */
export async function upsertRepo(input: NewRepoInput, body: string = ''): Promise<{ slug: string }> {
  const id = parseGitHubUrl(input.url);
  if (!id) throw new Error(`Invalid GitHub URL: ${input.url}`);
  const slug = repoSlug(id);

  const result = await withFileLock(repoAbsolutePath(id), async () => {
    // Try to preserve any existing user fields on re-import.
    const existing = await getRepo(slug);
    const front: RepoFrontmatter = existing
      ? mergeForUpsert(existing, input)
      : inputToFrontmatter(input, null);

    const content = body ?? input.body ?? '';
    await atomicWrite(repoAbsolutePath(id), serializeRepoMd(front, content));
    return { slug };
  });
  invalidateRepoListCache();
  invalidateSearchDocsCache();
  return result;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Patch                                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

export async function patchRepo(slug: string, patch: RepoPatch): Promise<void> {
  const id = slugToId(slug);
  await withFileLock(repoAbsolutePath(id), async () => {
    const abs = repoAbsolutePath(id);
    const raw = await readFileOrNull(abs);
    if (raw == null) throw new Error(`Repo not found: ${slug}`);
    const { data, content } = parseRepoMdOrThrow(raw, abs);
    const updated: RepoFrontmatter = {
      ...data,
      ...('title' in patch ? { title: patch.title ?? data.title } : {}),
      ...('description' in patch ? { description: patch.description ?? data.description } : {}),
      ...(patch.tags ? { tags: patch.tags } : {}),
      ...(patch.reviewStatus ? { reviewStatus: patch.reviewStatus } : {}),
      ...(patch.priority ? { priority: patch.priority } : {}),
      ...(patch.confidence ? { confidence: patch.confidence } : {}),
      ...('personalRating' in patch ? { personalRating: patch.personalRating } : {}),
      ...(patch.relatedRepos ? { relatedRepos: patch.relatedRepos } : {}),
      ...(patch.references ? { references: patch.references } : {}),
      ...('llmNeedsReview' in patch ? { llmNeedsReview: patch.llmNeedsReview } : {}),
      ...(patch.llmSuggestedTags ? { llmSuggestedTags: patch.llmSuggestedTags } : {}),
    };
    const newBody = patch.body ?? content;
    await atomicWrite(abs, serializeRepoMd(updated, newBody));
  });
  invalidateRepoListCache();
  invalidateSearchDocsCache();
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Delete                                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

export async function deleteRepo(slug: string, opts: { hard?: boolean } = {}): Promise<void> {
  const id = slugToId(slug);
  const abs = repoAbsolutePath(id);
  await withFileLock(abs, async () => {
    const raw = await readFileOrNull(abs);
    if (raw == null) return; // idempotent
    if (opts.hard) {
      await fs.unlink(abs);
    } else {
      await fs.mkdir(path.dirname(trashPath(abs)), { recursive: true });
      await fs.rename(abs, trashPath(abs));
    }
  });
  invalidateRepoListCache();
  invalidateSearchDocsCache();
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Trash (soft delete + restore + permanent purge)                           */
/* ────────────────────────────────────────────────────────────────────────── */

/** One soft-deleted repo as listed on the /trash page. */
export interface TrashedRepo {
  /** Canonical `owner/name` slug from the MD frontmatter. */
  slug: string;
  /** Epoch ms parsed from the filename suffix. Used to sort newest-first
   *  and to display "deleted N days ago" in the UI. */
  trashedAt: number;
  /** Absolute path to the trashed file. Useful for the row's "open" link
   *  or for tests that want to assert on disk state. */
  filePath: string;
  /** Parsed frontmatter (or null when the file is corrupt). Corrupt files
   *  are still listed so the user can purge them. */
  doc: RepoSummary | null;
}

/**
 * Enumerate every `*.md` under `$USER_ROOT/.trash/`, parse its frontmatter,
 * and return a `TrashedRepo[]` sorted newest-first.
 *
 * - Missing `.trash/` dir → returns `[]` (not an error).
 * - Corrupt files → included with `doc: null` so the user can still purge
 *   them from the UI; `trashedAt` is still derived from the filename.
 * - Foreign files (not matching `<owner>__<name>-<digits>.md`) → skipped.
 *   Guards against hand-placed or pre-feature files in `.trash/`.
 */
export async function listTrashedRepos(): Promise<TrashedRepo[]> {
  const dir = path.join(getUserRoot(), '.trash');
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const out: TrashedRepo[] = [];
  for (const entry of entries) {
    const { base, ts } = parseTrashFileName(entry);
    if (!base || ts == null) continue;
    const abs = path.join(dir, entry);
    const raw = await readFileOrNull(abs);
    if (raw == null) continue;
    let doc: RepoSummary | null = null;
    try {
      const { data } = parseRepoMdOrThrow(raw, abs);
      doc = toSummary(data);
    } catch (err) {
      repoStoreLog.warn(
        { file: abs, err: (err as Error).message },
        'trashed file has invalid frontmatter (still listed so user can purge)',
      );
    }
    out.push({ slug: doc?.slug ?? base.replace('__', '/'), trashedAt: ts, filePath: abs, doc });
  }
  out.sort((a, b) => b.trashedAt - a.trashedAt);
  return out;
}

/**
 * Move the most-recently-trashed file for `slug` from `.trash/` back into
 * `repos/`. Refuses to clobber an existing live file (a different repo may
 * have been imported in the meantime under the same slug).
 *
 * Idempotent for missing slugs — returns silently when nothing matches.
 *
 * @throws Error when a live file already exists at the target path, or when
 *         the slug is malformed.
 */
export async function restoreRepo(slug: string): Promise<void> {
  const id = slugToId(slug);
  const target = repoAbsolutePath(id);
  const match = await findTrashedFileForSlug(slug);
  if (!match) return; // idempotent
  await withFileLock(target, async () => {
    // Re-check the target after acquiring the lock — another writer might
    // have created it between `findTrashedFileForSlug` and now.
    try {
      await fs.access(target);
      throw new Error(
        `Cannot restore ${slug}: a repo already exists at ${target}. ` +
          `Delete or rename the live file first.`,
      );
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.rename(match, target);
  });
  invalidateRepoListCache();
  invalidateSearchDocsCache();
}

/**
 * Hard-delete the most-recently-trashed file for `slug` (irreversible —
 * no recovery afterwards). Idempotent: a missing slug is a no-op.
 *
 * Note: we lock on the *trash* file (not on `repos/...`) because that's
 * the asset being mutated, and `repos/` is not touched at all.
 */
export async function purgeTrashedRepo(slug: string): Promise<void> {
  // Validate the slug up front so a bad input throws the same kind of
  // `Invalid slug` error every other action does, not a quiet miss.
  slugToId(slug);
  const match = await findTrashedFileForSlug(slug);
  if (!match) return; // idempotent
  await withFileLock(match, async () => {
    // Re-resolve in case the file moved between the lookup and the lock
    // acquisition (paranoid; in practice only this action touches .trash/).
    const refreshed = await findTrashedFileForSlug(slug);
    if (!refreshed) return;
    try {
      await fs.unlink(refreshed);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  });
  // The list/search caches are unchanged — they only index live files.
}

/**
 * Find the newest trashed file matching `slug`. Returns the absolute path,
 * or `null` when no match exists.
 *
 * Slug matching prefers the MD frontmatter's `slug` field (authoritative),
 * falling back to the filename's `owner__name` base when the file is
 * corrupt and can't be parsed.
 */
async function findTrashedFileForSlug(slug: string): Promise<string | null> {
  const trashed = await listTrashedRepos();
  for (const t of trashed) {
    if (t.slug === slug) return t.filePath;
  }
  return null;
}

/**
 * Parse a trash filename of the form `<owner>__<name>-<digits>.md` and
 * recover the original base name (e.g. `facebook__react`) plus the embedded
 * timestamp. Returns `{ base: null, ts: null }` for anything else, which
 * `listTrashedRepos` treats as a non-trash file and skips.
 *
 * The regex anchors on `\d+` at the end so a repo name that happens to end
 * in digits (e.g. `lib__v2-2024`) still parses: the greedy numeric suffix
 * always wins because `trashPath()` always appends a real `Date.now()`
 * after a single `-`.
 */
function parseTrashFileName(
  filename: string,
): { base: string | null; ts: number | null } {
  const m = filename.match(/^(.+?)-(\d+)\.md$/);
  if (!m) return { base: null, ts: null };
  const ts = Number(m[2]);
  if (!Number.isFinite(ts) || ts <= 0) return { base: null, ts: null };
  return { base: m[1], ts };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Refresh (re-fetch GitHub data, preserve user fields)                     */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Refresh result. `renamedFrom` is set when the GitHub metadata indicates
 * the repo was renamed/transferred since the last refresh — the file has
 * been moved to the new slug and the frontmatter updated. Callers can use
 * it to navigate the UI to the new location.
 */
export interface RefreshMetaResult {
  changed: boolean;
  meta: RepoMeta;
  /** The OLD `owner/name` slug, set only when a rename was detected and
   *  the file was moved. Absent on a normal in-place refresh. */
  renamedFrom?: string;
}

export async function refreshMeta(slug: string): Promise<RefreshMetaResult> {
  const id = slugToId(slug);
  const result = await withFileLock(repoAbsolutePath(id), async () => {
    const oldAbs = repoAbsolutePath(id);
    const raw = await readFileOrNull(oldAbs);
    if (raw == null) throw new Error(`Repo not found: ${slug}`);
    const { data, content } = parseRepoMdOrThrow(raw, oldAbs);
    const meta = await runScraper(repoSlug(id));

    // Detect rename: GitHub returns the canonical html_url in `meta.url`.
    // If the owner/name there doesn't match the current local slug, the
    // repo was renamed (or transferred) since the last refresh and the
    // local file should follow. In production this is most commonly hit
    // when the GitHub API follows a 301 redirect from the old `repos.get`
    // URL — the scraper then returns metadata for the new owner/name.
    const newId = parseGitHubUrl(meta.url);
    if (!newId) {
      throw new Error(`Scraper returned invalid url: ${meta.url}`);
    }
    const renamed = newId.owner !== id.owner || newId.name !== id.name;
    const targetAbs = repoAbsolutePath(newId);

    const merged = mergeGitHubMeta(data, meta);
    if (renamed) {
      // Override the user-owned identity fields so the file points to
      // the new location. `readme` is GitHub-sourced but we set it
      // explicitly here to make the rename intent obvious (and to write
      // the new repo's README into the moved file).
      merged.slug = repoSlug(newId);
      merged.url = meta.url;
      merged.readme = meta.readme;
    }

    if (!renamed && JSON.stringify(merged) === JSON.stringify(data)) {
      return { changed: false, meta };
    }

    // If renamed, refuse to clobber a pre-existing file at the target
    // path — it might be a different repo the user is already tracking
    // (e.g. the same name re-forked under a new owner).
    if (renamed) {
      try {
        await fs.access(targetAbs);
        throw new Error(
          `Cannot rename ${repoSlug(id)} → ${repoSlug(newId)}: ` +
            `target file already exists at ${targetAbs}`,
        );
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }

    // Write to the new path first, then unlink the old path. The window
    // where both files exist is microseconds; the file lock on the OLD
    // path prevents concurrent writers from clobbering us mid-move.
    await atomicWrite(targetAbs, serializeRepoMd(merged, content));

    if (renamed) {
      try {
        await fs.unlink(oldAbs);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }

    return {
      changed: true,
      meta,
      ...(renamed ? { renamedFrom: repoSlug(id) } : {}),
    };
  });
  invalidateRepoListCache();
  invalidateSearchDocsCache();
  return result;
}

/** True if the active scraper is a user-supplied CLI script. */
export function isUsingCustomScraper(): boolean {
  return hasUserScraper();
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Helpers                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

function slugToId(slug: string): RepoId {
  const [owner, name] = slug.split('/');
  if (!owner || !name) throw new Error(`Invalid slug: ${slug}`);
  return { owner, name };
}

function toSummary(data: RepoFrontmatter): RepoSummary {
  return {
    slug: data.slug,
    title: data.title,
    description: data.description,
    stars: data.stars,
    forks: data.forks,
    language: data.language,
    tags: data.tags,
    reviewStatus: data.reviewStatus,
    priority: data.priority,
    confidence: data.confidence,
    fetchedAt: data.fetchedAt,
    createdAt: data.createdAt,
    sizeKB: data.sizeKB,
    license: data.license,
    needsReview: data.llmNeedsReview ?? false,
  };
}

function toDoc(data: RepoFrontmatter, content: string): RepoDoc {
  return {
    ...toSummary(data),
    url: data.url,
    body: content,
    forks: data.forks,
    watchers: data.watchers,
    openIssues: data.openIssues,
    defaultBranch: data.defaultBranch,
    languages: data.languages,
    license: data.license,
    createdAt: data.createdAt,
    pushedAt: data.pushedAt,
    personalRating: data.personalRating,
    relatedRepos: data.relatedRepos,
    references: data.references,
    llmSuggestedTags: data.llmSuggestedTags,
    topics: data.topics ?? [],
    readme: data.readme ?? '',
  };
}

function inputToFrontmatter(input: NewRepoInput, _existing: RepoDoc | null): RepoFrontmatter {
  const id = parseGitHubUrl(input.url);
  if (!id) throw new Error(`Invalid GitHub URL: ${input.url}`);
  const slug = repoSlug(id);

  // Seed GitHub-sourced fields from `input.scraped` if provided. Otherwise
  // leave them at their Zod defaults; a subsequent `refreshMeta` will populate.
  const s = input.scraped;
  return {
    slug,
    url: `https://github.com/${id.owner}/${id.name}`,
    title: s?.title ?? slug,
    description: s?.description ?? '',
    stars: s?.stars ?? 0,
    forks: s?.forks ?? 0,
    watchers: s?.watchers ?? 0,
    openIssues: s?.openIssues ?? 0,
    defaultBranch: s?.defaultBranch ?? 'main',
    language: s?.language ?? null,
    languages: s?.languages ?? {},
    license: s?.license ?? null,
    createdAt: s?.createdAt ?? '',
    pushedAt: s?.pushedAt ?? '',
    fetchedAt: s ? new Date().toISOString() : '',
    sizeKB: s?.sizeKB ?? 0,
    topics: s?.topics ?? [],
    readme: s?.readme ?? '',
    tags: {
      shape: input.tags?.shape ?? [],
      modality: input.tags?.modality ?? [],
      task: input.tags?.task ?? [],
      'domain-app': input.tags?.['domain-app'] ?? [],
    },
    reviewStatus: input.reviewStatus ?? 'new',
    priority: input.priority ?? 'P2',
    confidence: input.confidence ?? 'low',
    personalRating: input.personalRating ?? null,
    relatedRepos: [],
    references: [],
  };
}

function mergeTags(existing: TagBuckets, partial: Partial<TagBuckets>): TagBuckets {
  return {
    shape: partial.shape ?? existing.shape,
    modality: partial.modality ?? existing.modality,
    task: partial.task ?? existing.task,
    'domain-app': partial['domain-app'] ?? existing['domain-app'],
  };
}

/**
 * Merge logic for re-importing an existing repo. Preserves all user-owned
 * fields from `existing`, only applying fields explicitly present in `input`.
 * If `input.scraped` is provided, GitHub-sourced fields are refreshed; otherwise
 * they are left as-is. Title and description are preserved (user-editable) UNLESS
 * `input.scraped` is present, in which case the scraped values are seeded only
 * when the existing value is still the auto-generated slug placeholder.
 */
function mergeForUpsert(existing: RepoDoc, input: NewRepoInput): RepoFrontmatter {
  const s = input.scraped;
  // GitHub-sourced fields: refresh from `s` if provided, else keep existing.
  const githubFields = s
    ? {
        stars: s.stars,
        forks: s.forks,
        watchers: s.watchers,
        openIssues: s.openIssues,
        defaultBranch: s.defaultBranch,
        language: s.language,
        languages: s.languages,
        license: s.license,
        createdAt: s.createdAt,
        pushedAt: s.pushedAt,
        sizeKB: s.sizeKB,
        topics: s.topics ?? [],
        readme: s.readme ?? '',
        fetchedAt: new Date().toISOString(),
      }
    : {
        stars: existing.stars,
        forks: existing.forks,
        watchers: existing.watchers,
        openIssues: existing.openIssues,
        defaultBranch: existing.defaultBranch,
        language: existing.language,
        languages: existing.languages,
        license: existing.license,
        createdAt: existing.createdAt,
        pushedAt: existing.pushedAt,
        sizeKB: existing.sizeKB,
        topics: existing.topics ?? [],
        readme: existing.readme ?? '',
        fetchedAt: existing.fetchedAt,
      };

  // Title and description: if scraped is provided AND existing still has the
  // auto-generated slug placeholder, seed them. Otherwise preserve user edits.
  const title = s && (!existing.title || existing.title === existing.slug) ? s.title : existing.title;
  const description = s && !existing.description ? s.description : existing.description;

  return {
    slug: existing.slug,
    url: existing.url,
    title,
    description,
    ...githubFields,
    sizeKB: githubFields.sizeKB ?? 0,
    tags: input.tags ? mergeTags(existing.tags, input.tags) : existing.tags,
    reviewStatus: input.reviewStatus ?? existing.reviewStatus,
    priority: input.priority ?? existing.priority,
    confidence: input.confidence ?? existing.confidence,
    personalRating:
      input.personalRating === undefined ? existing.personalRating : input.personalRating,
    relatedRepos: existing.relatedRepos,
    references: existing.references,
    llmNeedsReview: existing.llmNeedsReview ?? false,
    llmSuggestedTags: existing.llmSuggestedTags,
  };
}

/**
 * Replace ONLY the GitHub-sourced fields on a frontmatter, leaving user fields
 * untouched. Used by `refreshMeta`.
 */
function mergeGitHubMeta(data: RepoFrontmatter, meta: RepoMeta): RepoFrontmatter {
  const out: RepoFrontmatter = { ...data };
  const updates: Record<GitHubSourcedKey, unknown> = {
    stars: meta.stars,
    forks: meta.forks,
    watchers: meta.watchers,
    openIssues: meta.openIssues,
    defaultBranch: meta.defaultBranch,
    language: meta.language,
    languages: meta.languages,
    license: meta.license,
    createdAt: meta.createdAt,
    pushedAt: meta.pushedAt,
    fetchedAt: new Date().toISOString(),
    sizeKB: meta.sizeKB,
    topics: meta.topics ?? [],
    readme: meta.readme ?? '',
  };
  for (const key of GitHubSourcedKeys) {
    (out as unknown as Record<string, unknown>)[key] = updates[key];
  }
  // Title and description are user-editable labels but seeded from GitHub on first import.
  // We do NOT overwrite them on refresh — only on initial upsert when they were empty.
  if (!out.title || out.title === out.slug) {
    out.title = meta.title;
  }
  if (!out.description) {
    out.description = meta.description;
  }
  return out;
}

// `parseRepoFileName` is exposed for tests that work with the filesystem directly.
export { parseRepoFileName, repoFileName };
