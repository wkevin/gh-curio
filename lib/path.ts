import path from "node:path";
import os from "node:os";

/**
 * Path conventions for repo-mind.
 *
 * Two roots:
 * - **ROOT** (project root, ships with the repo): holds shipped defaults —
 *   `data/taxonomy.yml`, `data/config.json`. Anything checked into git lives
 *   here.
 * - **USER_ROOT** (user data, must NOT be checked into git): per-repo MDs,
 *   per-tag note MDs, lock files, trash. Defaults to `~/.gh-curio` and can
 *   be overridden with the `CURIO_USER_DIR` env var.
 *
 *   Layout under USER_ROOT (M11-T1: per-repo directory with three files):
 *   - `repos/<owner>__<name>/info.json`   — GitHub-sourced facts (no tags)
 *   - `repos/<owner>__<name>/notes.md`    — user/LLM derived frontmatter + body (optional)
 *   - `repos/<owner>__<name>/readme.md`   — GitHub README full text (optional)
 *   - `tags/<dimension>/<slug>.md`        — optional note MD per tag
 *     (M11-T4: slugs are path-style — `foo/bar` becomes
 *      `tags/<dimension>/foo/bar.md` and the directory hierarchy is real.
 *      Old `tags/<dimension>/<flat-slug>.md` paths are still readable
 *      thanks to a lazy migration in `lib/tag-store.ts`.)
 *   - `.locks/<hashed-name>.lock`         — per-file write locks
 *   - `.trash/<base>-<ts>/...`            — soft-deleted repo directories
 *
 * `setRoot(dir)` overrides BOTH (used by tests with a single tmpdir).
 * Use `setUserRoot(dir)` to point USER_ROOT elsewhere independently.
 */

let ROOT = process.cwd();

function defaultUserRoot(): string {
  return process.env.CURIO_USER_DIR ?? path.join(os.homedir(), ".gh-curio");
}

let USER_ROOT = defaultUserRoot();

/** Override the project root (and, by default, the user root too — tests). */
export function setRoot(dir: string): void {
  ROOT = dir;
  USER_ROOT = dir;
}

/** Override just the user-data root, leaving the project root untouched. */
export function setUserRoot(dir: string): void {
  USER_ROOT = dir;
}

export function getRoot(): string {
  return ROOT;
}

export function getUserRoot(): string {
  return USER_ROOT;
}

export type RepoId = { owner: string; name: string };

/** Convert an `owner/name` to its MD filename (`facebook__react.md`). */
export { ALL_DIMS, isDimension, type Dimension } from "./tag-types";
import type { Dimension } from "./tag-types";

export function repoFileName(id: RepoId): string {
  return `${id.owner}__${id.name}.md`;
}

/** Convert an `owner/name` to its per-repo directory name (`facebook__react`). */
export function repoDirName(id: RepoId): string {
  return `${id.owner}__${id.name}`;
}

/** Parse an MD filename back to `owner/name`. Returns null if malformed. */
export function parseRepoFileName(filename: string): RepoId | null {
  const base = filename.replace(/\.md$/, "");
  // Reject anything with extra underscores (the convention is exactly one double-underscore)
  const parts = base.split("__");
  if (parts.length !== 2) return null;
  const [owner, name] = parts;
  if (!owner || !name) return null;
  // owner/name can contain [a-zA-Z0-9._-]; refuse path traversal
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(name)) return null;
  return { owner, name };
}

/** Parse a per-repo directory name back to `owner/name`. Returns null if
 *  malformed. Mirrors `parseRepoFileName` but works on `<owner>__<name>`
 *  (no extension). */
export function parseRepoDirName(name: string): RepoId | null {
  const parts = name.split("__");
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  if (!owner || !repo) return null;
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  return { owner, name: repo };
}

/** `tags/<dim>/<slug>.md` — relative to the user root.
 *
 * M11-T4: slugs are path-style (`a/b/c`), so `foo/bar` becomes
 * `tags/<dim>/foo/bar.md` — `path.join` handles the directory expansion.
 * The regex is the same one `lib/taxonomy-schema.ts` uses for validation,
 * so we re-validate here to refuse `..` / non-ASCII / etc. */
export function tagRelativePath(dim: Dimension, slug: string): string {
  if (!PATH_STYLE_SLUG_RE.test(slug)) {
    throw new Error(`Invalid tag slug: ${slug}`);
  }
  const suffix = `${slug}.md`;
  return path.join("tags", dim, suffix);
}

/** Path-style slug regex — mirrored from `lib/taxonomy-schema.ts` so the
 *  path helpers don't pull the full taxonomy runtime into client bundles.
 *  Kept in sync with `PATH_STYLE_SLUG_RE` in `lib/taxonomy-schema.ts`. */
const PATH_STYLE_SLUG_RE = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

/**
 * Absolute path to a repo MD file (under USER_ROOT).
 *
 * Kept as a legacy alias for the pre-M11-T1 flat layout. New code should
 * prefer `repoDirPath` / `repoInfoPath` / `repoNotesPath` / `repoReadmePath`.
 * Migration: see `migrateFlatRepoLayoutIfNeeded` in `lib/repo-store.ts`.
 *
 * @example
 *   repoAbsolutePath({ owner: 'facebook', name: 'react' });
 *   // => '/home/user/.gh-curio/repos/facebook__react.md'
 *   // (or wherever $USER_ROOT points; e.g. $CURIO_USER_DIR override)
 */
export function repoAbsolutePath(id: RepoId): string {
  return path.join(USER_ROOT, "repos", repoFileName(id));
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  M11-T1 per-repo directory layout                                          */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Absolute path to a repo's per-repo directory (`repos/<owner>__<name>/`).
 *
 * M11-T1 replaced the flat `repos/<owner>__<name>.md` file with a
 * directory containing three siblings: `info.json`, `notes.md`, `readme.md`.
 * Use this helper to resolve the parent — the `info/notes/readme`
 * helpers below attach the filename.
 *
 * @example
 *   repoDirPath({ owner: 'facebook', name: 'react' });
 *   // => '/home/user/.gh-curio/repos/facebook__react'
 */
export function repoDirPath(id: RepoId): string {
  return path.join(USER_ROOT, "repos", repoDirName(id));
}

/** Absolute path to a repo's `info.json` (GitHub-sourced facts). */
export function repoInfoPath(id: RepoId): string {
  return path.join(repoDirPath(id), "info.json");
}

/** Absolute path to a repo's `notes.md` (user/LLM derived + body). */
export function repoNotesPath(id: RepoId): string {
  return path.join(repoDirPath(id), "notes.md");
}

/** Absolute path to a repo's `readme.md` (GitHub README full text). */
export function repoReadmePath(id: RepoId): string {
  return path.join(repoDirPath(id), "readme.md");
}

/** Convert a slug (`owner/name`) to its `RepoId`. Centralized so callers
 *  (e.g. `lib/repo-store.ts`) can resolve a slug to a path family
 *  without duplicating the `parseGitHubUrl` logic. */
export function repoIdFromSlug(slug: string): RepoId {
  return slugToId(slug);
}

function slugToId(slug: string): RepoId {
  const [owner, name] = slug.split("/");
  if (!owner || !name) throw new Error(`Invalid slug: ${slug}`);
  return { owner, name };
}

/** Absolute path to a tag note MD file (under USER_ROOT).
 *
 * M11-T4 — now accepts a path-style slug (`a/b/c`). The path is built with
 * `path.join` so `foo/bar` becomes `…/tags/<dim>/foo/bar.md` with a real
 * `foo/` subdirectory. The caller is responsible for `mkdir -p` of the
 * parent — see `tag-store.ts:writeTagNote` / `createTag` for the place
 * that does it.
 *
 * @example
 *   tagNoteAbsolutePath('shape', 'lib');
 *   // => '/home/user/.gh-curio/tags/shape/lib.md'
 *
 *   tagNoteAbsolutePath('shape', 'lib/cli');
 *   // => '/home/user/.gh-curio/tags/shape/lib/cli.md'
 */
export function tagAbsolutePath(dim: Dimension, slug: string): string {
  return path.join(USER_ROOT, tagRelativePath(dim, slug));
}

/** M11-T4 — legacy flat path for backward-compat reads.
 *
 * Pre-M11-T4 tag notes lived at `tags/<dim>/<flat-slug>.md` even when the
 * taxonomy slug was path-style (e.g. `lib/cli` was stored as
 * `tags/shape/lib-cli.md` after a name collision workaround, or simply as
 * `tags/shape/lib/cli.md` already in some setups). To keep old data
 * readable, `lib/tag-store.ts` checks BOTH this legacy path and the new
 * `tagAbsolutePath`; whichever is found wins, and a one-shot migration
 * moves the file to the new path so subsequent reads stay fast.
 *
 * This helper is intentionally not exported from the front-end (it's an
 * internal migration aid). */
export function tagLegacyFlatAbsolutePath(dim: Dimension, slug: string): string {
  // Use the last path segment as the flat filename — preserves the
  // pre-M11-T4 convention where `lib/cli` was stored as
  // `tags/shape/cli.md` (last segment only). This matches the behavior
  // described in the M11-T1 era `tagRelativePath`.
  const flat = slug.split("/").pop() ?? slug;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(flat)) {
    // If the last segment is itself invalid, the legacy path is just
    // invalid — fall back to a no-op path (caller will treat as missing).
    return path.join(USER_ROOT, "tags", dim, "__legacy_missing__.md");
  }
  return path.join(USER_ROOT, "tags", dim, `${flat}.md`);
}

/** Absolute path to the taxonomy YAML (under project ROOT — shipped default). */
export function taxonomyAbsolutePath(): string {
  return path.join(ROOT, "data", "taxonomy.yml");
}

/**
 * Absolute path to the USER-level taxonomy YAML — IF-04-10 / UC-04-07.
 *
 * Lives under `USER_ROOT` (gitignored) so user overrides of the shipped
 * default taxonomy never get committed. Missing file is treated as
 * "no override" by `lib/taxonomy.ts:loadTaxonomy`.
 */
export function userTaxonomyAbsolutePath(): string {
  return path.join(USER_ROOT, "taxonomy.yml");
}

/** Absolute path to the user config JSON (under project ROOT — shipped default). */
export function configAbsolutePath(): string {
  return path.join(ROOT, "data", "config.json");
}

/**
 * Absolute path to the USER-level config JSON (locale, future per-user
 * prefs). Distinct from `configAbsolutePath()` which is the shipped
 * `data/config.json`. This file lives under USER_ROOT (gitignored) so
 * per-user changes never get committed.
 *
 * Created on demand by `lib/user-config.ts:saveUserConfig`; missing
 * file is treated as `DEFAULT_USER_CONFIG` (locale: 'zh') by the loader.
 */
export function userConfigAbsolutePath(): string {
  return path.join(USER_ROOT, "config.json");
}

/** Absolute path to the tag-favorites JSON.
 *
 *  Sibling to `userConfigAbsolutePath` — both live under USER_ROOT and
 *  are gitignored. We keep tag favorites in their own file rather than
 *  bolting them onto `config.json` because:
 *   - favorites churn at a different rate than config (each filter session
 *     may add/remove favorites)
 *   - favorites are pure data, while `config.json` is the canonical config shape
 *   - keeping them separate avoids blowing away unrelated settings when
 *     a favorites write fails mid-rename
 *
 *  Missing file is treated as `[]` by `loadTagFavorites()`. Writes go through
 *  `withFileLock` + `atomicWrite` (same as `saveUserConfig`).
 *
 *  One-time migration from the old `tag-presets.json` is handled in
 *  `loadTagFavorites()`: if the new file is missing but the old one
 *  exists, the old file's content is moved to the new path.
 */
export function tagFavoritesAbsolutePath(): string {
  return path.join(USER_ROOT, "tag-favorites.json");
}

/**
 * Legacy absolute path to the tag-presets JSON.
 *
 * Kept ONLY so `lib/tag-favorites-store.ts` can perform the one-shot
 * migration from `tag-presets.json` → `tag-favorites.json`. New code
 * MUST use `tagFavoritesAbsolutePath()` — never this one. No other
 * module imports this helper.
 */
export function tagPresetsAbsolutePath(): string {
  return path.join(USER_ROOT, "tag-presets.json");
}

/**
 * UC-17-01 — absolute path to the admin shared repo-collections store.
 * Mirrors `tagPresetsAbsolutePath`'s schema: `$USER_ROOT/collections.json`,
 * missing file → `[]` (treated by `loadCollections`).
 */
export function collectionsAbsolutePath(): string {
  return path.join(USER_ROOT, "collections.json");
}

/** Absolute path to a trash location for `originalAbsPath` (under USER_ROOT).
 *
 *  Legacy (M11-T1 and earlier): `<base>-<ts>.md` for a soft-deleted
 *  `repos/<base>.md` file.
 *  New layout (M11-T1+): `<base>-<ts>/` for a soft-deleted per-repo
 *  directory, with `info.json` / `notes.md` / `readme.md` inside.
 *
 *  We detect which one the caller wants by whether `originalAbsPath` is
 *  a file or a directory: if it's an `.md` file, fall back to the
 *  legacy single-file shape; if it's a directory, build a sibling
 *  directory in `.trash/`.
 */
export function trashPath(originalAbsPath: string, ts: number = Date.now()): string {
  const base = path.basename(originalAbsPath);
  // Heuristic: a directory basename in the per-repo layout is `<owner>__<name>`
  // (no `.md` extension). We trust the caller — the legacy flat MDs always
  // end in `.md`. For everything else, treat as a directory.
  if (base.endsWith(".md")) {
    return path.join(USER_ROOT, ".trash", `${base}-${ts}.md`);
  }
  return path.join(USER_ROOT, ".trash", `${base}-${ts}`);
}

/** Absolute path to the on-disk LLM usage stats file (under USER_ROOT).
 *  Records input/output/cacheRead/cacheWrite tokens grouped by `YYYY-MM`,
 *  written by `lib/llm-stats.ts` after every successful `suggestTags()` call.
 *  Read by `/api/llm-stats` and `app/settings/page.tsx`. */
export function llmStatsPath(): string {
  return path.join(USER_ROOT, ".llm-stats.json");
}

/** Absolute path to the append-only audit log (under USER_ROOT). UC-09-05. */
export function auditLogPath(): string {
  return path.join(USER_ROOT, ".audit-log.jsonl");
}

/** IF-26-01 — on-disk RSS cache file. fs-watcher invalidates it when the
 *  audit log changes; the route handler reads it on cache-hit, otherwise
 *  regenerates and writes. */
export function rssCachePath(): string {
  return path.join(USER_ROOT, ".cache", "feed.xml");
}

/** Absolute path to the refresh-log (under USER_ROOT). IF-25-02. Mirrors the
 *  audit-log shape (JSONL append-only) but records per-repo refresh
 *  outcomes instead of write actions, and is consumed by the
 *  `/admin/refresh` viewer (IF-25-03) and the refresh scheduler daemon
 *  (IF-25-01). */
export function refreshLogPath(): string {
  return path.join(USER_ROOT, ".refresh-log.jsonl");
}

/** Absolute path to the directory that holds gzipped refresh-log archives.
 *  IF-25-02 — once the live log crosses MAX_BYTES it is gzipped into a file
 *  here so reads only scan the live file. Created lazily by `appendRefresh`. */
export function refreshLogArchiveDir(): string {
  return path.join(USER_ROOT, ".refresh-log.archive");
}

/** Absolute path to a lock file for `targetAbsPath` (under USER_ROOT). */
export function lockPath(targetAbsPath: string): string {
  // Hash the absolute path to produce a short, filesystem-safe filename
  const safe = targetAbsPath.replace(/[^a-zA-Z0-9]/g, "_");
  return path.join(USER_ROOT, ".locks", `${safe}.lock`);
}

/**
 * Parse a GitHub URL into `{owner, name}`. Tolerates `owner/repo` shorthand
 * and the `.git` suffix. Returns `null` for anything that doesn't look like
 * a GitHub reference (caller decides how to surface that).
 *
 * @example
 *   parseGitHubUrl('facebook/react');
 *   // => { owner: 'facebook', name: 'react' }
 *
 *   parseGitHubUrl('https://github.com/vercel/next.js');
 *   // => { owner: 'vercel', name: 'next.js' }
 *
 *   parseGitHubUrl('  https://github.com/anthropics/claude-code.git  ');
 *   // => { owner: 'anthropics', name: 'claude-code' }  (trimmed + .git stripped)
 *
 *   parseGitHubUrl('not a url');
 *   // => null
 */
export function parseGitHubUrl(input: string): RepoId | null {
  const trimmed = input.trim();
  // Bare `owner/repo`
  const bare = /^([\w.-]+)\/([\w.-]+?)(?:\.git)?$/;
  const m1 = trimmed.match(bare);
  if (m1) return { owner: m1[1], name: m1[2] };
  // Full URL
  const url = /^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i;
  const m2 = trimmed.match(url);
  if (m2) return { owner: m2[1], name: m2[2] };
  return null;
}

/**
 * Convert `RepoId` to a `owner/name` slug (used in URLs and frontmatter).
 * Inverse of `parseGitHubUrl` for the bare-form input.
 *
 * @example
 *   repoSlug({ owner: 'facebook', name: 'react' });
 *   // => 'facebook/react'
 */
export function repoSlug(id: RepoId): string {
  return `${id.owner}/${id.name}`;
}
