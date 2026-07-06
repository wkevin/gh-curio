import { z } from 'zod';

/**
 * Zod schema for a repo's `info.json` payload.
 *
 * M11-T1: split the legacy monolithic `RepoFrontmatter` (in `lib/frontmatter.ts`)
 * into two ownership zones:
 *
 * - **info.json** (this file): GitHub-sourced **facts** — refreshed on every
 *   `addRepo` / `refreshMeta`. NO user/LLM-derivable fields. The mtime of
 *   `info.json` itself is the canonical "fetchedAt" timestamp; we don't
 *   duplicate it inside the JSON.
 * - **notes.md** (see `lib/notes-schema.ts`): user + LLM **derived** data
 *   (tags, reviewStatus, personalRating, relatedRepos, llmSuggestedTags,
 *   body note, …). The user's edits to these fields are NEVER overwritten
 *   by a re-fetch from GitHub.
 *
 * Why split? Two reasons:
 *
 * 1. **No destructive overwrites.** Today, calling `refreshMeta` (or even
 *    a typo in the user's edit) can clobber a field the user has been
 *    carefully curating. Splitting makes that class of bug impossible:
 *    a refresh literally cannot touch `notes.md`.
 *
 * 2. **Cheaper refresh.** The big README blob lives in `readme.md`; `info.json`
 *    stays a tiny ~1KB JSON, so a refresh path is a single small write
 *    instead of a full MD round-trip with re-parse.
 *
 * The schema intentionally uses `.default(...)` for every GitHub-sourced
 * field, so a partial GitHub response (e.g. `topics` missing on a brand-new
 * repo) parses cleanly and round-trips. Extra keys are stripped by Zod —
 * we don't want a future schema bump to silently add fields that downstream
 * code doesn't know how to render.
 *
 * `tags` and the rest of the user/LLM fields are deliberately NOT here.
 * Add a new one to `lib/notes-schema.ts` instead.
 */

export const InfoSchema = z
  .object({
    // Identifiers
    slug: z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'slug must be "owner/name"'),
    url: z.string().url(),
    title: z.string().min(1),
    description: z.string().default(''),

    // GitHub-sourced (refresh will overwrite)
    stars: z.number().int().nonnegative().default(0),
    forks: z.number().int().nonnegative().default(0),
    watchers: z.number().int().nonnegative().default(0),
    openIssues: z.number().int().nonnegative().default(0),
    defaultBranch: z.string().default('main'),
    language: z.string().nullable().default(null),
    languages: z.record(z.number()).default({}),
    license: z.string().nullable().default(null),
    createdAt: z.string().default(''),
    pushedAt: z.string().default(''),
    sizeKB: z.number().int().nonnegative().default(0),
    topics: z.array(z.string()).default([]),
  });

export type RepoInfo = z.infer<typeof InfoSchema>;

/**
 * `RepoInfo` PLUS the file's mtime as an ISO `fetchedAt` string. The
 * per-spec design (prd §5.1) uses the on-disk mtime as the canonical
 * "when did we last refresh this repo" timestamp — we don't duplicate
 * the value inside the JSON. Callers that need to make a 7-day TTL
 * decision (e.g. `lib/cache.ts:getCachedRepoMeta`) read this enriched
 * shape, not the raw `RepoInfo`.
 *
 * `fetchedAt` is `''` when the file is missing (caller should treat
 * that as "stale" via `isMetaFresh`).
 */
export interface RepoInfoWithMtime extends RepoInfo {
  /** ISO-8601 string of the `info.json` mtime, or `''` if missing. */
  fetchedAt: string;
}
