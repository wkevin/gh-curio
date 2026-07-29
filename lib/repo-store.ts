import fs from 'node:fs/promises';
import path from 'node:path';
import matter from 'gray-matter';
import {
  atomicWrite,
  readFileOrNull,
} from './frontmatter';
import { withFileLock } from './lock';
import {
  parseGitHubUrl,
  parseRepoDirName,
  parseRepoFileName,
  repoAbsolutePath,
  repoDirName,
  repoDirPath,
  repoFileName,
  repoInfoPath,
  repoNotesPath,
  repoReadmePath,
  repoSlug,
  trashPath,
  getUserRoot,
  type RepoId,
} from './path';
import { runScraper, hasUserScraper } from './scraper';
import {
  type RepoMeta,
  MAX_README_BYTES,
  README_TRUNCATED_MARKER,
} from './github';
import { Lru } from './lru';
import { childLogger } from './logger';
import {
  InfoSchema,
  type RepoInfo,
  type RepoInfoWithMtime,
} from './info-schema';
import {
  NotesSchema,
  isNotesEmpty,
  type RepoNotes,
} from './notes-schema';

/** Module-scoped pino child logger for repo-store events. */
const repoStoreLog = childLogger('repo-store');

/**
 * High-level CRUD for the per-repo `info.json` + `notes.md` + `readme.md`
 * triplet (M11-T1).
 *
 * The on-disk shape is now a **directory** per repo:
 *
 *   $USER_ROOT/repos/<owner>__<name>/
 *     ├── info.json     — GitHub-sourced facts (no user fields)
 *     ├── notes.md      — user/LLM derived frontmatter + body (optional)
 *     └── readme.md     — GitHub README full text (optional)
 *
 * Legacy flat `repos/<owner>__<name>.md` files are still **read** (with a
 * lazy migration that splits them into the new triplet on the first read),
 * but every write path lands in the new layout.
 *
 * Public API:
 * - `listRepos()` — denormalized list view, used by the home page table
 * - `getRepo()` / `getRepoWithPath()` — full doc, used by the detail page
 * - `upsertRepo()` — create or replace (called from addRepoAction)
 * - `patchRepo()` — partial update (tags / body / status / etc.)
 * - `deleteRepo()` — soft or hard delete
 * - `restoreRepo()` / `purgeTrashedRepo()` — soft-delete lifecycle
 * - `refreshMeta()` — re-fetch from GitHub, update info.json + readme.md only
 * - `writeRepoInfo` / `readRepoInfo` — lower-level triplet writers
 * - `writeRepoNotes` / `readRepoNotes` — same for the notes.md
 * - `writeRepoReadme` / `readRepoReadme` — same for the readme.md
 * - `hasNotes(slug)` — quick "does this repo have any user input?" check
 *
 * Operations are atomic (tmp + rename) and file-locked. Reads are NOT cached
 * — we re-scan the content directory each call. Fine for the expected
 * scale (< 5k repos) and guarantees externally-edited files are reflected
 * immediately on the next request. The 5s LRU cache in `listRepos()`
 * collapses page-load storms to a single filesystem scan.
 */

export interface RepoSummary {
  slug: string;
  title: string;
  description: string;
  stars: number;
  forks?: number;
  language: string | null;
  tags: RepoNotes['tags'];
  reviewStatus: RepoNotes['reviewStatus'];
  priority: RepoNotes['priority'];
  confidence: RepoNotes['confidence'];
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
  llmSuggestedTags?: RepoNotes['llmSuggestedTags'];
  /** GitHub topics — kept off `RepoSummary` (table view) to avoid bloating
   *  the list payload. Used for re-tagging without a re-fetch. */
  topics: string[];
  /** Full README text from `readme.md`. Falls back to the LLM-input seed
   *  (≤2KB) carried in `info.json` for pre-M11 repos that have not yet
   *  been refreshed — the full version lives in `readme.md` post-M11-T2. */
  readme: string;
}

export interface NewRepoInput {
  url: string; // GitHub URL or owner/name
  // Pre-fetched GitHub metadata. If absent, the file is created with empty
  // GitHub-sourced fields and a subsequent refresh will populate them.
  scraped?: RepoMeta;
  // Optional pre-populated user fields (e.g., from AddRepo form)
  tags?: Partial<RepoNotes['tags']>;
  reviewStatus?: RepoNotes['reviewStatus'];
  priority?: RepoNotes['priority'];
  confidence?: RepoNotes['confidence'];
  personalRating?: number | null;
  body?: string;
}

export interface RepoPatch {
  // Any subset of user-owned fields. GitHub-sourced fields are deliberately
  // not accepted here — use `refreshMeta` to update those.
  title?: string;
  description?: string;
  tags?: RepoNotes['tags'];
  reviewStatus?: RepoNotes['reviewStatus'];
  priority?: RepoNotes['priority'];
  confidence?: RepoNotes['confidence'];
  personalRating?: number | null;
  relatedRepos?: string[];
  references?: { label: string; url: string }[];
  body?: string;
  llmNeedsReview?: boolean;
  llmSuggestedTags?: RepoNotes['llmSuggestedTags'];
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
/*  Migration: flat .md → per-repo directory                                  */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Detect the legacy flat layout (`repos/<owner>__<name>.md`) and split it
 * into the new triplet on the first read. Idempotent: a no-op when the new
 * directory already exists OR the flat file is absent.
 *
 * Migration semantics (M11-T1):
 *
 *   1. `info.json` — all GitHub-sourced fields (including the legacy
 *      `readme` ≤2KB seed). The complete `readme.md` is filled in by
 *      M11-T2's separate `fetchRepoReadme` call; until then, `readme.md`
 *      is NOT created from this seed (the M11 spec says the seed is
 *      kept in `info.json.readme` for backward compatibility with the
 *      LLM-input path).
 *   2. `notes.md` — user/LLM fields (tags, reviewStatus, priority,
 *      confidence, personalRating, relatedRepos, references, llm*,
 *      body).
 *   3. The flat `<owner>__<name>.md` file is renamed into the new
 *      directory.
 *
 * Logs a single pino line per migrated file so an operator can see
 * progress in the dev-server stderr.
 */
async function migrateFlatIfPresent(slug: string): Promise<void> {
  const id = slugToId(slug);
  const flat = repoAbsolutePath(id);
  const dir = repoDirPath(id);

  // If the new directory already exists, nothing to do. (Either the user
  // already has the new layout, or a previous migration in the same
  // process handled this slug.)
  try {
    const stat = await fs.stat(dir);
    if (stat.isDirectory()) return;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }

  // No flat file? Nothing to migrate. (The user might have an empty
  // dir from a prior `writeRepoInfo` that got interrupted; let the
  // next write path fill it in.)
  const raw = await readFileOrNull(flat);
  if (raw == null) return;

  const parsed = matter(raw);
  const data = (parsed.data ?? {}) as Record<string, unknown>;

  // info.json — extract GitHub-sourced fields via the Zod schema so we
  // never carry an unknown key into the new layout.
  const infoCandidate = {
    slug: data.slug ?? slug,
    url: data.url,
    title: data.title,
    description: data.description,
    stars: data.stars,
    forks: data.forks,
    watchers: data.watchers,
    openIssues: data.openIssues,
    defaultBranch: data.defaultBranch,
    language: data.language,
    languages: data.languages,
    license: data.license,
    createdAt: data.createdAt,
    pushedAt: data.pushedAt,
    sizeKB: data.sizeKB,
    topics: data.topics,
  };
  const infoResult = InfoSchema.safeParse(infoCandidate);
  if (!infoResult.success) {
    repoStoreLog.warn(
      { slug, issues: infoResult.error.issues.map((i) => i.message) },
      'migrate: info sub-object failed Zod validation, leaving flat file in place',
    );
    return;
  }

  // readme.md seed — the legacy ≤2KB readme fragment carried in the
  // frontmatter. M11-T2's `fetchRepoReadme` will overwrite this with
  // the full text on the next refresh. Per spec §"迁移": we seed it
  // here so a re-import doesn't lose the LLM-input hint. Empty
  // fragments (the pre-M2 default) are not created.
  const readmeSeed = typeof data.readme === 'string' ? data.readme : '';

  // notes.md — extract user/LLM fields. Same pattern: Zod-validate
  // before we accept the migration (so a corrupt legacy MD is
  // surfaced, not silently dropped).
  const notesCandidate = {
    tags: data.tags,
    llmSuggestedTags: data.llmSuggestedTags,
    llmNeedsReview: data.llmNeedsReview,
    reviewStatus: data.reviewStatus,
    priority: data.priority,
    confidence: data.confidence,
    personalRating: data.personalRating,
    relatedRepos: data.relatedRepos,
    references: data.references,
  };
  const notesResult = NotesSchema.safeParse(notesCandidate);
  if (!notesResult.success) {
    repoStoreLog.warn(
      { slug, issues: notesResult.error.issues.map((i) => i.message) },
      'migrate: notes sub-object failed Zod validation, leaving flat file in place',
    );
    return;
  }

  // Body — verbatim from gray-matter's `content` (it strips the YAML
  // block and returns the rest of the file as a string).
  const body = parsed.content ?? '';

  await fs.mkdir(dir, { recursive: true });
  await atomicWrite(repoInfoPath(id), JSON.stringify(infoResult.data, null, 2));
  // Only write notes.md if there is anything user-shaped to persist.
  // Otherwise the on-disk tree stays honest: "no notes.md ⇒ no user
  // input for this repo".
  if (!isNotesEmpty(notesResult.data, body)) {
    await atomicWrite(
      repoNotesPath(id),
      matter.stringify(body, stripUndefined(notesResult.data)),
    );
  }
  // Seed readme.md with the legacy ≤2KB fragment when present. M11-T2
  // will overwrite with the full README on the next refresh.
  if (readmeSeed) {
    await atomicWrite(repoReadmePath(id), readmeSeed);
  }

  // The original flat file is now superseded. Remove it; the .trash
  // path is reserved for soft-deletes by the user.
  try {
    await fs.unlink(flat);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }

  repoStoreLog.info(
    { slug, dir: repoDirName(id) },
    'migrated flat repos/<slug>.md → <slug>/{info.json,notes.md}',
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  listRepos                                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Read every per-repo directory under `$USER_ROOT/repos/`, parse
 * `info.json` (+ optional `notes.md`), and return a denormalized
 * `RepoSummary[]` (the shape the table UI consumes).
 *
 * Behavior:
 * - Missing `repos/` dir → returns `[]` (not an error).
 * - Corrupt `info.json` → skipped with a `warn` (single bad file must
 *   not break the whole list; see DA-5).
 * - Legacy flat `*.md` files → lazy-migrated on the spot, then read.
 * - 5-second TTL + LRU (size 1) cache. The cache is invalidated by every
 *   write path. The TTL backstops edits made OUTSIDE the API.
 * - Sort: `fetchedAt` desc (newest first); missing/empty sorts last.
 *
 * @example
 *   const repos = await listRepos();
 *   // => [{ slug: 'vercel/next.js', title: 'Next.js', stars: 128000, ... }, ...]
 */
const LIST_REPOS_TTL_MS = 5_000;
const listReposCache = new Lru<RepoSummary[]>({ max: 1, ttlMs: LIST_REPOS_TTL_MS });
const LIST_REPOS_KEY = 'default';

export async function listRepos(): Promise<RepoSummary[]> {
  const cached = listReposCache.get(LIST_REPOS_KEY);
  if (cached) return cached;
  const fresh = await readAllReposFromDisk();
  listReposCache.set(LIST_REPOS_KEY, fresh);
  return fresh;
}

/** Test-only: read the cache size (0 or 1) without modifying it. */
export function repoListCacheSize(): number {
  return listReposCache.size;
}

/** Invalidate the listRepos result cache. Called by every write path so
 *  the next `listRepos()` call sees the new state. Also exported so the
 *  SSE bridge in `app/api/events` can invalidate on externally-detected
 *  fs events (vim saves, Git-side renames, etc.) without waiting for the TTL. */
export function invalidateRepoListCache(): void {
  listReposCache.delete(LIST_REPOS_KEY);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Search docs                                                                */
/* ────────────────────────────────────────────────────────────────────────── */

const searchDocsCache = new Lru<RepoSearchDoc[]>({ max: 1, ttlMs: LIST_REPOS_TTL_MS });
const SEARCH_DOCS_KEY = 'default';

/**
 * Read every per-repo directory and return the minimal
 * `{slug, title, description, body}` shape the full-text search index needs.
 */
export async function getRepoSearchDocs(): Promise<RepoSearchDoc[]> {
  const cached = searchDocsCache.get(SEARCH_DOCS_KEY);
  if (cached) return cached;
  const fresh = await readAllSearchDocsFromDisk();
  searchDocsCache.set(SEARCH_DOCS_KEY, fresh);
  return fresh;
}

export function invalidateSearchDocsCache(): void {
  searchDocsCache.delete(SEARCH_DOCS_KEY);
}

export function searchDocsCacheSize(): number {
  return searchDocsCache.size;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Read helpers                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

/** Read the `info.json` payload for `slug`, plus the file's mtime as
 *  `fetchedAt`. Returns `null` when the file is missing or corrupt. */
export async function readRepoInfo(slug: string): Promise<RepoInfoWithMtime | null> {
  await migrateFlatIfPresent(slug);
  const id = slugToId(slug);
  const abs = repoInfoPath(id);
  const raw = await readFileOrNull(abs);
  if (raw == null) return null;
  let parsed: RepoInfo;
  try {
    const json = JSON.parse(raw) as unknown;
    const result = InfoSchema.safeParse(json);
    if (!result.success) {
      repoStoreLog.warn(
        { slug, issues: result.error.issues.map((i) => i.message) },
        'corrupt info.json, returning null',
      );
      return null;
    }
    parsed = result.data;
  } catch (err) {
    repoStoreLog.warn(
      { slug, err: (err as Error).message },
      'info.json is not valid JSON, returning null',
    );
    return null;
  }
  let fetchedAt = '';
  try {
    const stat = await fs.stat(abs);
    fetchedAt = stat.mtime.toISOString();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  return { ...parsed, fetchedAt };
}

/** Read the `notes.md` frontmatter + body for `slug`. Returns `null` when
 *  the file is missing. Throws when the file exists but its frontmatter
 *  fails Zod validation (the user can recover manually). */
export async function readRepoNotes(slug: string): Promise<{
  notes: RepoNotes;
  body: string;
} | null> {
  await migrateFlatIfPresent(slug);
  const id = slugToId(slug);
  const raw = await readFileOrNull(repoNotesPath(id));
  if (raw == null) return null;
  const parsed = matter(raw);
  const result = NotesSchema.safeParse(parsed.data ?? {});
  if (!result.success) {
    throw new Error(
      `Invalid notes frontmatter for ${slug}: ${result.error.issues
        .map((i) => i.message)
        .join('; ')}`,
    );
  }
  return { notes: result.data, body: parsed.content ?? '' };
}

/** Read the `readme.md` body for `slug`. Returns `null` when missing. */
export async function readRepoReadme(slug: string): Promise<string | null> {
  await migrateFlatIfPresent(slug);
  const id = slugToId(slug);
  return readFileOrNull(repoReadmePath(id));
}

/** True if `slug` has a non-empty `notes.md`. Used by `getRepo` to decide
 *  whether to look up the user-owned fields, and by `patchRepo` to
 *  decide whether to write a new file or merge into the existing one. */
export async function hasNotes(slug: string): Promise<boolean> {
  await migrateFlatIfPresent(slug);
  const id = slugToId(slug);
  const raw = await readFileOrNull(repoNotesPath(id));
  if (raw == null) return false;
  const parsed = matter(raw);
  const result = NotesSchema.safeParse(parsed.data ?? {});
  if (!result.success) return false;
  return !isNotesEmpty(result.data, parsed.content ?? '');
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Get                                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

/** Read a single repo and return the full `RepoDoc`. Returns `null` if
 *  `info.json` is missing (or corrupt). */
export async function getRepo(slug: string): Promise<RepoDoc | null> {
  const info = await readRepoInfo(slug);
  if (info == null) return null;
  const notesRes = await readRepoNotes(slug);
  const notes = notesRes?.notes;
  const body = notesRes?.body ?? '';
  const readmeRaw = await readRepoReadme(slug);
  return toDoc(info, notes, body, readmeRaw ?? '');
}

export async function getRepoWithPath(
  slug: string,
): Promise<{ doc: RepoDoc; filePath: string } | null> {
  const doc = await getRepo(slug);
  if (!doc) return null;
  return { doc, filePath: repoDirPath(slugToId(slug)) };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Write helpers (atomic; per-file lock)                                     */
/* ────────────────────────────────────────────────────────────────────────── */

/** Write `info.json` atomically. Creates the per-repo directory as needed. */
export async function writeRepoInfo(slug: string, info: RepoInfo): Promise<void> {
  const id = slugToId(slug);
  await fs.mkdir(repoDirPath(id), { recursive: true });
  // Validate one more time before writing — defence against a caller
  // mutating the object after `parseRepoMd` returned it.
  const result = InfoSchema.safeParse(info);
  if (!result.success) {
    throw new Error(
      `writeRepoInfo: invalid info payload for ${slug}: ${result.error.issues
        .map((i) => i.message)
        .join('; ')}`,
    );
  }
  await atomicWrite(
    repoInfoPath(id),
    JSON.stringify(result.data, null, 2) + '\n',
  );
}

/** Write `notes.md` atomically. If the resulting payload would be empty
 *  (no user-editable fields, empty body), `rm` the existing file instead
 *  of writing an empty one. The "no notes.md ⇒ no user input here"
 *  invariant must hold. */
export async function writeRepoNotes(
  slug: string,
  notes: RepoNotes,
  body: string,
): Promise<void> {
  const id = slugToId(slug);
  const result = NotesSchema.safeParse(notes);
  if (!result.success) {
    throw new Error(
      `writeRepoNotes: invalid notes payload for ${slug}: ${result.error.issues
        .map((i) => i.message)
        .join('; ')}`,
    );
  }
  if (isNotesEmpty(result.data, body)) {
    // Delete any existing notes.md (or the directory if it has nothing else).
    await fs.mkdir(repoDirPath(id), { recursive: true });
    try {
      await fs.unlink(repoNotesPath(id));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    await tryRemoveEmptyRepoDir(id);
    return;
  }
  await fs.mkdir(repoDirPath(id), { recursive: true });
  await atomicWrite(
    repoNotesPath(id),
    matter.stringify(body, stripUndefined(result.data)),
  );
}

/** Write `readme.md` atomically. Empty content `rm`s the file (and
 *  possibly the parent dir) so the "no README ⇒ no readme.md" invariant
 *  holds.
 *
 *  M11-T2: oversized content (> `MAX_README_BYTES` = 512 KB) is clipped
 *  and `README_TRUNCATED_MARKER` is appended so the LLM tagger and any
 *  other consumer can detect the truncation. The cap protects against
 *  hostile or pathological READMEs (a 50MB Lorem-Ipsum bomb) blowing up
 *  the on-disk footprint. The marker is intentional: deleting content
 *  silently would look identical to a short README, while the marker
 *  lets the prompt assembly say "input was clipped at 512KB". */
export async function writeRepoReadme(slug: string, content: string): Promise<void> {
  const id = slugToId(slug);
  if (!content) {
    try {
      await fs.unlink(repoReadmePath(id));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    await tryRemoveEmptyRepoDir(id);
    return;
  }
  await fs.mkdir(repoDirPath(id), { recursive: true });
  let payload = content;
  if (payload.length > MAX_README_BYTES) {
    repoStoreLog.warn(
      { slug, originalBytes: payload.length, maxBytes: MAX_README_BYTES },
      'readme exceeded MAX_README_BYTES, truncating before write',
    );
    payload = payload.slice(0, MAX_README_BYTES) + '\n' + README_TRUNCATED_MARKER + '\n';
  }
  await atomicWrite(repoReadmePath(id), payload);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Read-all helpers (used by list / search / export)                          */
/* ────────────────────────────────────────────────────────────────────────── */

export async function readAllFullFrontmatter(): Promise<
  (import('./frontmatter').RepoFrontmatter)[]
> {
  const dirs = await listRepoDirs();
  const out: (import('./frontmatter').RepoFrontmatter)[] = [];
  for (const { slug } of dirs) {
    const info = await readRepoInfo(slug);
    if (!info) continue;
    const notesRes = await readRepoNotes(slug);
    const notes = notesRes?.notes ?? NotesSchema.parse({});
    // Synthesize the legacy `RepoFrontmatter` shape from the new triplet.
    // The export route + CLI batch tool both consume this shape; they
    // don't know about the per-file split. Keeping the shim means we
    // don't have to refactor `lib/export.ts` and `scripts/batch-retag.ts`
    // in lockstep with the on-disk migration.
    //
    // `readme` is the LLM-input seed — M11-T1 keeps it empty here; the
    // full README lives in `readme.md` separately (M11-T2's job).
    out.push({
      slug: info.slug,
      url: info.url,
      title: info.title,
      description: info.description,
      stars: info.stars,
      forks: info.forks,
      watchers: info.watchers,
      openIssues: info.openIssues,
      defaultBranch: info.defaultBranch,
      language: info.language,
      languages: info.languages,
      license: info.license,
      createdAt: info.createdAt,
      pushedAt: info.pushedAt,
      fetchedAt: info.fetchedAt,
      sizeKB: info.sizeKB,
      topics: info.topics ?? [],
      readme: '',
      tags: notes.tags,
      reviewStatus: notes.reviewStatus,
      priority: notes.priority,
      confidence: notes.confidence,
      personalRating: notes.personalRating,
      relatedRepos: notes.relatedRepos,
      references: notes.references,
      ...(notes.llmNeedsReview != null ? { llmNeedsReview: notes.llmNeedsReview } : {}),
      ...(notes.llmSuggestedTags != null
        ? { llmSuggestedTags: notes.llmSuggestedTags }
        : {}),
    });
  }
  out.sort((a, b) => (b.fetchedAt || '').localeCompare(a.fetchedAt || ''));
  return out;
}

/** Bypass the cache and re-scan the directory. Used internally by the
 *  write paths and exposed for tests. */
export async function readAllReposFromDisk(): Promise<RepoSummary[]> {
  const dirs = await listRepoDirs();
  const out: RepoSummary[] = [];
  for (const { slug } of dirs) {
    const info = await readRepoInfo(slug);
    if (!info) {
      // No info.json — skip with a warn. A bare `notes.md` is not a valid
      // repo on its own (would be un-refreshable from GitHub).
      repoStoreLog.warn(
        { slug },
        'skipping repo: missing info.json (notes.md without sibling is invalid)',
      );
      continue;
    }
    const notesRes = await readRepoNotes(slug);
    const notes = notesRes?.notes;
    out.push(toSummary(info, notes));
  }
  out.sort((a, b) => (b.fetchedAt || '').localeCompare(a.fetchedAt || ''));
  return out;
}

async function readAllSearchDocsFromDisk(): Promise<RepoSearchDoc[]> {
  const dirs = await listRepoDirs();
  const out: RepoSearchDoc[] = [];
  for (const { slug } of dirs) {
    const info = await readRepoInfo(slug);
    if (!info) continue;
    const notesRes = await readRepoNotes(slug);
    const body = notesRes?.body ?? '';
    out.push({
      slug: info.slug,
      title: info.title ?? '',
      description: info.description ?? '',
      body,
    });
  }
  return out;
}

/** Walk `$USER_ROOT/repos/` and return every per-repo directory.
 *  Lazily migrates legacy flat MDs on the fly. */
async function listRepoDirs(): Promise<{ slug: string; id: RepoId }[]> {
  const reposDir = path.join(getUserRoot(), 'repos');
  let entries: string[];
  try {
    entries = await fs.readdir(reposDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const out: { slug: string; id: RepoId }[] = [];
  for (const entry of entries) {
    // M11-T1 directory layout
    if (!entry.endsWith('.md')) {
      const id = parseRepoDirName(entry);
      if (!id) continue;
      out.push({ slug: repoSlug(id), id });
      continue;
    }
    // Legacy flat file — try to migrate it.
    const id = parseRepoFileName(entry);
    if (!id) continue;
    out.push({ slug: repoSlug(id), id });
  }
  return out;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Upsert                                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

/** Create or replace a repo. Writes `info.json` (always) and `notes.md`
 *  (only if there is user-shaped content). Body / tags / etc. land in
 *  `notes.md`; the GitHub-sourced fields land in `info.json`. */
export async function upsertRepo(input: NewRepoInput, body: string = ''): Promise<{ slug: string }> {
  const id = parseGitHubUrl(input.url);
  if (!id) throw new Error(`Invalid GitHub URL: ${input.url}`);
  const slug = repoSlug(id);

  const result = await withFileLock(repoDirPath(id), async () => {
    const existing = await getRepo(slug);
    const info = existing
      ? mergeForUpsertInfo(existing, input)
      : inputToInfo(input, null);

    // Only create notes.md when there is anything to write.
    const notes: RepoNotes = existing
      ? mergeForUpsertNotes(existing, input, body)
      : inputToNotes(input, body);

    await writeRepoInfo(slug, info);
    await writeRepoNotes(slug, notes, body);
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
  await withFileLock(repoDirPath(id), async () => {
    const info = await readRepoInfo(slug);
    if (info == null) throw new Error(`Repo not found: ${slug}`);
    const notesRes = await readRepoNotes(slug);
    const existingNotes: RepoNotes = notesRes?.notes ?? NotesSchema.parse({});
    const existingBody = notesRes?.body ?? '';
    // Apply title/description to info.json — they live with the GitHub
    // sourced fields because they double as the initial seeded value.
    // (User-editable, but if the user explicitly sets them via the form,
    // we honour that and don't re-seed from `scraped`.)
    const nextInfo: RepoInfo = {
      ...info,
      ...('title' in patch && patch.title != null ? { title: patch.title } : {}),
      ...('description' in patch && patch.description != null
        ? { description: patch.description }
        : {}),
    };
    const nextNotes: RepoNotes = {
      ...existingNotes,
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
    const nextBody = patch.body ?? existingBody;
    await writeRepoInfo(slug, nextInfo);
    await writeRepoNotes(slug, nextNotes, nextBody);
  });
  invalidateRepoListCache();
  invalidateSearchDocsCache();
}

/**
 * Fine-grained patch for just the LLM-suggested tags (IF-12-02 / DA-17).
 *
 * Used by the background tagger (`lib/llm-background.ts`) after a detached
 * `suggestTags` completes: it touches ONLY `llmSuggestedTags` + `llmNeedsReview`
 * (never the user-owned `tags`), goes through `patchRepo`'s `withFileLock` +
 * atomic write, and — by rewriting `notes.md` — trips the fs-watcher so the SSE
 * channel pushes the update to an open detail page (DA-11), no new plumbing.
 */
export async function patchLlmSuggestedTags(
  slug: string,
  llmResult: { tags: RepoNotes['llmSuggestedTags']; needsReview?: boolean },
): Promise<void> {
  await patchRepo(slug, {
    llmSuggestedTags: llmResult.tags,
    llmNeedsReview: llmResult.needsReview ?? (llmResult.tags?.length ?? 0) === 0,
  });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Delete                                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

export async function deleteRepo(slug: string, opts: { hard?: boolean } = {}): Promise<void> {
  const id = slugToId(slug);
  const dir = repoDirPath(id);
  await withFileLock(dir, async () => {
    // Soft-delete the whole per-repo directory so its info.json + notes.md
    // + readme.md all move together. Idempotent on missing.
    try {
      await fs.access(dir);
    } catch {
      // Also accept the legacy flat file as "exists" for transition
      // (operator might still have one from before migration ran).
      try {
        await fs.access(repoAbsolutePath(id));
      } catch {
        return;
      }
    }
    if (opts.hard) {
      await fs.rm(dir, { recursive: true, force: true });
      try {
        await fs.unlink(repoAbsolutePath(id));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    } else {
      const dest = trashPath(dir);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      try {
        await fs.rename(dir, dest);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
      // Also move the legacy flat file, if any, under the same trash dir.
      try {
        await fs.rename(repoAbsolutePath(id), trashPath(repoAbsolutePath(id)));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }
  });
  invalidateRepoListCache();
  invalidateSearchDocsCache();
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Trash                                                                     */
/* ────────────────────────────────────────────────────────────────────────── */

export interface TrashedRepo {
  slug: string;
  trashedAt: number;
  filePath: string;
  doc: RepoSummary | null;
}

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
    let doc: RepoSummary | null = null;
    let slug: string | null = null;
    try {
      const stat = await fs.stat(abs);
      if (stat.isDirectory()) {
        // New layout: <owner>__<name>-<ts>/{info.json, notes.md, readme.md}
        const id = parseRepoDirName(base);
        if (!id) continue;
        slug = repoSlug(id);
        const info = await readInfoFromPath(path.join(abs, 'info.json'));
        if (info) {
          const notes = await readNotesFromPath(path.join(abs, 'notes.md'));
          doc = toSummary(
            { ...info, fetchedAt: stat.mtime.toISOString() },
            notes?.notes,
          );
        }
      } else {
        // Legacy flat: <owner>__<name>-<ts>.md
        const id = parseRepoFileName(base + '.md');
        if (!id) continue;
        slug = repoSlug(id);
        const raw = await readFileOrNull(abs);
        if (raw != null) {
          const parsed = matter(raw);
          const info = InfoSchema.safeParse(parsed.data ?? {});
          if (info.success) {
            const notes = NotesSchema.safeParse((parsed.data ?? {}) ?? {});
            doc = toSummary(
              { ...info.data, fetchedAt: stat.mtime.toISOString() },
              notes.success ? notes.data : undefined,
            );
          }
        }
      }
    } catch (err) {
      repoStoreLog.warn(
        { file: abs, err: (err as Error).message },
        'trashed entry unreadable (still listed so user can purge)',
      );
    }
    if (doc) {
      out.push({ slug: doc.slug, trashedAt: ts, filePath: abs, doc });
    } else if (slug) {
      // Fallback: list the entry with a placeholder doc so the user can purge.
      out.push({ slug, trashedAt: ts, filePath: abs, doc: null });
    }
  }
  out.sort((a, b) => b.trashedAt - a.trashedAt);
  return out;
}

export async function restoreRepo(slug: string): Promise<void> {
  const id = slugToId(slug);
  const target = repoDirPath(id);
  const match = await findTrashedPathForSlug(slug);
  if (!match) return;
  await withFileLock(target, async () => {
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
    const stat = await fs.stat(match);
    if (stat.isDirectory()) {
      await fs.rename(match, target);
    } else {
      // Legacy flat trashed file: re-migrate via the standard path.
      await fs.mkdir(target, { recursive: true });
      const raw = await readFileOrNull(match);
      if (raw != null) {
        const parsed = matter(raw);
        const info = InfoSchema.safeParse(parsed.data ?? {});
        if (info.success) {
          await atomicWrite(repoInfoPath(id), JSON.stringify(info.data, null, 2));
        }
        const notes = NotesSchema.safeParse((parsed.data ?? {}) ?? {});
        if (notes.success && !isNotesEmpty(notes.data, parsed.content ?? '')) {
          await atomicWrite(
            repoNotesPath(id),
            matter.stringify(parsed.content ?? '', stripUndefined(notes.data)),
          );
        }
      }
    }
  });
  invalidateRepoListCache();
  invalidateSearchDocsCache();
}

export async function purgeTrashedRepo(slug: string): Promise<void> {
  slugToId(slug);
  const match = await findTrashedPathForSlug(slug);
  if (!match) return;
  await withFileLock(match, async () => {
    const refreshed = await findTrashedPathForSlug(slug);
    if (!refreshed) return;
    try {
      const stat = await fs.stat(refreshed);
      if (stat.isDirectory()) {
        await fs.rm(refreshed, { recursive: true, force: true });
      } else {
        await fs.unlink(refreshed);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  });
}

async function findTrashedPathForSlug(slug: string): Promise<string | null> {
  const trashed = await listTrashedRepos();
  for (const t of trashed) {
    if (t.slug === slug) return t.filePath;
  }
  return null;
}

function parseTrashFileName(filename: string): { base: string | null; ts: number | null } {
  // Both `<base>-<ts>.md` (legacy) and `<base>-<ts>` (new directory) are
  // accepted. The presence of a `.md` suffix disambiguates.
  let base: string;
  let suffix: string;
  if (filename.endsWith('.md')) {
    const noExt = filename.replace(/\.md$/, '');
    const m = noExt.match(/^(.+?)-(\d+)$/);
    if (!m) return { base: null, ts: null };
    base = m[1];
    suffix = m[2];
  } else {
    const m = filename.match(/^(.+?)-(\d+)$/);
    if (!m) return { base: null, ts: null };
    base = m[1];
    suffix = m[2];
  }
  const ts = Number(suffix);
  if (!Number.isFinite(ts) || ts <= 0) return { base: null, ts: null };
  return { base, ts };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Refresh (re-fetch GitHub data, preserve user fields)                     */
/* ────────────────────────────────────────────────────────────────────────── */

export interface RefreshMetaResult {
  changed: boolean;
  meta: RepoMeta;
  renamedFrom?: string;
}

export async function refreshMeta(slug: string): Promise<RefreshMetaResult> {
  const id = slugToId(slug);
  const result = await withFileLock(repoDirPath(id), async () => {
    const oldInfo = await readRepoInfo(slug);
    if (oldInfo == null) throw new Error(`Repo not found: ${slug}`);
    const meta = await runScraper(repoSlug(id));

    // Detect rename: GitHub returns the canonical html_url in `meta.url`.
    const newId = parseGitHubUrl(meta.url);
    if (!newId) {
      throw new Error(`Scraper returned invalid url: ${meta.url}`);
    }
    const renamed = newId.owner !== id.owner || newId.name !== id.name;
    const targetInfoPath = repoInfoPath(newId);
    const targetDir = repoDirPath(newId);

    const merged = mergeGitHubMeta(oldInfo, meta);
    if (renamed) {
      merged.slug = repoSlug(newId);
      merged.url = meta.url;
    }

    if (!renamed && JSON.stringify(merged) === JSON.stringify(oldInfo)) {
      return { changed: false, meta };
    }

    // If renamed, refuse to clobber a pre-existing dir at the target path.
    if (renamed) {
      try {
        await fs.access(targetDir);
        throw new Error(
          `Cannot rename ${repoSlug(id)} → ${repoSlug(newId)}: ` +
            `target directory already exists at ${targetDir}`,
        );
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }

    // Write to the new path first, then remove the old path. The window
    // where both exist is microseconds; the file lock on the OLD path
    // prevents concurrent writers from clobbering us mid-move.
    await fs.mkdir(targetDir, { recursive: true });
    await atomicWrite(targetInfoPath, JSON.stringify(merged, null, 2) + '\n');

    // If the slug changed, move the sibling notes.md and readme.md
    // (if any) over too — the user-shaped content is per-repo, and it
    // follows the canonical slug. The old `info.json` is also unlinked
    // so the dir can be cleaned up. When the slug did NOT change, all
    // three paths point to the same files — nothing to move, nothing
    // to unlink (atomicWrite already updated info.json in place).
    if (renamed) {
      const oldNotes = repoNotesPath(id);
      const newNotes = repoNotesPath(newId);
      const oldReadme = repoReadmePath(id);
      const newReadme = repoReadmePath(newId);
      try {
        await fs.rename(oldNotes, newNotes);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
      try {
        await fs.rename(oldReadme, newReadme);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
      try {
        await fs.unlink(repoInfoPath(id));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
      // Clean up the now-empty old directory.
      await tryRemoveEmptyRepoDir(id);
    }

    // M11-T2: persist the freshly-fetched README to <slug>/readme.md.
    // The file lock is held, so the write is serialized with any other
    // concurrent refresh of the same repo. We `writeRepoReadme` AFTER
    // the rename-move above — for the renamed case, this overwrites the
    // moved old readme with the new content (the new canonical slug is
    // authoritative for the LLM input). If `meta.readme` is empty
    // (upstream repo has no README), `writeRepoReadme` rm's the file,
    // honoring the "no README ⇒ no readme.md" invariant. The
    // `MAX_README_BYTES` cap inside `writeRepoReadme` is a safety net
    // for hostile giant READMEs.
    try {
      await writeRepoReadme(repoSlug(newId), meta.readme ?? '');
    } catch (err) {
      repoStoreLog.warn(
        { slug: repoSlug(newId), err: (err as Error).message },
        'failed to persist readme.md during refresh; repo updated without readme',
      );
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

function toSummary(
  info: RepoInfoWithMtime,
  notes: RepoNotes | undefined,
): RepoSummary {
  const n = notes ?? NotesSchema.parse({});
  return {
    slug: info.slug,
    title: info.title,
    description: info.description,
    stars: info.stars,
    forks: info.forks,
    language: info.language,
    tags: n.tags,
    reviewStatus: n.reviewStatus,
    priority: n.priority,
    confidence: n.confidence,
    fetchedAt: info.fetchedAt,
    createdAt: info.createdAt,
    sizeKB: info.sizeKB,
    license: info.license,
    needsReview: n.llmNeedsReview ?? false,
  };
}

function toDoc(
  info: RepoInfoWithMtime,
  notes: RepoNotes | undefined,
  body: string,
  readme: string,
): RepoDoc {
  const n = notes ?? NotesSchema.parse({});
  return {
    ...toSummary(info, n),
    url: info.url,
    body,
    forks: info.forks,
    watchers: info.watchers,
    openIssues: info.openIssues,
    defaultBranch: info.defaultBranch,
    languages: info.languages,
    license: info.license,
    createdAt: info.createdAt,
    pushedAt: info.pushedAt,
    personalRating: n.personalRating,
    relatedRepos: n.relatedRepos,
    references: n.references,
    llmSuggestedTags: n.llmSuggestedTags,
    topics: info.topics ?? [],
    readme,
  };
}

/** Build an `InfoSchema`-shaped object from a `NewRepoInput`. The slug /
 *  url are derived from the URL the user pasted; everything else is
 *  seeded from the scraped `RepoMeta` when provided. `fetchedAt` is
 *  derived from the on-disk mtime at read time, so it does not need
 *  to be persisted inside the JSON. */
function inputToInfo(input: NewRepoInput, _existing: RepoDoc | null): RepoInfo {
  const id = parseGitHubUrl(input.url);
  if (!id) throw new Error(`Invalid GitHub URL: ${input.url}`);
  const slug = repoSlug(id);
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
    sizeKB: s?.sizeKB ?? 0,
    topics: s?.topics ?? [],
  };
}

/** Build a `NotesSchema`-shaped object from a `NewRepoInput`. All defaults
 *  apply; the body is only set when the caller passed one. */
function inputToNotes(input: NewRepoInput, body: string): RepoNotes {
  return {
    tags: {
      shape: input.tags?.shape ?? [],
      modality: input.tags?.modality ?? [],
      task: input.tags?.task ?? [],
      'domain': input.tags?.['domain'] ?? [],
      industry: input.tags?.industry ?? [],
    },
    reviewStatus: input.reviewStatus ?? 'new',
    priority: input.priority ?? 'P2',
    confidence: input.confidence ?? 'low',
    personalRating: input.personalRating ?? null,
    relatedRepos: [],
    references: [],
  };
}

/** Merge two `InfoSchema` payloads — used by `refreshMeta` to overlay
 *  GitHub-sourced fields onto the existing on-disk JSON. `fetchedAt`
 *  is not persisted in `info.json`; it comes from the on-disk mtime
 *  after the write completes. */
function mergeGitHubMeta(old: RepoInfo, meta: RepoMeta): RepoInfo {
  const out: RepoInfo = {
    ...old,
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
    sizeKB: meta.sizeKB,
    topics: meta.topics ?? [],
  };
  // Title / description are user-editable labels but seeded from GitHub
  // on first import. We do NOT overwrite them on refresh — only on initial
  // upsert when they were empty.
  if (!out.title || out.title === out.slug) {
    out.title = meta.title;
  }
  if (!out.description) {
    out.description = meta.description;
  }
  return out;
}

function mergeForUpsertInfo(existing: RepoDoc, input: NewRepoInput): RepoInfo {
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
        sizeKB: existing.sizeKB ?? 0,
        topics: existing.topics ?? [],
      };
  // Title / description: only seed from scraped when existing is still
  // the auto-generated slug placeholder; otherwise preserve user edits.
  const title = s && (!existing.title || existing.title === existing.slug) ? s.title : existing.title;
  const description = s && !existing.description ? s.description : existing.description;
  return {
    slug: existing.slug,
    url: existing.url,
    title,
    description,
    ...githubFields,
  };
}

function mergeForUpsertNotes(
  existing: RepoDoc,
  input: NewRepoInput,
  body: string,
): RepoNotes {
  return {
    tags: input.tags
      ? {
          shape: input.tags.shape ?? existing.tags.shape,
          modality: input.tags.modality ?? existing.tags.modality,
          task: input.tags.task ?? existing.tags.task,
          'domain': input.tags['domain'] ?? existing.tags['domain'],
          industry: input.tags.industry ?? existing.tags.industry,
        }
      : existing.tags,
    reviewStatus: input.reviewStatus ?? existing.reviewStatus,
    priority: input.priority ?? existing.priority,
    confidence: input.confidence ?? existing.confidence,
    personalRating:
      input.personalRating === undefined ? existing.personalRating : input.personalRating,
    relatedRepos: existing.relatedRepos,
    references: existing.references,
    llmNeedsReview: existing.llmNeedsReview,
    llmSuggestedTags: existing.llmSuggestedTags,
  };
}

/** Read `info.json` from an absolute path. Returns `null` on missing or
 *  corrupt file. Used by the trash helpers, which can't go through
 *  `readRepoInfo` (the slug → id path may not exist yet on restore). */
async function readInfoFromPath(abs: string): Promise<RepoInfo | null> {
  const raw = await readFileOrNull(abs);
  if (raw == null) return null;
  try {
    const result = InfoSchema.safeParse(JSON.parse(raw));
    if (!result.success) return null;
    return result.data;
  } catch {
    return null;
  }
}

/** Read `notes.md` (frontmatter + body) from an absolute path. */
async function readNotesFromPath(
  abs: string,
): Promise<{ notes: RepoNotes; body: string } | null> {
  const raw = await readFileOrNull(abs);
  if (raw == null) return null;
  const parsed = matter(raw);
  const result = NotesSchema.safeParse(parsed.data ?? {});
  if (!result.success) return null;
  return { notes: result.data, body: parsed.content ?? '' };
}

/** Recursively remove a per-repo directory when it's empty. No-op when
 *  the directory still has files in it. Used after a `rm notes.md` /
 *  `rm readme.md` leaves the dir orphaned, and during a rename to
 *  clean up the old path. */
async function tryRemoveEmptyRepoDir(id: RepoId): Promise<void> {
  const dir = repoDirPath(id);
  try {
    const entries = await fs.readdir(dir);
    if (entries.length === 0) {
      await fs.rmdir(dir);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}

/** Recursively remove `undefined` keys from an object. Preserves `null`.
 *  Used when serializing the notes frontmatter — gray-matter cannot
 *  represent `undefined`. */
function stripUndefined<T>(obj: T): T {
  if (Array.isArray(obj)) return obj.map(stripUndefined) as unknown as T;
  if (obj !== null && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as unknown as T;
  }
  return obj;
}

// `parseRepoFileName` is exposed for tests that work with the filesystem directly.
export { parseRepoFileName, parseRepoDirName, repoFileName, repoDirName };
