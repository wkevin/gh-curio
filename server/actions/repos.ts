'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  upsertRepo,
  getRepo as getRepoStore,
  listRepos as listReposStore,
  listTrashedRepos,
  patchRepo,
  deleteRepo as deleteRepoStore,
  restoreRepo as restoreRepoStore,
  purgeTrashedRepo,
  refreshMeta as refreshMetaStore,
  writeRepoReadme,
  type RepoSummary,
  type TrashedRepo,
} from '@/lib/repo-store';
import { rebucketTags, type Move, type OrphanEntry } from '@/lib/tag-bucket-fix';
import { isUsingCustomScraper, invalidateScraperCache, runScraper } from '@/lib/scraper';
import {
  suggestTags,
  enrichSuggestions,
  buildSuggestInputForSlug,
  applyLlmTop1,
  llmTop1Changed,
  LlmError,
  type SuggestResult,
  type EnrichedTagSuggestion,
} from '@/lib/llm';
import { parseGitHubUrl, repoSlug } from '@/lib/path';
import { getCachedRepoMeta } from '@/lib/cache';
import { enqueueBackgroundSuggest, clearBackgroundError } from '@/lib/llm-background';
import { parseRepoUrls } from '@/lib/repo-input-parser';
import { loadUserConfig, DEFAULT_USER_CONFIG } from '@/lib/user-config';
import { loadDependencies, getHiddenDims } from '@/lib/tag-dependencies';
import { loadTaxonomy } from '@/lib/taxonomy';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import type { TagBuckets } from '@/lib/frontmatter';
import { friendlyActionError } from '@/lib/friendly-error';
import {
  GitHubNotFoundError,
  GitHubRateLimitError,
  GitHubServerError,
} from '@/lib/github';
import { childLogger } from '@/lib/logger';
import { getUiVisibility, isAdminRequest } from '@/lib/ui-visibility';
import { requirePermission, PermissionDeniedError } from '@/lib/permissions';
import { recordAudit } from '@/lib/audit-log';

/** Module-scoped pino child logger for Server Action events. Tagged
 *  `module: actions.repos` so a log filter can isolate action chatter
 *  from request / scraper / llm chatter. */
const actionLog = childLogger('actions.repos');

/**
 * User-facing shape of any failure inside a Server Action. Lives on the
 * server, gets serialized over the Server Action boundary, and rendered as a
 * friendly amber/red card on the client. We deliberately do NOT pass through
 * raw SDK / GitHub error messages — those leak provider internals (model ids,
 * key fingerprints, response bodies, headers) and are noisy for end users.
 *
 * - `category`   — drives icon/colour choice and future analytics
 * - `message`    — pre-translated, human-readable, in Chinese
 * - `retryable`  — UI hint for whether "click again" is worth a try
 *
 * `category` covers BOTH LLM failures (`auth`, `rate_limit`, `context_too_long`,
 * `invalid_response`) and scraper failures (`not_found`, `github_rate_limit`,
 * `network`) so the client only has to render one card type.
 */
export interface LlmUserError {
  category:
    | 'rate_limit'
    | 'network'
    | 'auth'
    | 'context_too_long'
    | 'invalid_response'
    | 'empty_input'
    | 'not_found'
    | 'github_rate_limit'
    | 'github_server_error'
    | 'unknown';
  message: string;
  retryable: boolean;
}

/**
 * Translate any thrown error from an LLM-touching code path into a safe
 * `LlmUserError`. The category drives the user-facing copy; we do NOT trust
 * the original error message to be a useful thing to show (it can include
 * status codes, key fingerprints, response bodies, etc.).
 *
 * Falls back to `category: 'unknown'` for anything we didn't classify — the
 * raw `e.message` is shown but `retryable: true` so the user can try again.
 */
function llmErrorToUserError(e: unknown): LlmUserError {
  if (e instanceof LlmError) {
    switch (e.category) {
      case 'rate_limit':
        return {
          category: 'rate_limit',
          message: 'Claude 调用太频繁，请稍后再试',
          retryable: true,
        };
      case 'network':
        return {
          category: 'network',
          message: '网络异常，连接 Claude 失败，请检查网络后重试',
          retryable: true,
        };
      case 'auth':
        return {
          category: 'auth',
          message: 'API key 无效或过期，请检查 .env 中的 ANTHROPIC_API_KEY',
          retryable: false,
        };
      case 'context_too_long':
        return {
          category: 'context_too_long',
          message: 'README 太长，超出模型上下文，无法让 Claude 打标',
          retryable: false,
        };
      case 'invalid_response':
        return {
          category: 'invalid_response',
          message: 'Claude 返回了异常结果，请重试或检查提示词',
          retryable: true,
        };
      default:
        return {
          category: 'unknown',
          message: 'Claude 调用出现未知错误，请重试',
          retryable: true,
        };
    }
  }
  // Non-LlmError: we still surface something friendly rather than dropping it
  // on the floor. The user gets a hint, and we keep `retryable: true` because
  // we don't know whether a retry would help.
  return {
    category: 'unknown',
    message: e instanceof Error ? e.message : 'Claude 调用出现未知错误',
    retryable: true,
  };
}

/**
 * Translate any thrown error from the scraper / GitHub fetch path into a
 * safe `LlmUserError`. Mirrors the `llmErrorToUserError` shape so the UI
 * renders all errors through one card component.
 *
 * Recognises:
 *   - `GitHubNotFoundError`       → `not_found` (404)
 *   - `GitHubRateLimitError`      → `github_rate_limit` (403/429)
 *   - Network-style throws        → `network` (ECONNRESET, ETIMEDOUT, ENOTFOUND,
 *                                    EAI_AGAIN, or message contains "fetch failed")
 *   - Anything else               → `unknown` with `retryable: true`
 *
 * Custom CLI scraper errors are wrapped by `runCustomScraper()` with the
 * underlying `code` / `message` from Node, so the same network-code checks
 * below apply uniformly.
 */
function scraperErrorToUserError(e: unknown): LlmUserError {
  if (e instanceof GitHubNotFoundError) {
    return {
      category: 'not_found',
      message: `未在 GitHub 上找到仓库 ${e.id.owner}/${e.id.name}，请检查 URL 是否正确或仓库是否已删除 / 私有`,
      retryable: false,
    };
  }
  if (e instanceof GitHubRateLimitError) {
    const mins = Math.max(1, Math.round((e.resetAt.getTime() - Date.now()) / 60_000));
    return {
      category: 'github_rate_limit',
      message: `GitHub API 调用太频繁，请 ${mins} 分钟后再试（或在 .env 中设置 GITHUB_TOKEN 提高限额）`,
      retryable: true,
    };
  }
  if (e instanceof GitHubServerError) {
    const secs = Math.max(1, Math.round((e.retryAfter.getTime() - Date.now()) / 1000));
    const when = secs >= 60 ? `${Math.round(secs / 60)} 分钟后` : `${secs} 秒后`;
    return {
      category: 'github_server_error',
      message: `GitHub 服务端暂时故障（HTTP ${e.status}），请 ${when} 重试`,
      retryable: true,
    };
  }
  // Network errors from @octokit/rest, undici, or custom-CLI `spawn` failures.
  const raw = e as {
    code?: string;
    message?: string;
  };
  const code = raw?.code;
  const lower = (raw?.message ?? '').toLowerCase();
  if (
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    lower.includes('fetch failed')
  ) {
    return {
      category: 'network',
      message: '网络异常，连接 GitHub 失败，请检查网络或代理后重试',
      retryable: true,
    };
  }
  return {
    category: 'unknown',
    message: '获取仓库信息失败，请稍后重试',
    retryable: true,
  };
}

/**
 * Server Actions for repo lifecycle. Called from client components via
 * `useTransition()` / `useFormState()`. All write paths call `revalidatePath`
 * so Next.js App Router re-fetches dependent server components.
 *
 * `getRepo` / `listRepos` are also exposed as Server Actions so client
 * components can pull data on demand (e.g., refresh after edit).
 */

/* ────────────────────────────────────────────────────────────────────────── */
/*  Queries                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

export async function listReposAction(): Promise<RepoSummary[]> {
  return listReposStore();
}

export async function getRepoAction(slug: string) {
  return getRepoStore(slug);
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Add                                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

const AddRepoInput = z.object({
  url: z.string().min(1),
  /**
   * IF-12-02 / DA-17 — when true, skip the inline LLM tagging and run it
   * fire-and-forget in the background (result streams to the detail page via
   * fs-watcher/SSE). Used by the batch-add path so submit returns in ≤2s.
   */
  llmDetach: z.boolean().optional(),
});

export interface AddRepoResult {
  slug: string;
  suggestions: SuggestResult;
  /** Same suggestions as `suggestions.tags`, each joined against the live
   *  taxonomy so the UI can render the tag's `name` (e.g. "库") and
   *  `description` (e.g. "可被集成/调用的代码库") without a second lookup. */
  enriched: EnrichedTagSuggestion[];
  usingCustomScraper: boolean;
  /** True when we skipped the GitHub fetch because the MD file was fresh
   *  (within the 7-day TTL). Useful for the UI to show a "loaded from cache"
   *  indicator. */
  cacheHit: boolean;
  /** Set when `suggestTags()` failed. The repo was still saved (CRUD
   *  succeeded) — only the LLM step failed. The UI should show a friendly
   *  amber card with `message`, then proceed to the detail page. */
  llmError?: LlmUserError;
  /** Set when the GitHub scraper failed (404, rate limit, network). The repo
   *  was NOT saved — the user must fix the URL or wait and retry. The UI
   *  should show a red card with `message` and stay on the form so the user
   *  can edit the URL. */
  githubError?: LlmUserError;
  /** IF-12-02 — set when the add ran with `llmDetach: true`: the repo was
   *  saved and LLM tagging is running in the background. The UI shows an
   *  "AI 建议生成中…" state; the result arrives via fs-watcher/SSE. */
  llmPending?: boolean;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Batch add (IF-12-03 / UC-12-02)                                            */
/* ────────────────────────────────────────────────────────────────────────── */

const AddRepoBatchInput = z.object({
  /** Free-form blob of GitHub URLs / `owner/name` shorthands, mixed
   *  separators (`parseRepoUrls` does the splitting). */
  text: z.string().min(1),
});

export interface AddRepoBatchInputEntry {
  owner: string;
  name: string;
  raw: string;
}

export interface AddRepoBatchFailure {
  owner: string;
  name: string;
  /** Short reason — usually the friendly `message` from a `LlmUserError`. */
  reason: string;
  /** True when the failure is recoverable (rate-limit, transient). */
  retryable?: boolean;
}

/**
 * IF-12-03 (2026-07-27 flesh): 逐 repo 步骤记录 — 给批量添加的
 * 进度 log 提供结构化数据。`status` 是终态(`added` / `failed` /
 * `skipped` / `duplicate`);`reason` 仅在非 added 时有值。
 * `processedAt` 是 ISO 时间戳,UI 可基于此做 elapsed 显示。
 */
export interface AddRepoBatchStep {
  owner: string;
  name: string;
  status: 'added' | 'failed' | 'skipped' | 'duplicate';
  reason?: string;
  retryable?: boolean;
  processedAt: string;
}

export interface AddRepoBatchResult {
  /** Successfully added (or already-existing) slugs, in input order. */
  added: string[];
  /** Per-entry failures — one bad URL never aborts the whole batch. */
  failed: AddRepoBatchFailure[];
  /** Tokens that the parser couldn't even resolve (skipped before add). */
  skipped: Array<{ raw: string; reason: string }>;
  /** Duplicate `owner/name` occurrences (first one wins; the rest are
   *  listed here for the UI to show "已跳过 N 个重复项"). */
  duplicates: string[];
  /** IF-12-03 优化升级: 逐 repo 步骤记录 — 进度 log 消费。顺序与
   *  输入对齐(parser 解析顺序);每条都带 `processedAt` 时间戳。 */
  steps: AddRepoBatchStep[];
}

/**
 * Add N repos in one Server Action round-trip. Each entry is processed
 * serially (avoids GitHub rate-limit + `withFileLock` contention; preserves
 * observable per-row progress for the UI). LLM tagging runs in the
 * background for every entry (`llmDetach: true`) so the action returns in
 * ≤2s regardless of N.
 *
 * Single-entry failures are caught and added to `failed[]` — the rest of the
 * batch proceeds. The user can retry a single row without re-running the
 * whole batch.
 *
 * Order: parse → for each, call addRepoAction({llmDetach:true}) → accumulate.
 */
export async function addRepoBatchAction(
  input: z.infer<typeof AddRepoBatchInput>,
): Promise<AddRepoBatchResult> {
  // M13-T1 — single gate, single permission check, before any I/O.
  await requirePermission(getUiVisibility(), 'canAddRepo');
  const { text } = AddRepoBatchInput.parse(input);
  const parsed = parseRepoUrls(text);

  const added: string[] = [];
  const failed: AddRepoBatchFailure[] = [];
  // Tokens the parser couldn't even resolve → goes straight to `skipped`,
  // not `failed` (no per-row action was attempted).
  const skipped: AddRepoBatchResult['skipped'] = [...parsed.errors];
  // IF-12-03 优化升级: 逐 repo 步骤记录(进度 log 消费)
  const steps: AddRepoBatchStep[] = parsed.errors.map((e) => ({
    owner: '',
    name: e.raw,
    status: 'skipped' as const,
    reason: e.reason,
    processedAt: new Date().toISOString(),
  }));

  for (const repo of parsed.repos) {
    const url = `https://github.com/${repo.owner}/${repo.name}`;
    const processedAt = new Date().toISOString();
    try {
      const r = await addRepoAction({ url, llmDetach: true });
      if (r.githubError) {
        // Soft failure (404 / 403 / 429 / 5xx / network) — the action
        // reports a `slug` and a `githubError`. We don't record it as
        // `added` (no repo was saved) and surface the friendly message in
        // `failed[]` so the UI can show "× owner/name: <reason>".
        failed.push({
          owner: repo.owner,
          name: repo.name,
          reason: r.githubError.message,
          retryable: r.githubError.retryable,
        });
        steps.push({
          owner: repo.owner,
          name: repo.name,
          status: 'failed',
          reason: r.githubError.message,
          retryable: r.githubError.retryable,
          processedAt,
        });
      } else {
        added.push(r.slug);
        steps.push({
          owner: repo.owner,
          name: repo.name,
          status: 'added',
          processedAt,
        });
      }
    } catch (e) {
      // Hard failure (invalid url, permission denied, lock timeout). These
      // are programming/perms errors, not GitHub-side — use friendlyActionError
      // to zh-ify if the message is recognizable.
      const reason = friendlyActionError(e);
      failed.push({ owner: repo.owner, name: repo.name, reason });
      steps.push({
        owner: repo.owner,
        name: repo.name,
        status: 'failed',
        reason,
        processedAt,
      });
    }
  }

  // Final revalidate once at the end (individual `addRepoAction` calls
  // already revalidated; this is harmless and ensures the list view picks
  // up the new rows even if a single add was a no-op).
  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath('/repos/new');

  return { added, failed, skipped, duplicates: parsed.duplicates, steps };
}

export async function addRepoAction(input: z.infer<typeof AddRepoInput>): Promise<AddRepoResult> {
  // M13-T1: gate this write against `canAddRepo` BEFORE any I/O — a tampered
  // client cannot bypass the gate, the server re-checks at action time.
  await requirePermission(getUiVisibility(), 'canAddRepo');
  const { url, llmDetach } = AddRepoInput.parse(input);
  const id = parseGitHubUrl(url);
  if (!id) {
    throw new Error(`Invalid GitHub URL: ${url}`);
  }
  const slug = repoSlug(id);

  // 0. Check the cache layers (frontmatter → on-disk) BEFORE the network.
  //    `getCachedRepoMeta` is the smart helper: it prefers the fresh
  //    frontmatter, but falls back to the on-disk JSON cache when the
  //    frontmatter's `readme` is empty (e.g. pre-M2 MD files that
  //    predate `topics` / `readme` being persisted). A non-null return
  //    here means we can skip the GitHub fetch entirely.
  const existing = await getRepoStore(slug);

  // `sizeKB` is optional on `RepoDoc` but required by the `RepoFrontmatter`
  // shape that `getCachedRepoMeta` accepts. Older MD files (pre-M2) won't
  // have it, so coalesce to 0 — same pattern as `refreshRepoAction`.
  const frontmatterLike = existing
    ? { ...existing, sizeKB: existing.sizeKB ?? 0 }
    : null;

  // 1. Decide `meta` + `cacheHit` in one place so the compiler can see
  //    that exactly one branch assigns `meta`.
  //
  //    Scraper failures here are SOFT — we return them as `githubError` so
  //    the UI can show a friendly red card and let the user fix the URL
  //    without losing what they typed. We do NOT write a half-broken MD
  //    file: a repo we couldn't fetch shouldn't be tracked.
  //
  //    M11-T2: we delegate the cold fetch to `runScraper` (not the
  //    lower-level `fetchRepoMeta` + `fetchRepoReadme` pair) because
  //    `runScraper` honors the e2e custom-CLI contract at
  //    `scripts/scraper/index.js` — see `lib/scraper.ts:runCustomScraper`.
  //    The CLI stub is the ONLY way the e2e suite avoids real GitHub
  //    network calls; calling `fetchRepoMeta` directly would bypass it
  //    and break the test. The standalone `fetchRepoReadme` function
  //    is still defined in `lib/github.ts` for callers that want JUST
  //    the readme (e.g. a future "refresh readme only" button) and is
  //    exercised by `lib/__tests__/github.test.ts`.
  let meta: import('@/lib/github').RepoMeta;
  let cacheHit: boolean;
  let githubError: LlmUserError | undefined;
  try {
    if (frontmatterLike) {
      const cached = await getCachedRepoMeta(id.owner, id.name, frontmatterLike);
      if (cached) {
        meta = cached;
        cacheHit = true;
      } else {
        // Cold path — `runScraper` checks the in-memory + on-disk cache
        // before touching the network, so this still honours the 7-day
        // TTL even on a brand-new MD file. The returned `meta.readme`
        // is the full README (post-M11-T2 the legacy ≤2KB cap is gone).
        meta = await runScraper(url);
        cacheHit = false;
      }
    } else {
      // No existing MD file — must scrape (or hit the cold-path cache).
      meta = await runScraper(url);
      cacheHit = false;
    }
  } catch (e) {
    githubError = scraperErrorToUserError(e);
    // Empty SuggestResult so the UI can render without throwing NPEs.
    const empty: SuggestResult = { tags: [], needsReview: true, dropped: [], skipped: true, reason: 'no-provider' };
    return {
      slug,
      suggestions: empty,
      enriched: [],
      usingCustomScraper: isUsingCustomScraper(),
      cacheHit: false,
      ...(githubError ? { githubError } : {}),
    };
  }

  // 2.5 IF-12-02 / DA-17 — write the repo file (info.json + readme.md)
  //     BEFORE the LLM step so the detached path can return immediately
  //     after enqueueing. The LLM is a "best-effort enrichment" — the user
  //     has a perfectly good record once the write succeeds.
  await upsertRepo(
    {
      url,
      scraped: meta,
      // Intentionally omit `tags` — the AddRepo form will call
      // `updateRepoTagsAction` with the user's selected subset after they
      // confirm. See M7-T1.
      // Leave reviewStatus/priority/confidence at defaults.
    },
    '',
  );

  // UC-09-05 — record the add in the audit log. Fires before the LLM /
  // readme / revalidate branches so both the blocking and `llmDetach`
  // paths emit a single `addRepo` row. Without this, the admin timeline
  // only saw the follow-up `updateRepoTags` (bug 2026-08-15: `addRepo`
  // was in the enum but no caller emitted it).
  recordAudit('addRepo', { slug });

  // M11-T2 — persist the full README to `<slug>/readme.md`. Best-effort:
  // a failure here (disk full, permission flapping) is non-fatal — we warn
  // and let the next refresh fill it in.
  try {
    await writeRepoReadme(slug, meta.readme ?? '');
  } catch (err) {
    actionLog.warn(
      { slug, err: (err as Error).message },
      'failed to persist readme.md during add; repo saved without readme',
    );
  }

  // 2.6 IF-12-02 / DA-17 — DETACHED LLM path. Skip the blocking 5-15s
  //     `suggestTags` call; enqueue a fire-and-forget background suggest
  //     (result streams to the detail page via fs-watcher/SSE), and
  //     return immediately. Used by the batch-add path so submit returns
  //     in ≤2s even for many repos.
  if (llmDetach) {
    clearBackgroundError(slug);
    enqueueBackgroundSuggest(slug, meta);
    revalidatePath('/');
    revalidatePath('/repos');
    revalidatePath(`/repos/${slug}`);
    return {
      slug,
      // Empty suggestions with llmPending=true tells the UI to show the
      // "AI 建议生成中…" state until the background suggest lands via SSE.
      suggestions: { tags: [], needsReview: true, dropped: [], skipped: true },
      enriched: [],
      usingCustomScraper: isUsingCustomScraper(),
      cacheHit,
      llmPending: true,
    };
  }

  // 3. Ask Claude to suggest tags (gracefully degrades if key missing).
  //    Always re-runs even on cache hit — tagging depends on current model
  //    and closed-vocabulary state, both cheap to recompute.
  //
  //    M11-T2: the LLM input is assembled from the ON-DISK state
  //    (`<slug>/readme.md` + `<slug>/info.json`) via `buildSuggestInputForSlug`,
  //    not from the in-memory `meta`. The on-disk readme is the same
  //    `meta.readme` we just fetched, but going through disk means the
  //    LLM sees EXACTLY what the rest of the app sees (and what we'd
  //    re-read after a future refresh), so a future "edit the readme
  //    file by hand" path Just Works without divergent LLM inputs.
  //
  //    LLM failures here are SOFT — we still want the repo saved and the
  //    user redirected to the detail page. The repo was successfully fetched
  //    and is a perfectly good record; only the tag-suggestion step failed.
  //    We capture the error in `llmError` so the UI can show a friendly
  //    amber card, and proceed with an empty `SuggestResult` so the file
  //    write below doesn't break.
  let suggestions: SuggestResult;
  let llmError: LlmUserError | undefined;
  try {
    const suggestInput = await buildSuggestInputForSlug(slug, meta);
    suggestions = await suggestTags(suggestInput);
  } catch (e) {
    suggestions = { tags: [], needsReview: true, dropped: [], skipped: true, reason: 'no-provider' };
    llmError = llmErrorToUserError(e);
  }

  // 4. Persist the raw suggestions + needsReview flag so the UI can show
  //    the full diff even after a refresh. Skip when the LLM call failed —
  //    we have nothing to persist and `patchRepo` would just write empties.
  const llmNeedsReview = suggestions.needsReview || suggestions.tags.length === 0;
  if (!llmError && (suggestions.tags.length > 0 || llmNeedsReview)) {
    await patchRepo(slug, {
      llmSuggestedTags: suggestions.tags,
      llmNeedsReview,
    });
  }

  // 4.5 UC-04-08 / IF-04-12 — admin-only auto-apply top-1.
  //
  //     Single-repo add AND admin mode AND the user has opted in via
  //     `$USER_ROOT/config.json:isAutoApplyTop1Tags` → for each empty
  //     dim, take the LLM's highest-confidence suggestion and write it
  //     straight into `tags[]`. Pure function (`applyLlmTop1`) keeps the
  //     no-op case off the disk (UI revalidation is conditional on
  //     `llmTop1Changed`).
  //
  //     Why gates:
  //     - `existing == null` (i.e. we created, not refreshed) → only
  //       first-time adds auto-apply, never second-guess a re-suggest.
  //     - `getUiVisibility().canEditRepoTags` → admin's repo-tag write
  //       permission. Without it a non-admin user with the config flag
  //       `true` (somehow) still can't bypass the matrix.
  //     - `isAutoApplyTop1Tags` flag → opt-in (default `false`).
  //     - Skip if the LLM call above returned nothing useful — `applyLlmTop1`
  //       already tolerates an empty `tags[]` and returns the same buckets
  //       unchanged, but we avoid the fs work entirely.
  if (
    !llmError &&
    suggestions.tags.length > 0 &&
    existing == null &&
    (await getUiVisibility()).canEditRepoTags
  ) {
    let cfg;
    try {
      cfg = await loadUserConfig();
    } catch {
      cfg = DEFAULT_USER_CONFIG;
    }
    if (cfg.isAutoApplyTop1Tags) {
      try {
        const deps = await loadDependencies();
        const shapeSlugs = suggestions.tags
          .filter((t) => t.dimension === 'shape')
          .map((t) => t.slug);
        const hiddenDims = new Set(
          getHiddenDims(deps, { shape: shapeSlugs }),
        );
        const emptyBuckets: TagBuckets = {
          shape: [],
          modality: [],
          task: [],
          'domain': [],
          industry: [],
        };
        const next = applyLlmTop1(suggestions, emptyBuckets, {
          hiddenDims,
        });
        if (llmTop1Changed(emptyBuckets, next)) {
          await patchRepo(slug, { tags: next });
          actionLog.info(
            { slug, dims: Object.entries(next).filter(([, v]) => v.length).map(([k]) => k) },
            'UC-04-08: applied LLM top-1 tags to fresh repo',
          );
        }
      } catch (err) {
        // Top-1 is a UX nicety; never block the add on its failure.
        actionLog.warn(
          { slug, err: (err as Error).message },
          'UC-04-08: applyLlmTop1 failed; leaving tags empty',
        );
      }
    }
  }

  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
  return {
    slug,
    suggestions,
    enriched: await enrichSuggestions(suggestions.tags),
    usingCustomScraper: isUsingCustomScraper(),
    cacheHit,
    ...(llmError ? { llmError } : {}),
    ...(githubError ? { githubError } : {}),
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Refresh (re-fetch GitHub data, re-suggest tags)                           */
/* ────────────────────────────────────────────────────────────────────────── */

export interface RefreshRepoResult {
  changed: boolean;
  cacheHit: boolean;
  /** Set when the GitHub fetch failed (404, rate limit, network). The MD
   *  file is left untouched so the user keeps their existing notes / tags.
   *  The UI should show a friendly red card with `message` and offer to
   *  retry once the underlying issue is resolved. */
  githubError?: LlmUserError;
  /** Set when the LLM tagger failed (rate limit, auth, …). The MD file's
   *  `llmSuggestedTags` is left untouched — no destructive overwrites from
   *  a failed call. The UI shows a friendly amber card. */
  llmError?: LlmUserError;
}

export async function refreshRepoAction(
  slug: string,
  options: { force?: boolean } = {},
): Promise<RefreshRepoResult> {
  const doc = await getRepoStore(slug);
  if (!doc) throw new Error(`Repo not found: ${slug}`);

  // 1. Decide whether to skip the GitHub fetch (TTL gate). Mirrors the
  //    7-day rule from `github.repo.compare.sh`. When forced, we always
  //    invalidate the cache first so even a stale on-disk entry cannot
  //    short-circuit the refresh.
  //
  //    `getCachedRepoMeta` is the smart cache helper: it prefers the
  //    fresh frontmatter, but falls back to the on-disk JSON cache when
  //    the frontmatter's `readme` is empty (e.g. pre-M2 MD files that
  //    predate `topics` / `readme` being persisted). This closes the
  //    gap that previously forced a re-fetch on every refresh for
  //    legacy repos.
  const id = parseGitHubUrl(slug);
  if (!id) throw new Error(`Invalid slug: ${slug}`);
  // `sizeKB` is optional on `RepoDoc` but required by the `RepoFrontmatter`
  // shape that `getCachedRepoMeta` accepts. Older MD files (pre-M2) won't
  // have it, so coalesce to 0.
  const frontmatterLike = { ...doc, sizeKB: doc.sizeKB ?? 0 };

  // 1. Decide `meta` + `cacheHit` in one place so the compiler can see
  //    that exactly one branch assigns `meta`.
  //
  //    Scraper failures are SOFT — we return them as `githubError` so the
  //    user can see their existing notes / tags unchanged and decide
  //    whether to retry. We do NOT throw, because a transient network
  //    blip should not blow away the user's data.
  let meta: import('@/lib/github').RepoMeta;
  let cacheHit: boolean;
  let githubError: LlmUserError | undefined;
  try {
    if (!options.force) {
      const cached = await getCachedRepoMeta(id.owner, id.name, frontmatterLike);
      if (cached) {
        meta = cached;
        cacheHit = true;
      } else {
        // Single fetch — previously this action called `runScraper` twice
        // (once inside `refreshMetaStore`, once directly here). We now reuse
        // the meta returned by `refreshMetaStore`.
        const result = await refreshMetaStore(slug);
        meta = result.meta;
        cacheHit = false;
      }
    } else {
      // Forced: invalidate first so even a stale on-disk entry cannot
      // short-circuit the refresh, then re-fetch.
      await invalidateScraperCache(slug);
      const result = await refreshMetaStore(slug);
      meta = result.meta;
      cacheHit = false;
    }
  } catch (e) {
    githubError = scraperErrorToUserError(e);
    revalidatePath(`/repos/${slug}`);
    return {
      changed: false,
      cacheHit: false,
      ...(githubError ? { githubError } : {}),
    };
  }

  // 2. Re-suggest tags using whatever meta we ended up with (cached or fresh).
  //
  //    M11-T2: the LLM input is built from the on-disk `readme.md` +
  //    `info.json` via `buildSuggestInputForSlug`, just like the add
  //    path. We pass the freshly-fetched `meta` so a cold-refresh where
  //    the parallel fetch just landed keeps the LLM input up-to-date
  //    even if the write to `readme.md` (handled inside
  //    `refreshMetaStore`) has not yet settled. Cached-meta path uses
  //    the on-disk files directly.
  //
  //    LLM failures are SOFT — return them as `llmError` so the UI can show
  //    a friendly amber card. The existing `llmSuggestedTags` in the MD is
  //    left untouched (no destructive overwrites from a failed call).
  let suggestions: SuggestResult | undefined;
  let llmError: LlmUserError | undefined;
  try {
    const suggestInput = await buildSuggestInputForSlug(slug, meta);
    suggestions = await suggestTags(suggestInput);
  } catch (e) {
    llmError = llmErrorToUserError(e);
  }

  if (suggestions) {
    await patchRepo(slug, {
      llmSuggestedTags: suggestions.tags,
      llmNeedsReview: suggestions.needsReview,
    });
  }

  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
  return {
    changed: !cacheHit,
    cacheHit,
    ...(llmError ? { llmError } : {}),
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Re-suggest (smart-tagger, no GitHub fetch)                                */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Re-run the LLM tagger against the metadata already cached in the MD file
 * (`doc.readme` / `doc.topics` / `doc.language` / `doc.description`, plus
 * the GitHub-sourced signals we now feed the prompt: `repoTitle`, `stars`,
 * `forks`, `license`, `pushedAt`). Distinct from `refreshRepoAction`, which
 * re-fetches GitHub first; this is a cheap "ask Claude again" pass.
 *
 * Persists the new `llmSuggestedTags` + `llmNeedsReview` to the frontmatter
 * and returns the same suggestions enriched with the tag's `name` and
 * `description` from the taxonomy, so the UI can render meaningful labels
 * without a second round-trip.
 */
export interface ReSuggestResult {
  suggestions: SuggestResult;
  enriched: EnrichedTagSuggestion[];
  /** Set when `suggestTags()` failed. The detail page can show a friendly
   *  amber card with `message`; the existing `llmSuggestedTags` in the MD
   *  file is left untouched (no destructive overwrites from a failed call). */
  llmError?: LlmUserError;
}

export async function reSuggestTagsAction(
  slug: string,
  /** IF-17-01 优化升级 #6: 共用审核队列 opts.refresh 控制是否先拉 GitHub。
   *  默认 `false` —— 复用 on-disk `readme.md` + `info.json`(免无故 GitHub
   *  请求),只有管理员在 queue UI 显式点「重读 GitHub」才 `true`,这时走
   *  scraper 拉最新 meta(刷 `readme.md` + `info.json`)再喂给 LLM。 */
  options: { refresh?: boolean } = {},
): Promise<ReSuggestResult> {
  expectSlug(slug);
  const doc = await getRepoStore(slug);
  if (!doc) throw new Error(`Repo not found: ${slug}`);

  // IF-17-01 优化升级 #6: 显式 refresh 时先拉 GitHub;默认走盘上 cache
  // (免无故 GitHub 请求 — 共用审核队列的「默认本地、显式刷新」约定)。
  // Pull 失败不阻塞 LLM 流程(走 actionLog.warn,继续用盘上版本)。
  // refreshMetaStore 已经无条件刷 readme + info.json(7d TTL 走
  // refreshRepoAction,这层 server action 直接 ingest 即可)。
  if (options.refresh) {
    try {
      await refreshMetaStore(slug);
    } catch (e) {
      actionLog.warn(
        { slug, err: (e as Error).message },
        'reSuggestTagsAction: refreshMetaStore failed; continuing with on-disk cache',
      );
    }
  }

  // LLM failures are SOFT — return them as `llmError` so the UI can render
  // a friendly message and let the user retry. Slug + repo-existence errors
  // above still throw (those are real bugs / bad input).
  let suggestions: SuggestResult;
  let llmError: LlmUserError | undefined;
  try {
    // M11-T2: pull the LLM input from the on-disk `readme.md` + `info.json`
    // via the shared helper. The fallback in `buildSuggestInputForSlug`
    // (description + topics when readme.md is missing) ensures the LLM
    // is never handed an empty-input payload for repos without a README.
    suggestions = await suggestTags(await buildSuggestInputForSlug(slug));
  } catch (e) {
    suggestions = { tags: [], needsReview: true, dropped: [], skipped: true, reason: 'no-provider' };
    llmError = llmErrorToUserError(e);
  }

  if (!llmError) {
    // UC-14-01: re-suggest 直接覆写 doc.tags(不再需要从候选 list 一个个
    // apply)。IF-17-01 优化升级:用 applyLlmTop1 模式(等价于从空 buckets
    // 起)保证 top-1 语义 —— 之前手 push 把所有 confidence > 0 的 LLM 建议
    // 全写进 tags,会引入 top2+ 的违规行为;改为只入每个 dim 的最高
    // confidence 1 个 slug,与 spec (IF-17-01 / UC-04-08 / UC-13-01) 一致。
    const emptyBuckets: TagBuckets = { shape: [], modality: [], task: [], 'domain': [], industry: [] };
    const hiddenDims = new Set(
      getHiddenDims(
        // UC-13-01 优化升级 — same deps lookup as addRepoAction;shape-only
        // gate for `model`/`dataset` (lib/tag-dependencies 走所有 dim 仅
        // 一次) — reuse addRepoAction 已成熟的提取:
        // (从 ensureSuggestInput shapeSlugs;这里 extra safe 走 getDeps)
        [] /* shape-only simple */ as never,
        // getHiddenDims signature accepts initial-shape 数组;
        // 用当前 repo 的 shape 推导更精准:
        { shape: [...emptyBuckets.shape] },
      ),
    );
    const newBuckets = applyLlmTop1(suggestions, emptyBuckets, { hiddenDims });
    await patchRepo(slug, {
      tags: newBuckets,
      llmSuggestedTags: suggestions.tags,
      llmNeedsReview: suggestions.needsReview,
    });
  }

  revalidatePath(`/repos/${slug}`);
  return {
    suggestions,
    enriched: await enrichSuggestions(suggestions.tags),
    ...(llmError ? { llmError } : {}),
  };
}

/** Local helper so both addRepoAction and reSuggestTagsAction slug-validate. */
function expectSlug(s: string): void {
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(s)) {
    throw new Error(`invalid slug "${s}" (expected "owner/name")`);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  IF-17-01 — admin batch auto-tag (2026-07-25 flesh: 共用审核队列外壳)       */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Flesh 2026-07-25 split the old one-shot `batchAutoTagAction()` into two
 * server actions driven by a client-side queue. UC-04-08 § "批量标注"
 * (this PR rename) and UC-16-01 § "批量纠错" share the same queue shell;
 * both call `reSuggestTagsAction(slug, { refresh })` to handle a single
 * repo at a time, with admin gating + an audit row per confirmed step.
 *
 *   - listBatchAutoTagTargetsAction() — admin read, returns the slugs
 *     of every repo whose 4 tag dimensions are still all empty. No
 *     network calls, no audit record (pure scan).
 *   - batchAutoTagStepAction(slug, opts) — admin write, performs
 *     one re-suggest (+ opt-in GitHub refresh) and records an audit
 *     row per *confirmed* step. Soft-failures surface in the return
 *     shape so the queue UI can show the LLM error in-line without
 *     abandoning the rest.
 *
 * The client (`<BatchAutoTagQueue>`) maintains queue state in
 * `useState` (not persisted), per flesh spec 「关闭即结束 session,
 * 未处理项下次重新扫描」. Skip = no call; Apply = step with default
 * (local cache) refresh=false; Re-read GitHub = step with refresh=true.
 */

/** Admin-read scan — pure, no IO beyond listing repos. */
export async function listBatchAutoTagTargetsAction(): Promise<{ slugs: string[] }> {
  if (!(await isAdminRequest())) {
    throw new PermissionDeniedError(
      'canEditRepoTags',
      'listBatchAutoTagTargetsAction 仅管理员可用',
    );
  }
  const repos = await listReposStore();
  const isEmpty = (t: TagBuckets): boolean =>
    t.shape.length === 0 &&
    t.modality.length === 0 &&
    t.task.length === 0 &&
    t.domain.length === 0 &&
    t.industry.length === 0;
  return { slugs: repos.filter((r) => isEmpty(r.tags)).map((r) => r.slug) };
}

export interface BatchAutoTagStepResult {
  /** Slug actually processed. */
  slug: string;
  /** True when the LLM was reached AND top-1 was applied; false on skip
   *  (e.g. soft LLM failure). UI uses this to drive its progress count. */
  applied: boolean;
  /** Number of dim the LLM top-1 fill hit (0 when nothing was applied). */
  dimsApplied: number;
  /** Set when the LLM call soft-failed; the queue UI shows a friendly
   *  message inline so the admin can retry (without losing the rest of
   *  the queue). */
  llmError?: LlmUserError;
  /** True if `opts.refresh` led to a fresh GitHub fetch. */
  refreshed: boolean;
}

/**
 * Admin-write — run a single re-suggest. The client queue advances only
 * after this returns (whether successful or soft-failed). Hard errors
 * throw so the queue can mark the row as failed in its summary.
 */
export async function batchAutoTagStepAction(
  slug: string,
  /** `refresh=true` re-pulls GitHub metadata before prompting the LLM;
   *  default false reads the on-disk `readme.md` + `info.json`. */
  options: { refresh?: boolean } = {},
): Promise<BatchAutoTagStepResult> {
  if (!(await isAdminRequest())) {
    throw new PermissionDeniedError('canEditRepoTags', 'batchAutoTag 仅管理员可用');
  }
  expectSlug(slug);

  let appliedTags = 0;
  let llmError: LlmUserError | undefined;
  try {
    const result = await reSuggestTagsAction(slug, { refresh: options.refresh ?? false });
    if (result.llmError) {
      llmError = result.llmError;
      appliedTags = 0;
    } else {
      // Count dims with at least one applied slug (re-deriving from the
      // freshly-persisted doc rather than from the result payload, so a
      // partial apply (e.g. hidden dim) is captured correctly).
      const doc = await getRepoStore(slug);
      if (doc) {
        appliedTags = [
          doc.tags.shape,
          doc.tags.modality,
          doc.tags.task,
          doc.tags['domain'],
        ].filter((arr) => Array.isArray(arr) && arr.length > 0).length;
      }
    }
  } catch (e) {
    // Hard failure — re-throw so the queue UI marks the row as failed.
    throw e;
  }

  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
  // UC-04-08 优化升级 — per-confirmed-step audit row so admins can
  // review the history in /admin/audit (apply vs refresh opt).
  recordAudit('batchAutoTag', {
    fields: [options.refresh ? 'refresh' : 'local', `slug:${slug}`, `applied:${appliedTags}`],
    result: llmError ? 'error' : 'ok',
    ...(llmError ? { error: llmError.message } : {}),
  });
  return {
    slug,
    applied: !llmError,
    dimsApplied: appliedTags,
    ...(llmError ? { llmError } : {}),
    refreshed: options.refresh ?? false,
  };
}

/** @deprecated kept as an alias for `listBatchAutoTagTargetsAction` —
 *  pre-flesh callers (and tests) that expected the one-shot shape can
 *  no longer rely on this; the queue UI drives `step()` per repo. Use
 *  the new pair explicitly. */
export async function batchAutoTagAction(): Promise<{ slugs: string[] }> {
  return listBatchAutoTagTargetsAction();
}

/**
 * UC-14-06 优化升级 (2026-07-28): industry 维度批量回填入口。
 *
 * 与 `listBatchAutoTagTargetsAction` 共享审核队列外壳(走
 * `batchAutoTagStepAction`,因 `applyLlmTop1` 只填 EMPTY 维度),
 * 唯一区别是目标筛选:只挑「industry 空 + 至少 1 个其他 dim 已填」的
 * repo。admin 在 `/admin` 面板触发后逐个审,确认后才写。
 */
export async function listBatchIndustryTagTargetsAction(): Promise<{ slugs: string[] }> {
  if (!(await isAdminRequest())) {
    throw new PermissionDeniedError(
      'canEditRepoTags',
      'listBatchIndustryTagTargetsAction 仅管理员可用',
    );
  }
  const repos = await listReposStore();
  const isIndustryEmpty = (t: TagBuckets): boolean => t.industry.length === 0;
  const hasAnyOther = (t: TagBuckets): boolean =>
    t.shape.length > 0 ||
    t.modality.length > 0 ||
    t.task.length > 0 ||
    t.domain.length > 0;
  return {
    slugs: repos.filter((r) => isIndustryEmpty(r.tags) && hasAnyOther(r.tags)).map((r) => r.slug),
  };
}


/* ────────────────────────────────────────────────────────────────────────── */
/*  IF-19-02 — reconcileTagsAction (UC-16-01 admin reconcile actions)         */
/* ────────────────────────────────────────────────────────────────────────── */

// Legacy (pre-flesh) bulk shape — kept exported so the existing UI / tests
// keep their existing `ReconcileResult` / `ReconcileDecision` contract.
//
// `slug` is the **orphan tag slug** (e.g. `my-old-shape`), NOT the repo
// slug. The server iterates the affected repos internally; if the caller
// wants to apply to a single repo only (per-(slug, repo) exclusion used
// by the panel), set `repoSlug` to that one repo's `owner/name`.
export interface ReconcileDecision {
  slug: string;
  action: 'delete' | 'map' | 'resuggest';
  mapTo?: string;
  /**
   * Optional: scope this decision to ONE repo instead of all repos that
   * carry `slug`. Used by the per-(slug, repo) exclusion flow in
   * `reconcile-panel.tsx`; absent ⇒ apply to every repo (the bulk path).
   */
  repoSlug?: string;
}
export interface ReconcileFailedEntry {
  slug: string;
  message: string;
}
export interface ReconcileResult {
  scanned: number;
  orphanSlugs: string[];
  affected: number;
  failed: ReconcileFailedEntry[];
}

// 2026-07-25 flesh split — for the 共用审核队列外壳:
// - listReconcileTargetsAction() returns per-repo pending items (each is
//   one repo with at least one orphan tag, plus mapping candidates).
// - reconcileStepAction applies ONE decision to ONE repo. Reuses
//   `reSuggestTagsAction(slug, { refresh })` for the `resuggest` action
//   so the 「默认本地、显式刷新」 contract is shared with batchAutoTag.

/** Per-repo pending item surfaced by `listReconcileTargetsAction`. */
export interface ReconcileQueueItem {
  /** Stable identifier for the queue shell (slug). */
  id: string;
  repoSlug: string;
  /** Dim → list of orphan slugs that landed in this repo (drive the
   *  deletion / mapping UI). */
  orphanByDim: Partial<Record<'shape' | 'modality' | 'task' | 'domain' | 'industry', string[]>>;
  /** Mapping candidates (already-known slugs in the same dim) so the
   *  drop-down for 「映射到现存 slug」 is populated without a second
   *  server round-trip. */
  candidatesByDim: Record<'shape' | 'modality' | 'task' | 'domain', string[]>;
  /**
   * IF-19-02 优化升级 #6 (2026-07-28): 第三来源信号 reasons[]。
   * 聚合 `reviewStatus` 待复核 / `llmNeedsReview` / orphan 异常三类
   * 信号,按 slug 去重。UI 用此判断: 若有 'orphan' 阻止直接通过,
   * 其余可走「确认通过」原子写。 */
  reasons: ReconcileQueueReason[];
}

export type ReconcileQueueReason =
  | { kind: 'reviewStatus'; status: 'reading' | 'to-try' }
  | { kind: 'llmNeedsReview' }
  | { kind: 'orphan'; dim: Dimension; slug: string };

/** What the queue UI hands the server on each step. `resuggest.refresh`
 *  opts into a fresh GitHub pull (same contract as `batchAutoTagStepAction`);
 *  the `mappings` payload lets the admin map specific orphan slugs to
 *  specific known slugs within this repo on the same step. */
export interface ReconcileStepDecision {
  action: 'skip' | 'delete' | 'resuggest' | { kind: 'map'; mappings: Array<{ from: string; to: string }> };
  refresh?: boolean;
}

export interface ReconcileStepResult {
  repoSlug: string;
  applied: boolean;
  /** True when the decision mutated the on-disk repo (delete / map /
   *  resuggest). Skip → false. */
  mutated: boolean;
  /** Set when the step hard-failed — the queue UI marks the row as
   *  failed but advances the cursor anyway so the rest of the queue
   *  is not stranded. */
  message?: string;
}

/** IF-19-02 优化升级 #6 — admin-read scan: return per-repo queue items.
 *  Pure read (no LLM / no fs write); queue UI drives one step at a time. */
export async function listReconcileTargetsAction(): Promise<{
  items: ReconcileQueueItem[];
}> {
  if (!(await isAdminRequest())) {
    throw new PermissionDeniedError('canEditRepoTags', 'tag 对账清理仅管理员可用');
  }
  const [repos, taxonomy] = await Promise.all([listReposStore(), loadTaxonomy()]);
  const knownSet = new Set(taxonomy.tags.map((t) => t.slug));
  const knownByDim: Record<Dimension, string[]> = {
    shape: [],
    modality: [],
    task: [],
    'domain': [],
    industry: [],
  };
  for (const t of taxonomy.tags) {
    if (isDim(t.dimension)) knownByDim[t.dimension].push(t.slug);
  }

  type Dim = Dimension;
  function isDim(s: string): s is Dim {
    return (ALL_DIMS as readonly string[]).includes(s);
  }
  const items: ReconcileQueueItem[] = [];
  for (const r of repos) {
    const tags = r.tags as TagBuckets;
    const orphanByDim: ReconcileQueueItem['orphanByDim'] = {};
    const reasons: ReconcileQueueReason[] = [];
    let hasAny = false;
    // IF-19-02 优化升级 #6: 第三来源 — 聚合 reviewStatus 待复核 / llmNeedsReview / orphan
    // reviewStatus 'reading' / 'to-try' → 待复核信号
    if (r.reviewStatus === 'reading' || r.reviewStatus === 'to-try') {
      reasons.push({ kind: 'reviewStatus', status: r.reviewStatus });
      hasAny = true;
    }
    // llmNeedsReview 单独也算信号
    if (r.llmNeedsReview) {
      reasons.push({ kind: 'llmNeedsReview' });
      hasAny = true;
    }
    for (const dim of ['shape', 'modality', 'task', 'domain'] as Dim[]) {
      const orphans: string[] = [];
      for (const slug of tags[dim]) {
        if (!knownSet.has(slug)) orphans.push(slug);
      }
      if (orphans.length > 0) {
        orphanByDim[dim] = orphans;
        for (const slug of orphans) {
          reasons.push({ kind: 'orphan', dim, slug });
        }
        hasAny = true;
      }
    }
    if (hasAny) {
      items.push({
        id: r.slug,
        repoSlug: r.slug,
        orphanByDim,
        candidatesByDim: knownByDim,
        reasons,
      });
    }
  }
  return { items };
}

/**
 * UC-16-01 优化升级 (2026-07-28): 「批量复核」第三来源确认通过。
 *
 * 校验 `repoSlug` 当前 `reasons` 是否有 orphan 异常 — 有则
 * 拒绝直接通过(必须先纠错,IF-19-02 的 delete / map / resuggest
 * 路径);否则原子写 reviewStatus='digested' + 清除 llmNeedsReview。
 */
export interface ReviewStepResult {
  repoSlug: string;
  applied: boolean;
  mutated: boolean;
  /** 当存在 orphan 时,此字段携带拒绝原因。 */
  message?: string;
}

export async function reviewStepAction(
  repoSlug: string,
): Promise<ReviewStepResult> {
  if (!(await isAdminRequest())) {
    throw new PermissionDeniedError('canEditRepoTags', '批量复核仅管理员可用');
  }
  expectSlug(repoSlug);

  // Re-scan to check current reasons. The reasons may have changed since
  // the queue was loaded (admin might have run other actions meanwhile),
  // so we re-read live rather than trusting a stale queue snapshot.
  const { items } = await listReconcileTargetsAction();
  const item = items.find((i) => i.repoSlug === repoSlug);
  if (!item) {
    return {
      repoSlug,
      applied: false,
      mutated: false,
      message: 'repo 已无复核信号,无需确认',
    };
  }
  // UC-16-01 DOD: 存在标签异常时必须先纠错,不能直接通过
  const hasOrphan = item.reasons.some((r) => r.kind === 'orphan');
  if (hasOrphan) {
    return {
      repoSlug,
      applied: false,
      mutated: false,
      message: '该 repo 存在 orphan tag,请先进入纠错(删除 / 映射 / re-suggest)再确认通过',
    };
  }
  // 原子写 reviewStatus='digested' + 清除 llmNeedsReview
  try {
    await patchRepo(repoSlug, { reviewStatus: 'digested', llmNeedsReview: false });
    revalidatePath('/');
    revalidatePath(`/repos/${repoSlug}`);
    return { repoSlug, applied: true, mutated: true };
  } catch (e) {
    return {
      repoSlug,
      applied: false,
      mutated: false,
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Single-repo step — applies ONE decision. Returns the result so the
 *  queue UI can mark the row + advance cursor. Soft LLM failure surfaces
 *  in `message` (no throw), hard write failures also surface there. */
export async function reconcileStepAction(
  repoSlug: string,
  decision: ReconcileStepDecision,
): Promise<ReconcileStepResult> {
  if (!(await isAdminRequest())) {
    throw new PermissionDeniedError('canEditRepoTags', 'tag 对账清理仅管理员可用');
  }
  expectSlug(repoSlug);

  if (decision.action === 'skip') {
    return { repoSlug, applied: false, mutated: false };
  }

  if (decision.action === 'resuggest') {
    try {
      const res = await reSuggestTagsAction(repoSlug, {
        refresh: decision.refresh ?? false,
      });
      if (res.llmError) {
        return {
          repoSlug,
          applied: false,
          mutated: false,
          message: res.llmError.message,
        };
      }
      return { repoSlug, applied: true, mutated: true };
    } catch (e) {
      return {
        repoSlug,
        applied: false,
        mutated: false,
        message: e instanceof Error ? e.message : String(e),
      };
    }
  }

  // delete / map — mutate the repo's tag buckets.
  type Dim = 'shape' | 'modality' | 'task' | 'domain';
  const dims: Dim[] = ['shape', 'modality', 'task', 'domain'];

  // Reuse the same per-repo scan to know which slugs are orphan → so the
  // admin's "delete" doesn't strip known slugs in the same dim.
  const { items } = await listReconcileTargetsAction();
  const item = items.find((i) => i.repoSlug === repoSlug);
  const orphanSlugs = new Set<string>();
  if (item) {
    for (const dim of dims) {
      for (const slug of item.orphanByDim[dim] ?? []) orphanSlugs.add(slug);
    }
  }

  const doc = await getRepoStore(repoSlug);
  if (!doc) {
    return { repoSlug, applied: false, mutated: false, message: `repo 不存在: ${repoSlug}` };
  }
  const buckets: TagBuckets = {
    shape: [...doc.tags.shape],
    modality: [...doc.tags.modality],
    task: [...doc.tags.task],
    'domain': [...doc.tags['domain']],
    industry: [...(doc.tags.industry ?? [])],
  };

  if (decision.action === 'delete') {
    for (const dim of dims) {
      buckets[dim] = buckets[dim].filter((slug) => !orphanSlugs.has(slug));
    }
  } else {
    // map: apply per-orphan mappings.
    const knownSetLocal = new Set(item ? item.candidatesByDim.shape.flatMap(() => []) : []); // typed closure below
    void knownSetLocal;
    for (const m of decision.action.mappings) {
      if (m.from === m.to) continue;
      for (const dim of dims) {
        if (buckets[dim].includes(m.from)) {
          buckets[dim] = Array.from(
            new Set(buckets[dim].map((s) => (s === m.from ? m.to : s))),
          );
        }
      }
    }
  }

  try {
    await patchRepo(repoSlug, { tags: buckets });
    return { repoSlug, applied: true, mutated: true };
  } catch (e) {
    return {
      repoSlug,
      applied: false,
      mutated: false,
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Legacy bulk action — kept exported so existing `reconcile-panel` UI +
 *  tests can keep working. UC-16-01 优化升级 splits the new UI onto
 *  `listReconcileTargetsAction` + `reconcileStepAction`; the bulk path
 *  is for callers that want one server round-trip (it does the same
 *  scan-then-apply flow internally, but isn't on the queue shell). */
export async function reconcileTagsAction(
  decisions: ReconcileDecision[],
): Promise<ReconcileResult> {
  if (!(await isAdminRequest())) {
    throw new PermissionDeniedError('canEditRepoTags', 'tag 对账清理仅管理员可用');
  }

  const [repos, taxonomy] = await Promise.all([listReposStore(), loadTaxonomy()]);
  const known = new Set(taxonomy.tags.map((t) => t.slug));

  type Bucket = { dim: 'shape' | 'modality' | 'task' | 'domain'; repoSlugs: string[] };
  const bySlug = new Map<string, Bucket>();
  for (const r of repos) {
    const tags = r.tags as TagBuckets;
    for (const dim of ['shape', 'modality', 'task', 'domain'] as const) {
      for (const slug of tags[dim]) {
        if (known.has(slug)) continue;
        const existing = bySlug.get(slug);
        if (existing && existing.dim === dim) {
          if (!existing.repoSlugs.includes(r.slug)) existing.repoSlugs.push(r.slug);
        } else if (!existing) {
          bySlug.set(slug, { dim, repoSlugs: [r.slug] });
        }
      }
    }
  }
  const orphanSet = new Set(bySlug.keys());

  const failed: ReconcileFailedEntry[] = [];
  const valid: ReconcileDecision[] = [];
  for (const d of decisions) {
    if (!orphanSet.has(d.slug)) {
      failed.push({
        slug: d.slug,
        message: `${d.slug} 不是当前失效 slug,已跳过`,
      });
      continue;
    }
    if (d.action === 'map') {
      if (!d.mapTo) {
        failed.push({ slug: d.slug, message: 'map 动作必须指定 mapTo' });
        continue;
      }
      if (!known.has(d.mapTo)) {
        failed.push({
          slug: d.slug,
          message: `映射目标 ${d.mapTo} 不在当前 taxonomy`,
        });
        continue;
      }
      if (d.mapTo === d.slug) {
        failed.push({ slug: d.slug, message: '映射目标不能与失效 slug 相同' });
        continue;
      }
    }
    valid.push(d);
  }

  type BucketClone = TagBuckets;
  const perRepoUpdates = new Map<string, BucketClone>();
  const resuggestTargets = new Set<string>();

  const cloneBuckets = (b: TagBuckets): TagBuckets => ({
    shape: [...b.shape],
    modality: [...b.modality],
    task: [...b.task],
    'domain': [...b['domain']],
    industry: [...(b.industry ?? [])],
  });

  for (const d of valid) {
    const entry = bySlug.get(d.slug);
    if (!entry) continue;
    // Per-(slug, repo) scope: when `d.repoSlug` is set, restrict the
    // decision to that one repo only; the panel uses this for the
    // expand-and-exclude flow (UC-16-01 优化升级). When absent, apply
    // to every repo carrying `d.slug` (the bulk path).
    const targetRepos = d.repoSlug ? [d.repoSlug] : entry.repoSlugs;
    for (const repoSlug of targetRepos) {
      if (d.action === 'resuggest') {
        resuggestTargets.add(repoSlug);
        continue;
      }
      const repo = repos.find((r) => r.slug === repoSlug);
      if (!repo) {
        failed.push({
          slug: repoSlug,
          message: `repo 不存在: ${repoSlug}`,
        });
        continue;
      }
      const existing = perRepoUpdates.get(repoSlug);
      const buckets: TagBuckets = existing ?? cloneBuckets(repo.tags as TagBuckets);
      if (d.action === 'delete') {
        buckets[entry.dim] = (buckets[entry.dim] as readonly string[]).filter(
          (s) => s !== d.slug,
        );
      } else if (d.action === 'map' && d.mapTo) {
        const substituted = (buckets[entry.dim] as readonly string[]).map((s) =>
          s === d.slug ? d.mapTo! : s,
        );
        buckets[entry.dim] = Array.from(new Set(substituted));
      }
      perRepoUpdates.set(repoSlug, buckets);
    }
  }

  let affected = 0;
  for (const [slug, tags] of perRepoUpdates.entries()) {
    try {
      await patchRepo(slug, { tags });
      affected += 1;
    } catch (e) {
      failed.push({ slug, message: e instanceof Error ? e.message : String(e) });
    }
  }

  for (const repoSlug of resuggestTargets) {
    try {
      const res = await reSuggestTagsAction(repoSlug);
      if (res.llmError) {
        failed.push({ slug: repoSlug, message: res.llmError.message });
      } else {
        affected += 1;
      }
    } catch (e) {
      failed.push({ slug: repoSlug, message: e instanceof Error ? e.message : String(e) });
    }
  }

  recordAudit('batchAutoTag', {
    fields: [
      `reconcile:scanned:${repos.length}`,
      `reconcile:orphanSlugs:${bySlug.size}`,
      `reconcile:decisions:${decisions.length}`,
      `reconcile:affected:${affected}`,
      `reconcile:failed:${failed.length}`,
    ],
    result: failed.length > 0 ? 'error' : 'ok',
    ...(failed.length > 0 ? { error: `${failed.length} 项失败` } : {}),
  });
  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath('/admin');

  return {
    scanned: repos.length,
    orphanSlugs: Array.from(bySlug.keys()).sort(),
    affected,
    failed,
  };
}


/* ────────────────────────────────────────────────────────────────────────── */
/*  fixMisbucketedTags — admin-only one-click re-bucketer                    */
/* ────────────────────────────────────────────────────────────────────────── */

/** Per-repo entry in the dry-run / apply report. */
export interface FixMisbucketedFileResult {
  slug: string;
  /** Number of mis-bucketed slugs moved to their canonical dim. */
  moves: number;
  /** Number of slugs not present in taxonomy — preserved in place. */
  orphans: number;
  /** Detail list (capped to keep the report readable). */
  moveDetails: Move[];
  orphanDetails: OrphanEntry[];
}

export interface FixMisbucketedResult {
  scanned: number;
  /** Repos that had at least one mis-bucketed slug. */
  filesAffected: number;
  totalMoves: number;
  totalOrphans: number;
  files: FixMisbucketedFileResult[];
  /** Whether this run was an actual write (`true`) or a dry-run. */
  applied: boolean;
}

const FixMisbucketedInput = z.object({
  /** When false (default) the action reports what WOULD change without
   *  writing. When true, writes each affected repo's `notes.md` via
   *  `patchRepo`, atomically + under per-repo file lock. */
  apply: z.boolean().default(false),
});

/**
 * Admin-only re-bucketer. Walks every repo whose `tags:` frontmatter has a
 * slug in a non-canonical bucket and moves it back, using the (merged)
 * taxonomy as source of truth for `slug → dimension`. Mirrors the logic in
 * `scripts/fix-misbucketed-tags.ts`; the pure helper `rebucketTags` lives
 * in `lib/tag-bucket-fix.ts` so both paths share one implementation.
 *
 * Idempotent: a second `apply: true` run produces zero changes.
 *
 * Notes:
 *  - Tags absent from taxonomy are PRESERVED in their current bucket —
 *    orphan cleanup is `reconcileTagsAction`'s job.
 *  - The repo's `notes.md` body (free-form Markdown) is never touched —
 *    `patchRepo` reuses `existingBody` from the on-disk read.
 *  - Audit-logged as `fixMisbucketedTags` with the move / orphan counts.
 *
 * Throws `PermissionDeniedError` for non-admins.
 */
export async function fixMisbucketedTagsAction(
  input: z.infer<typeof FixMisbucketedInput>,
): Promise<FixMisbucketedResult> {
  if (!(await isAdminRequest())) {
    throw new PermissionDeniedError(
      'canEditRepoTags',
      'tag bucket 修复仅管理员可用',
    );
  }

  const [repos, taxonomy] = await Promise.all([listReposStore(), loadTaxonomy()]);
  const slugToDim = new Map<string, import('@/lib/tag-types').Dimension>();
  for (const tag of taxonomy.tags) {
    slugToDim.set(tag.slug, tag.dimension);
  }

  const files: FixMisbucketedFileResult[] = [];
  let filesAffected = 0;
  let totalMoves = 0;
  let totalOrphans = 0;

  for (const repo of repos) {
    const buckets = repo.tags as TagBuckets;
    const { next, moves, orphans } = rebucketTags(buckets, slugToDim);
    if (moves.length === 0 && orphans.length === 0) continue;

    filesAffected += 1;
    totalMoves += moves.length;
    totalOrphans += orphans.length;

    if (input.apply) {
      await patchRepo(repo.slug, { tags: next });
    }

    files.push({
      slug: repo.slug,
      moves: moves.length,
      orphans: orphans.length,
      moveDetails: moves,
      orphanDetails: orphans,
    });
  }

  recordAudit('fixMisbucketedTags', {
    fields: [
      `fixBuckets:scanned:${repos.length}`,
      `fixBuckets:affected:${filesAffected}`,
      `fixBuckets:moves:${totalMoves}`,
      `fixBuckets:orphans:${totalOrphans}`,
    ],
    result: 'ok',
  });
  if (input.apply && filesAffected > 0) {
    revalidatePath('/');
    revalidatePath('/repos');
    revalidatePath('/admin');
  }

  return {
    scanned: repos.length,
    filesAffected,
    totalMoves,
    totalOrphans,
    files,
    applied: input.apply,
  };
}


/* ────────────────────────────────────────────────────────────────────────── */
/*  Edit                                                                      */
/* ────────────────────────────────────────────────────────────────────────── */

const TagBucketsSchema = z.object({
  shape: z.array(z.string()).default([]),
  modality: z.array(z.string()).default([]),
  task: z.array(z.string()).default([]),
  'domain': z.array(z.string()).default([]),
  industry: z.array(z.string()).default([]),
});

const UpdateTagsInput = z.object({
  slug: z.string().min(1),
  tags: TagBucketsSchema,
});

export async function updateRepoTagsAction(input: z.infer<typeof UpdateTagsInput>): Promise<void> {
  // M13-T1: must check `canEditRepoTags` BEFORE `patchRepo` writes to disk —
  // otherwise a client could write tag bucket updates even when the UI
  // claimed the editor was read-only.
  await requirePermission(getUiVisibility(), 'canEditRepoTags');
  const { slug, tags } = UpdateTagsInput.parse(input);
  // Clearing `llmNeedsReview` here is intentional: any user-initiated tag
  // edit is the strongest "I have reviewed this repo" signal we have,
  // so the "需要复核" badge should drop on the next list read. SET paths
  // (addRepo / refreshRepo / reSuggest) will flip it back to true if a
  // future LLM round-trip votes low-confidence.
  await patchRepo(slug, { tags, llmNeedsReview: false });
  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
  recordAudit('updateRepoTags', { slug, fields: ['tags'] });
}

const UpdateNotesInput = z.object({
  slug: z.string().min(1),
  body: z.string(),
});

export async function updateRepoNotesAction(input: z.infer<typeof UpdateNotesInput>): Promise<void> {
  // M13-T1: must check `canEditRepoNotes` BEFORE `patchRepo` writes to disk.
  await requirePermission(getUiVisibility(), 'canEditRepoNotes');
  const { slug, body } = UpdateNotesInput.parse(input);
  await patchRepo(slug, { body });
  revalidatePath(`/repos/${slug}`);
  recordAudit('updateRepoNotes', { slug, fields: ['body'] });
}

const UpdateStatusInput = z.object({
  slug: z.string().min(1),
  reviewStatus: z.enum(['new', 'reading', 'digested', 'archived', 'to-try']).optional(),
  priority: z.enum(['P0', 'P1', 'P2']).optional(),
  confidence: z.enum(['low', 'medium', 'high']).optional(),
  personalRating: z.number().int().min(1).max(5).nullable().optional(),
});

export async function updateRepoStatusAction(
  input: z.infer<typeof UpdateStatusInput>,
): Promise<void> {
  const { slug, ...patch } = UpdateStatusInput.parse(input);
  await patchRepo(slug, patch);
  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
  recordAudit('updateRepoStatus', { slug, fields: Object.keys(patch) });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Delete                                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

const DeleteInput = z.object({
  slug: z.string().min(1),
  hard: z.boolean().default(false),
});

export async function deleteRepoAction(input: z.infer<typeof DeleteInput>): Promise<void> {
  // M13-T1: server-side gate on `canDeleteRepo`. The DeleteRepoButton
  // already hides on the detail page, but a malicious client could call
  // this action directly; the gate stops the write before disk.
  await requirePermission(getUiVisibility(), 'canDeleteRepo');
  const { slug, hard } = DeleteInput.parse(input);
  await deleteRepoStore(slug, { hard });
  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
  revalidatePath('/trash');
  recordAudit('deleteRepo', { slug, fields: hard ? ['hard'] : ['soft'] });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Trash (list / restore / purge)                                            */
/* ────────────────────────────────────────────────────────────────────────── */

export async function listTrashedReposAction(): Promise<TrashedRepo[]> {
  return listTrashedRepos();
}

const SlugInput = z.object({
  slug: z.string().min(1),
});

/** Move a trashed file back to `repos/`. Idempotent when the slug is not
 *  in the trash. Throws when a live file at the same slug already exists
 *  (so the caller can show a friendly message instead of silently overwriting
 *  a different repo the user may have re-imported in the meantime). */
export async function restoreRepoAction(input: z.infer<typeof SlugInput>): Promise<void> {
  const { slug } = SlugInput.parse(input);
  await restoreRepoStore(slug);
  revalidatePath('/');
  revalidatePath('/repos');
  revalidatePath(`/repos/${slug}`);
  revalidatePath('/trash');
  recordAudit('restoreRepo', { slug });
}

/** Hard-delete a trashed file (irreversible). Idempotent. */
export async function purgeTrashedRepoAction(input: z.infer<typeof SlugInput>): Promise<void> {
  const { slug } = SlugInput.parse(input);
  await purgeTrashedRepo(slug);
  revalidatePath('/trash');
  recordAudit('purgeRepo', { slug });
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Helpers                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */
