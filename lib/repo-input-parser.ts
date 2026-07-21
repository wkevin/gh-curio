/**
 * Multi-URL repo-input parser (IF-12-01 / UC-12-01).
 *
 * Parses a free-form textarea blob into a list of `{owner, name}` repos. The
 * user may paste multiple GitHub URLs / `owner/name` shorthands separated by
 * any mix of commas, semicolons, backticks, spaces, tabs, and newlines. This
 * is a **pure function** (no fs, no network) so both the client (submit-time
 * preview) and the server (`addRepoBatchAction`) share one implementation.
 *
 * Client-safety: this module has zero Node-only imports. `lib/path.ts` carries
 * `node:os` / `node:path` and would leak into the client bundle if imported,
 * so we inline the same owner/name + URL regex parse here (kept identical to
 * `lib/path.ts:parseGitHubUrl` for single responsibility).
 */
export type RepoId = { owner: string; name: string };

export interface ParsedRepo extends RepoId {
  /** The raw token this repo was parsed from (for UI echo / retry). */
  raw: string;
}

export interface ParseResult {
  /** Successfully parsed, de-duplicated repos (first occurrence wins). */
  repos: ParsedRepo[];
  /** Tokens that could not be parsed, with a short reason. */
  errors: Array<{ raw: string; reason: string }>;
  /** `owner/name` slugs that appeared more than once (the extra occurrences). */
  duplicates: string[];
}

/**
 * Separators that delimit multiple entries. `/` is intentionally excluded — it
 * separates `owner` from `name` within a single entry. We treat runs of any
 * mix (e.g. `, \n`) as a single split.
 */
const SPLIT_RE = /[\s,;`]+/;

/**
 * Extract `owner/name` from a single token. Tries the two clean shapes first
 * (bare `owner/name` and a full `https://github.com/owner/name` URL), then
 * falls back to a "URL with extra path segments" parser for inputs like
 * `https://github.com/owner/name/tree/main` (which the clean URL regex
 * rejects because of the trailing `/tree/main`).
 *
 * The two clean shapes use the SAME regex as `lib/path.ts:parseGitHubUrl` —
 * kept duplicated here so this module stays client-safe (no `lib/path` import
 * → no `node:os` / `node:path` leak into the browser bundle).
 */
function extractRepoId(token: string): RepoId | null {
  const trimmed = token.trim();
  // Bare `owner/repo`
  const bare = /^([\w.-]+)\/([\w.-]+?)(?:\.git)?$/;
  const m1 = trimmed.match(bare);
  if (m1) return { owner: m1[1], name: m1[2] };
  // Full URL (clean — no extra path segments)
  const url = /^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i;
  const m2 = trimmed.match(url);
  if (m2) return { owner: m2[1], name: m2[2] };
  // Full URL with extra path (e.g. /tree/main, /blob/…, query, hash).
  const m3 = trimmed.match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i);
  if (m3) return { owner: m3[1], name: m3[2] };
  return null;
}

/**
 * A token is "obviously not a repo ref" when it can't possibly be `owner/name`.
 * We keep this cheap and let `extractRepoId` do the real parse — this just
 * produces a friendlier `reason` for the common junk cases.
 */
function rejectReason(token: string): string {
  if (token.length < 3) return '太短，不是有效的 owner/name';
  if (/^\d+$/.test(token)) return '纯数字，不是有效的 owner/name';
  if (!token.includes('/') && !/github\.com/i.test(token)) {
    return '缺少 "/"，应为 owner/name 或完整 GitHub URL';
  }
  return '无法解析为 owner/name';
}

/**
 * Parse a free-form blob of repo references into `{repos, errors, duplicates}`.
 *
 * - Normalizes input: strips a UTF-8 BOM, trims, and splits on any run of
 *   whitespace / `,` / `;` / backtick.
 * - Empty tokens are skipped silently (not errors).
 * - Symbol-only tokens (no alphanumerics, e.g. a stray `\` line-continuation
 *   from a pasted shell command) are also skipped silently — not reported as
 *   invalid.
 * - Each surviving token is parsed via `extractRepoId`; failures go to
 *   `errors[]` with a reason.
 * - De-dupes by `owner/name` (case-insensitive): the first occurrence is kept
 *   in `repos[]`; later duplicates are recorded in `duplicates[]`.
 *
 * Backward compatible with the single-URL UC-01-01 flow: a blob with zero
 * separators yields exactly one repo (or one error).
 *
 * @example
 *   parseRepoUrls('a/b, c/d; https://github.com/e/f')
 *   // → { repos: [{owner:'a',name:'b',raw:'a/b'}, ...], errors: [], duplicates: [] }
 */
export function parseRepoUrls(text: string): ParseResult {
  const repos: ParsedRepo[] = [];
  const errors: Array<{ raw: string; reason: string }> = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();

  const normalized = (text ?? '').replace(/^﻿/, '');
  const tokens = normalized.split(SPLIT_RE);

  for (const token of tokens) {
    const raw = token.trim();
    if (raw === '') continue;

    // Ignore symbol-only tokens (no alphanumerics) — e.g. a shell
    // line-continuation `\` or leftover punctuation from a pasted command.
    // These aren't repo refs AND aren't user mistakes, so skip them silently
    // like empty tokens rather than reporting them as "invalid". A real
    // owner/name or GitHub URL always contains at least one [A-Za-z0-9].
    if (!/[A-Za-z0-9]/.test(raw)) continue;

    const id = extractRepoId(raw);
    if (!id) {
      errors.push({ raw, reason: rejectReason(raw) });
      continue;
    }

    const key = `${id.owner}/${id.name}`.toLowerCase();
    if (seen.has(key)) {
      duplicates.push(`${id.owner}/${id.name}`);
      continue;
    }
    seen.add(key);
    repos.push({ owner: id.owner, name: id.name, raw });
  }

  return { repos, errors, duplicates };
}
