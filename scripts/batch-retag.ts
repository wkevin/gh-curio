#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * batch-retag — overnight backfill of `llmSuggestedTags` for the repos that
 * don't have any yet. Uses the Anthropic Message Batches API
 * (50% off list price, 24h SLA) and writes results back to the per-repo
 * frontmatter so the user can review them via the existing tag editor UI.
 *
 * ## Usage
 *
 *   # dry-run: show which repos WOULD be submitted, without calling the API
 *   node --experimental-strip-types --no-warnings scripts/batch-retag.ts --dry-run
 *
 *   # actually submit (uses ANTHROPIC_API_KEY from the env)
 *   node --experimental-strip-types --no-warnings scripts/batch-retag.ts
 *
 *   # cap to 100 repos
 *   node --experimental-strip-types --no-warnings scripts/batch-retag.ts --limit 100
 *
 * The `--dry-run` flag is the recommended first step — it shows the stats
 * (count, what'd be skipped and why) so the user knows what they're about
 * to spend before any API call goes out.
 *
 * ## Selection logic (`selectTargetsToRetag`)
 *
 * We DON'T retag everything — that would burn API credits on repos the
 * user already curated. The "needs retag" criteria are:
 *
 *   1. ALL four `tags` buckets are empty (no human-curated tags).
 *   2. AND `llmSuggestedTags` is also empty (no prior LLM run produced
 *      something the user hasn't reviewed yet).
 *   3. AND the repo has at least SOME signal to classify (non-empty
 *      `readme` OR `description` OR `topics`). A bare-empty repo gets
 *      skipped to avoid wasting tokens.
 *
 * Exported as a pure function so the test suite can pin down the
 * edge cases (single non-empty bucket, corrupt frontmatter, etc.)
 * without spinning up a filesystem.
 */
import { listRepos, patchRepo, readAllFullFrontmatter } from '../lib/repo-store';
import { runBatch, type BatchRepoTarget } from '../lib/llm-batch';
import { childLogger } from '../lib/logger';
import type { RepoFrontmatter } from '../lib/frontmatter';

const log = childLogger('batch-retag');

/* ────────────────────────────────────────────────────────────────────────── */
/*  Selection                                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Decide which repos should be retagged. Pure: takes a list of full
 * frontmatter objects and returns a `BatchRepoTarget[]` ready for
 * `runBatch()`.
 *
 * Exported so tests can pin down the selection rules without spinning up
 * a fake filesystem.
 */
export function selectTargetsToRetag(repos: RepoFrontmatter[]): BatchRepoTarget[] {
  const out: BatchRepoTarget[] = [];
  for (const r of repos) {
    if (!needsRetag(r)) continue;
    out.push({
      slug: r.slug,
      input: {
        readme: r.readme ?? '',
        topics: r.topics ?? [],
        language: r.language ?? null,
        description: r.description ?? '',
        repoTitle: r.title || r.slug,
        stars: r.stars,
        forks: r.forks,
        license: r.license ?? null,
        pushedAt: r.pushedAt || undefined,
      },
    });
  }
  return out;
}

/** One repo's "needs retag?" decision — split out so it's trivial to unit
 *  test the boolean predicates in isolation. Exported for tests. */
export function needsRetag(r: RepoFrontmatter): boolean {
  const t = r.tags ?? { shape: [], modality: [], task: [], 'domain': [], industry: [] };
  const anyUserTag =
    t.shape.length > 0 ||
    t.modality.length > 0 ||
    t.task.length > 0 ||
    t['domain'].length > 0;
  if (anyUserTag) return false; // user already curated — don't override

  const llm = r.llmSuggestedTags ?? [];
  if (llm.length > 0) return false; // already has unreviewed LLM suggestions

  const hasSignal =
    (r.readme ?? '').trim().length > 0 ||
    (r.description ?? '').trim().length > 0 ||
    (r.topics ?? []).length > 0;
  if (!hasSignal) return false; // nothing for the model to read

  return true;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Frontmatter write-back                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

/** One entry the user needs to review in the tag editor. Mirrors the
 *  `llmSuggestedTags` shape in the frontmatter schema. */
interface SuggestedTag {
  slug: string;
  dimension: 'shape' | 'modality' | 'task' | 'domain' | 'industry';
  confidence: number;
  rationale: string;
}

/**
 * Apply `entries` to disk: for each succeeded row, call `patchRepo` to
 * write `llmSuggestedTags` and flag `llmNeedsReview: true`. The patch path
 * is the same one the tag editor uses on the UI, so the frontmatter shape
 * stays consistent.
 *
 * Returns the list of slugs that were actually written (drops from
 * `patchRepo` are not propagated up — `patchRepo` throws on hard errors,
 * which is what we want for "the disk is full" / "the file was deleted
 * mid-run" cases).
 */
export async function writeBackResults(
  entries: Array<{ slug: string; tags: SuggestedTag[] }>,
): Promise<{ written: string[] }> {
  const written: string[] = [];
  for (const e of entries) {
    await patchRepo(e.slug, {
      llmSuggestedTags: e.tags,
      llmNeedsReview: true,
    });
    written.push(e.slug);
  }
  return { written };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CLI                                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

interface CliArgs {
  dryRun: boolean;
  limit?: number;
}

/**
 * Tiny argv parser — `--dry-run` / `--limit N` / `--limit=N`. Keeps the
 * script dependency-free (no `commander` install). Unknown flags throw
 * so a typo doesn't silently no-op.
 */
export function parseArgs(argv: string[]): CliArgs {
  const out: CliArgs = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') {
      out.dryRun = true;
    } else if (a === '--limit' || a === '-n') {
      const v = argv[++i];
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) {
        throw new Error(`--limit expects a positive integer, got ${JSON.stringify(v)}`);
      }
      out.limit = n;
    } else if (a?.startsWith('--limit=')) {
      const v = a.slice('--limit='.length);
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) {
        throw new Error(`--limit expects a positive integer, got ${JSON.stringify(v)}`);
      }
      out.limit = n;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return out;
}

/**
 * Main entry point — exported so the test suite can call it with a
 * dependency-injected `runBatch`. The CLI bottom-of-file is just the
 * `if (require.main === module)` wrapper.
 */
export async function main(args: CliArgs, deps: { runBatch?: typeof runBatch } = {}): Promise<number> {
  const repos = await readAllFullFrontmatter();
  let targets = selectTargetsToRetag(repos);

  const skippedAlreadyTagged = repos.length - targets.length;
  log.info(
    {
      status: 'selected',
      total: repos.length,
      toRetag: targets.length,
      skipped: skippedAlreadyTagged,
    },
    'batch-retag.selected',
  );

  if (args.limit && targets.length > args.limit) {
    targets = targets.slice(0, args.limit);
    log.info(
      { status: 'limited', limit: args.limit, kept: targets.length },
      'batch-retag.limited',
    );
  }

  if (targets.length === 0) {
    console.log('Nothing to retag. All repos already have tags or LLM suggestions.');
    return 0;
  }

  if (args.dryRun) {
    console.log(
      `Would submit ${targets.length} repos to Anthropic Batch API (use without --dry-run to actually submit).`,
    );
    if (targets.length <= 10) {
      for (const t of targets) console.log(`  - ${t.slug}`);
    }
    return 0;
  }

  const model = process.env.CURIO_LLM_MODEL || 'anthropic:claude-haiku-4-5';
  const submit = deps.runBatch ?? runBatch;
  const summary = await submit(targets, model);

  const writeInputs = summary.succeeded.map((s) => ({
    slug: s.slug,
    tags: s.result.tags.map((t) => ({
      slug: t.slug,
      dimension: t.dimension,
      confidence: t.confidence,
      rationale: t.rationale,
    })),
  }));
  const { written } = await writeBackResults(writeInputs);

  log.info(
    {
      status: 'done',
      batchId: summary.batchId,
      submitted: targets.length,
      written: written.length,
      dropped: summary.dropped.length,
      counts: summary.counts,
    },
    'batch-retag.done',
  );

  console.log(`Batch ${summary.batchId}:`);
  console.log(`  submitted: ${targets.length}`);
  console.log(`  wrote frontmatter for: ${written.length}`);
  console.log(`  dropped (no usable tag): ${summary.dropped.length}`);
  for (const d of summary.dropped.slice(0, 10)) {
    console.log(`    - ${d.slug}: ${d.reason}`);
  }
  if (summary.dropped.length > 10) {
    console.log(`    …and ${summary.dropped.length - 10} more`);
  }

  return 0;
}

// ESM/CJS dual-mode entry. When run via `node --experimental-strip-types`
// (or compiled to JS), this fires; when imported by the test suite as a
// module, it does not.
const isMain = ((): boolean => {
  try {
    // `import.meta.url` works in ESM; in CJS it throws and we fall back.
    const url = (import.meta as { url?: string }).url;
    if (typeof url === 'string' && url.startsWith('file://')) {
      const entry: string | undefined = process.argv[1];
      if (entry) {
        return url === `file://${entry}`;
      }
    }
  } catch {
    /* fall through */
  }
  return false;
})();

if (isMain) {
  const parsed: ReturnType<typeof parseArgs> = parseArgs(process.argv.slice(2));
  main(parsed)
    .then((code: number) => process.exit(code))
    .catch((err: unknown) => {
      // pino won't pretty-print to a CLI user's terminal, so we also
      // surface the error message directly. The structured log is still
      // emitted (stderr JSON) for downstream tools.
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`batch-retag failed: ${msg}`);
      log.error({ status: 'error', err: msg }, 'batch-retag.error');
      process.exit(1);
    });
}

// Suppress unused-import lint on `listRepos` — we keep the import so a
// future change to "use the cached list instead of the full frontmatter
// scan" is one-line (just swap the reader). For now `readAllFullFrontmatter`
// is correct because `llmSuggestedTags` and `topics` are NOT on
// `RepoSummary`.
void listRepos;