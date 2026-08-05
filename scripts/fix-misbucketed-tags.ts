#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * fix-misbucketed-tags — one-shot fixer for repos whose `notes.md`
 * frontmatter has a tag in the WRONG dimension bucket.
 *
 * Background
 * ----------
 * When a user fixes a misclassified tag by moving it to another dimension
 * (e.g. `s-ai/01-agent` → `d-ai/01-agent`, from shape → domain), the slug
 * often gets updated in frontmatter while the BUCKET KEY stays stale:
 *
 *     tags:
 *       shape: [d-ai/01-agent, ...]   # ← wrong! `d-` belongs in domain
 *       domain: []
 *
 * The repo's tag editor misrenders the tag (wrong dimension row), the
 * filter / dependency-rule pipeline reads from the wrong bucket, and
 * future rename operations cascade from the wrong anchor.
 *
 * This script walks every `repos/<owner>__<name>/notes.md`, looks up each
 * tag's CANONICAL dimension from the (merged) taxonomy, and re-buckets any
 * mismatch. The slug itself is left untouched — taxonomy is the source of
 * truth for `slug → dimension`; frontmatter just needs the bucket key fixed.
 *
 * Idempotent: a second run after the first produces zero changes.
 *
 * What about orphan tags (slugs absent from taxonomy)?
 *   Preserved in their current bucket. Cleanup belongs to
 *   `reconcileTagsAction` (server-side admin), not this script.
 *
 * What about the legacy `domain-app` bucket key?
 *   Out of scope. `lib/notes-schema.ts:normalizeLegacyBuckets` already maps
 *   `domain-app` → `domain` on read via Zod preprocess, but this script
 *   parses frontmatter via raw `gray-matter` (no Zod) to preserve comments
 *   and key order. A repo with `domain-app: [...]` will simply be missed
 *   here — that's a separate migration.
 *
 * Usage
 * -----
 *
 * Run with `tsx` (handles full TS, including the parameter-property
 * shorthand in `lib/frontmatter.ts` that Node's `--experimental-strip-types`
 * can't parse). `tsx` is the same runner used by `pnpm eval-prompts`.
 * The `pnpm` shortcut just wraps the `tsx` invocation — pass script
 * args directly after the pnpm command (no `--` separator; pnpm
 * doesn't strip `--` here and it would be parsed as an unknown arg).
 *
 *     # default — dry-run, prints what WOULD be changed without writing
 *     pnpm fix-misbucketed-tags
 *
 *     # actually write
 *     pnpm fix-misbucketed-tags --apply
 *
 *     # point at a non-default user data dir (same as the rest of the app)
 *     pnpm fix-misbucketed-tags --apply --user-dir /tmp/foo
 *
 *     # direct (no pnpm):
 *     tsx scripts/fix-misbucketed-tags.ts
 *     tsx scripts/fix-misbucketed-tags.ts --apply
 *     tsx scripts/fix-misbucketed-tags.ts --apply --user-dir /tmp/foo
 *
 * Per-line output: `<repo-slug>  <slug>: <fromDim> → <toDim>  [✓]`
 * Footer: `DRY-RUN|APPLIED: N repo(s) affected, M move(s), K orphan(s) preserved.`
 */

import matter from "gray-matter";
import { promises as fs } from "node:fs";
import { loadTaxonomy, clearTaxonomyCache } from "../lib/taxonomy";
import { atomicWrite } from "../lib/frontmatter";
import { listRepos } from "../lib/repo-store";
import { repoNotesPath, repoIdFromSlug } from "../lib/path";
import { type Dimension } from "../lib/tag-types";
// Pure helper + types live in lib/ — shared with the admin UI action.
// Import for local use; re-export so existing CLI tests still import from here.
import {
  rebucketTags,
  type TagBuckets,
  type Move,
  type OrphanEntry,
  type RebucketResult,
} from "../lib/tag-bucket-fix";
export { rebucketTags };
export type { TagBuckets, Move, OrphanEntry, RebucketResult };

/* ────────────────────────────────────────────────────────────────────────── */
/*  CLI parsing                                                               */
/* ────────────────────────────────────────────────────────────────────────── */

export interface CliArgs {
  apply: boolean;
  userDir?: string;
}

const USAGE = `fix-misbucketed-tags — move tags to their canonical dimension bucket.

Usage:
  pnpm fix-misbucketed-tags                  # dry-run (default)
  pnpm fix-misbucketed-tags --apply          # write changes
  pnpm fix-misbucketed-tags --user-dir DIR  # override CURIO_USER_DIR
  pnpm fix-misbucketed-tags --help
  tsx scripts/fix-misbucketed-tags.ts ...   # direct (same args)

Dry-run prints per-line: <repo-slug>  <slug>: <fromDim> → <toDim>
Use --apply to actually rewrite repos/<owner>__<name>/notes.md.`;

export function parseArgs(argv: string[]): CliArgs {
  const out: CliArgs = { apply: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--apply") {
      out.apply = true;
    } else if (a === "--user-dir") {
      const v = argv[++i];
      if (!v) throw new Error("--user-dir requires a path argument");
      out.userDir = v;
    } else if (a.startsWith("--user-dir=")) {
      const v = a.slice("--user-dir=".length);
      if (!v) throw new Error("--user-dir requires a path argument");
      out.userDir = v;
    } else if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}. Try --help.`);
    }
  }
  return out;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Main                                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

export interface MainResult {
  filesChanged: number;
  totalMoves: number;
  totalOrphans: number;
}

export interface MainDeps {
  /** Override for tests; defaults to `listRepos`. */
  listRepos?: typeof listRepos;
}

/**
 * Exported for the test suite. `apply` toggles whether files are written;
 * `deps.listRepos` lets tests inject a deterministic fixture list.
 */
export async function main(args: CliArgs, deps: MainDeps = {}): Promise<MainResult> {
  if (args.userDir) {
    process.env.CURIO_USER_DIR = args.userDir;
    clearTaxonomyCache(); // pick up the override on the next load
  }

  const taxonomy = await loadTaxonomy();
  const slugToDim = new Map<string, Dimension>();
  for (const tag of taxonomy.tags) {
    slugToDim.set(tag.slug, tag.dimension);
  }

  const repos = await (deps.listRepos ?? listRepos)();
  let filesChanged = 0;
  let totalMoves = 0;
  let totalOrphans = 0;

  for (const repo of repos) {
    const absPath = repoNotesPath(repoIdFromSlug(repo.slug));
    let raw: string;
    try {
      raw = await fs.readFile(absPath, "utf-8");
    } catch {
      continue; // no notes.md → nothing to fix
    }
    const parsed = matter(raw);
    if (!parsed.data || typeof parsed.data !== "object") continue;
    const tags = (parsed.data as Record<string, unknown>).tags;
    if (!tags || typeof tags !== "object") continue;

    // Coerce each bucket to string[]; missing keys → []. We intentionally
    // DON'T run the bucket list through `TagBucketsSchema` here — that would
    // also normalize `domain-app` → `domain`, which would silently rewrite
    // legacy data. This script's scope is strictly the dimension mismatch.
    const current: TagBuckets = {
      shape: asStringArray((tags as Record<string, unknown>).shape),
      modality: asStringArray((tags as Record<string, unknown>).modality),
      task: asStringArray((tags as Record<string, unknown>).task),
      domain: asStringArray((tags as Record<string, unknown>).domain),
      industry: asStringArray((tags as Record<string, unknown>).industry),
    };

    const { next, moves, orphans } = rebucketTags(current, slugToDim);
    if (moves.length === 0 && orphans.length === 0) continue;

    filesChanged++;
    totalMoves += moves.length;
    totalOrphans += orphans.length;

    for (const m of moves) {
      console.log(`[${repo.slug}]  ${m.slug}: ${m.fromDim} → ${m.toDim}${args.apply ? "  ✓" : ""}`);
    }
    for (const o of orphans) {
      console.warn(`[${repo.slug}]  orphan preserved in ${o.dim}: ${o.slug}`);
    }

    if (args.apply) {
      (parsed.data as Record<string, unknown>).tags = next;
      const serialized = matter.stringify(parsed.content, parsed.data);
      await atomicWrite(absPath, serialized);
    }
  }

  const mode = args.apply ? "APPLIED" : "DRY-RUN";
  console.log(
    `\n${mode}: ${filesChanged} repo(s) affected, ${totalMoves} move(s), ${totalOrphans} orphan(s) preserved.`,
  );
  return { filesChanged, totalMoves, totalOrphans };
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string");
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CLI entry                                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  main(args).then(
    () => process.exit(0),
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
}
