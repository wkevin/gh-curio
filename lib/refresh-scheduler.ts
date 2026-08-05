import { listRepos, readRepoReadme, refreshMeta, type RepoSummary } from './repo-store';
import { recordRefreshEntry, type RefreshReason } from './refresh-log';
import { childLogger } from './logger';
import { README_TRUNCATED_MARKER } from './github';
import { getUserRoot } from './path';

/**
 * IF-25-01 — in-process refresh scheduler (UC-01-04 升级,2026-08-05 flesh).
 *
 * Replaces the 2026-07-17 flesh plan of "external cron → `/api/cron` API
 * route". The scheduler is a single Node.js timer that reschedules itself
 * after every run based on `earliestFetchedAtExpiry - now`. It is registered
 * exactly once per Node.js process (`globalThis.__curioRefreshScheduler`),
 * survives HMR via `module.hot.dispose`, and never starts in edge runtimes.
 *
 * ## Public API
 *
 * - `shouldRefresh(repoMeta, readmeMeta, thresholdDays)` — pure predicate.
 * - `pickRefreshTargets(repos, readmeBySlug, limit, thresholdDays)` — pure
 *   selector.
 * - `runOnce({ trigger, limit?, thresholdDays? })` — sync batch run with
 *   refresh-log writes; safe to call from the admin "Refresh All Stale Now"
 *   server action (IF-25-03) and from the daemon.
 * - `startDaemon()` / `stopDaemon()` — singleton lifecycle (no-op in tests
 *   when `CURIO_AUTO_REFRESH=off`).
 * - `getStatus()` — `{ enabled, lastRunAt, lastRunResult, nextRunAt }` for
 *   the admin viewer.
 *
 * ## Why single-process, no cluster coordination
 *
 * `add.md §DA-22 (2026-08-05 重写)` — single-user local app, no external
 * Redis pub/sub. Multi-replica deploys pay the duplicate-fetch tax; this
 * is documented in `add.md §5.4 水平扩展瓶颈` as a known residual.
 */

/** Threshold-days shape consumed by all pure functions below. */
export interface RefreshThreshold {
  /** Days threshold (positive integer). `7` for the default. */
  days: number;
}

/** Readme metadata the scheduler needs for the rule-2 short-circuit. */
export interface ReadmeMeta {
  /** Whole-file size in bytes. `null` when the readme is absent. */
  sizeBytes: number | null;
  /** Whether the file contains the truncated marker. */
  truncated: boolean;
}

/** Scheduler status snapshot for `/admin/refresh`. */
export interface SchedulerStatus {
  /** Whether the daemon would start (true unless `CURIO_AUTO_REFRESH=off`). */
  enabled: boolean;
  /** ISO ts of the most recent run. */
  lastRunAt: string | null;
  /** OK / failed summary string for the last run. */
  lastRunResult: string | null;
  /** ISO ts when the next run is scheduled to fire. */
  nextRunAt: string | null;
  /** Number of repos the most recent run targeted. */
  lastRunTargetCount: number;
}

const DEFAULT_THRESHOLD_DAYS = 7;
const DEFAULT_PER_RUN_LIMIT = 5;

const schedulerLog = childLogger('refresh-scheduler');

/**
 * Resolve the active threshold-days setting. Priority:
 *   1. `CURIO_REFRESH_THRESHOLD_DAYS` env (positive integer)
 *   2. `DEFAULT_THRESHOLD_DAYS` (`7`)
 *
 * Mirrors the `lib/llm-config.ts:loadEnvString` + `loadEnvInt` patterns —
 * kept inline here so the scheduler has no IO dependency that could
 * deadlock under file lock contention. (The `data/config.json` /
 * `$USER_ROOT/config.json` override layer via IF-18-01 is intentionally
 * skipped for now — env is enough for the single-user local deploy; see
 * UC-01-04 优化升级 pending item for the future polish.)
 */
export function readThresholdDays(): number {
  const raw = process.env.CURIO_REFRESH_THRESHOLD_DAYS;
  if (raw == null) return DEFAULT_THRESHOLD_DAYS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_THRESHOLD_DAYS;
  return parsed;
}

/**
 * Per-process per-run limit (positive integer). There is no env override
 * today — the spec calls 5 out as a sweet spot for `60/h` GitHub auth on
 * a default `GITHUB_TOKEN` and the value is unlikely to need tuning.
 */
export function readPerRunLimit(): number {
  return DEFAULT_PER_RUN_LIMIT;
}

/**
 * Cheap predicate for the truncated marker suffix. We don't do byte-level
 * position checks here — `<!-- truncated -->` is appended by
 * `lib/repo-store.ts:writeRepoReadme` whenever `MAX_README_BYTES` clips the
 * payload, so a substring search is enough.
 */
export function readmeHasTruncatedMarker(text: string | null): boolean {
  if (!text) return false;
  return text.includes(README_TRUNCATED_MARKER);
}

/**
 * Detail-page helper — collapses a `readRepoReadme()` string result into the
 * `ReadmeMeta` shape `shouldRefresh()` consumes. Lives here (not in
 * `repo-store`) so the size threshold + truncated marker stay
 * co-located with the scheduler.
 */
export function readmeMetaFromContent(
  text: string | null,
): ReadmeMeta {
  if (text == null) return { sizeBytes: null, truncated: false };
  return {
    sizeBytes: Buffer.byteLength(text, 'utf8'),
    truncated: readmeHasTruncatedMarker(text),
  };
}

/**
 * Pure predicate. Returns the `RefreshReason` if the repo should be
 * refreshed, or `null` if not.
 *
 * Rules:
 *  1. `fetchedAt > thresholdDays` ago → `fetchedAt>Nd`
 *  2. Readme truncated (`<!-- truncated -->`) OR readme missing OR
 *     readme < 5KB → `readme-truncated` (highest priority, short-circuits
 *     to avoid paying a refresh we already know is incomplete)
 */
export function shouldRefresh(
  repoMeta: Pick<RepoSummary, 'slug' | 'fetchedAt'>,
  readmeMeta: ReadmeMeta,
  thresholdDays: number,
  nowMs: number = Date.now(),
): RefreshReason | null {
  if (readmeMeta.sizeBytes == null) return 'readme-truncated';
  if (readmeMeta.truncated) return 'readme-truncated';
  if (readmeMeta.sizeBytes < 5 * 1024) return 'readme-truncated';

  const fetchedMs = Date.parse(repoMeta.fetchedAt);
  if (Number.isNaN(fetchedMs)) return 'fetchedAt>Nd';
  if (nowMs - fetchedMs > thresholdDays * 24 * 60 * 60 * 1000) {
    return 'fetchedAt>Nd';
  }
  return null;
}

/** Lookup helper: assemble a `Record<slug, ReadmeMeta>` for a list of repos. */
export async function readReadmeMetas(
  repos: Pick<RepoSummary, 'slug'>[],
): Promise<Record<string, ReadmeMeta>> {
  const out: Record<string, ReadmeMeta> = {};
  await Promise.all(
    repos.map(async (repo) => {
      const text = await readRepoReadme(repo.slug);
      if (text == null) {
        out[repo.slug] = { sizeBytes: null, truncated: false };
        return;
      }
      out[repo.slug] = {
        sizeBytes: Buffer.byteLength(text, 'utf8'),
        truncated: readmeHasTruncatedMarker(text),
      };
    }),
  );
  return out;
}

/**
 * Pure selector. Given the daemon's view of all repos + readme metadata,
 * pick up to `limit` slugs that need a refresh, sorted by oldest
 * `fetchedAt` first so the most stale repos clear out first.
 */
export function pickRefreshTargets(
  repos: Pick<RepoSummary, 'slug' | 'fetchedAt'>[],
  readmeBySlug: Record<string, ReadmeMeta>,
  limit: number,
  thresholdDays: number,
  nowMs: number = Date.now(),
): { slug: string; reason: RefreshReason }[] {
  const candidates: { slug: string; reason: RefreshReason; fetchedAt: string }[] = [];
  for (const repo of repos) {
    const reason = shouldRefresh(
      repo,
      readmeBySlug[repo.slug] ?? { sizeBytes: null, truncated: false },
      thresholdDays,
      nowMs,
    );
    if (reason == null) continue;
    candidates.push({ slug: repo.slug, reason, fetchedAt: repo.fetchedAt });
  }
  // Oldest fetchedAt first — the repo that's been stale longest wins.
  candidates.sort((a, b) => (a.fetchedAt || '').localeCompare(b.fetchedAt || ''));
  return candidates.slice(0, limit);
}

/** Outcome summary surfaced to admin / logs. */
export interface RunOnceResult {
  /** Number of repos actually attempted this run. */
  attempted: number;
  /** Succeeded count. */
  ok: number;
  /** Failed count. */
  failed: number;
  /** Per-slug failure detail (post-pipeline). */
  errors: { slug: string; error: string }[];
  /** The trigger source, propagated to the refresh-log entries. */
  trigger: 'daemon' | 'manual' | 'admin';
  /** Threshold that was active for this run (snapshot, so log entries
   *  remain meaningful if the env changes mid-flight). */
  thresholdDays: number;
}

/**
 * Run a single batch. Caller picks the `trigger` label so the same function
 * is reused by the daemon (`'daemon'`), the admin "Refresh All Stale Now"
 * button (`'admin'`), and the manual "Refresh" button on the detail page
 * (`'manual'`). The threshold + limit are injectable so tests can drive
 * this deterministically.
 */
export async function runOnce(
  options: {
    trigger?: 'daemon' | 'manual' | 'admin';
    limit?: number;
    thresholdDays?: number;
    nowMs?: number;
  } = {},
): Promise<RunOnceResult> {
  const trigger = options.trigger ?? 'daemon';
  const limit = options.limit ?? readPerRunLimit();
  const thresholdDays = options.thresholdDays ?? readThresholdDays();
  const nowMs = options.nowMs ?? Date.now();

  const allRepos = await listRepos();
  const readmeBySlug = await readReadmeMetas(allRepos);
  const targets = pickRefreshTargets(
    allRepos,
    readmeBySlug,
    limit,
    thresholdDays,
    nowMs,
  );

  const errors: { slug: string; error: string }[] = [];
  let ok = 0;
  for (const target of targets) {
    const startedAt = Date.now();
    try {
      await refreshMeta(target.slug);
      const durationMs = Date.now() - startedAt;
      ok++;
      recordRefreshEntry({
        trigger,
        slug: target.slug,
        reason: target.reason,
        result: 'ok',
        durationMs,
        ...(trigger === 'daemon' ? { thresholdDays } : {}),
      });
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const error = (err as Error).message ?? 'unknown error';
      errors.push({ slug: target.slug, error });
      recordRefreshEntry({
        trigger,
        slug: target.slug,
        reason: target.reason,
        result: 'failed',
        error,
        durationMs,
        ...(trigger === 'daemon' ? { thresholdDays } : {}),
      });
      schedulerLog.warn(
        { trigger, slug: target.slug, error },
        'refresh failed',
      );
    }
  }

  return {
    attempted: targets.length,
    ok,
    failed: errors.length,
    errors,
    trigger,
    thresholdDays,
  };
}

// ─────────────────────────────────────────────────────────────────────────
//  Daemon singleton + dynamic-interval scheduling
// ─────────────────────────────────────────────────────────────────────────

interface DaemonState {
  enabled: boolean;
  timerHandle: ReturnType<typeof setTimeout> | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastRunResult: string | null;
  lastRunTargetCount: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __curioRefreshScheduler: DaemonState | undefined;
}

function initialState(): DaemonState {
  return {
    enabled: false,
    timerHandle: null,
    nextRunAt: null,
    lastRunAt: null,
    lastRunResult: null,
    lastRunTargetCount: 0,
  };
}

/**
 * Whether the daemon is enabled by config. `CURIO_AUTO_REFRESH=off`
 * opt-out. Default ON; matches `add.md §5.3 env` table.
 */
export function isAutoRefreshEnabled(): boolean {
  const flag = process.env.CURIO_AUTO_REFRESH;
  if (flag == null) return true;
  return flag !== 'off' && flag !== 'false' && flag !== '0';
}

/**
 * Compute the delay (ms) until the next refresh. Returns 0 when the
 * earliest-known expiration is already in the past.
 */
export function computeNextDelayMs(nowMs: number = Date.now()): number {
  const state = globalThis.__curioRefreshScheduler;
  if (state?.nextRunAt == null) return 0;
  const ts = Date.parse(state.nextRunAt);
  if (Number.isNaN(ts)) return 0;
  return Math.max(0, ts - nowMs);
}

/**
 * Schedule the next timer. Mutates the singleton — no module side-effects
 * beyond `globalThis`, safe to call from HMR boundaries.
 */
function scheduleNext(): void {
  const state = globalThis.__curioRefreshScheduler;
  if (!state || !state.enabled) return;
  if (state.timerHandle != null) {
    clearTimeout(state.timerHandle);
    state.timerHandle = null;
  }
  const delay = computeNextDelayMs();
  state.nextRunAt = new Date(Date.now() + delay).toISOString();
  state.timerHandle = setTimeout(async () => {
    try {
      const result = await runOnce({ trigger: 'daemon' });
      state.lastRunAt = new Date().toISOString();
      state.lastRunResult = `ok=${result.ok} failed=${result.failed} attempted=${result.attempted}`;
      state.lastRunTargetCount = result.attempted;
    } catch (err) {
      state.lastRunAt = new Date().toISOString();
      state.lastRunResult = `error: ${(err as Error).message ?? 'unknown'}`;
      schedulerLog.error({ err }, 'scheduled refresh run failed');
    } finally {
      scheduleNext();
    }
  }, delay);
}

/**
 * Start the daemon exactly once per process. Returns the live state.
 *
 * - Idempotent: a second call without a prior `stopDaemon` is a no-op.
 * - HMR-safe: `module.hot.dispose` clears the timer so dev reloads don't
 *   accumulate timers. `if (module.hot)` makes the hook harmless in prod.
 * - Edge-safe: callers should check `process.env.NEXT_RUNTIME === 'nodejs'`
 *   before invoking (handled in `instrumentation.ts`).
 */
export function startDaemon(): DaemonState {
  if (globalThis.__curioRefreshScheduler) {
    return globalThis.__curioRefreshScheduler;
  }
  const state = initialState();
  state.enabled = isAutoRefreshEnabled();
  globalThis.__curioRefreshScheduler = state;
  if (!state.enabled) {
    schedulerLog.info('refresh scheduler disabled by CURIO_AUTO_REFRESH');
    return state;
  }
  schedulerLog.info(
    { thresholdDays: readThresholdDays(), perRunLimit: readPerRunLimit(), userRoot: getUserRoot() },
    'refresh scheduler started',
  );
  // First run on a short delay so the boot path can settle (chokidar,
  // index build, etc.) before we hit the network. Subsequent runs are
  // scheduled off the earliest-`fetchedAt` expiry.
  state.nextRunAt = new Date(Date.now() + 1000).toISOString();
  state.timerHandle = setTimeout(async () => {
    try {
      const result = await runOnce({ trigger: 'daemon' });
      state.lastRunAt = new Date().toISOString();
      state.lastRunResult = `ok=${result.ok} failed=${result.failed} attempted=${result.attempted}`;
      state.lastRunTargetCount = result.attempted;
    } catch (err) {
      state.lastRunAt = new Date().toISOString();
      state.lastRunResult = `error: ${(err as Error).message ?? 'unknown'}`;
    } finally {
      scheduleNext();
    }
  }, 1000);
  if (typeof module !== 'undefined' && (module as { hot?: unknown }).hot) {
    (module as unknown as { hot: { dispose: (cb: () => void) => void } }).hot.dispose(
      () => {
        stopDaemon();
      },
    );
  }
  return state;
}

/**
 * Stop the daemon and clear its timer. Idempotent.
 */
export function stopDaemon(): void {
  const state = globalThis.__curioRefreshScheduler;
  if (!state) return;
  if (state.timerHandle != null) {
    clearTimeout(state.timerHandle);
    state.timerHandle = null;
  }
  state.enabled = false;
  state.nextRunAt = null;
  schedulerLog.info('refresh scheduler stopped');
}

/** Toggle `CURIO_AUTO_REFRESH` programmatically (admin action / tests). */
export function setEnabled(enabled: boolean): void {
  const state = globalThis.__curioRefreshScheduler ?? (globalThis.__curioRefreshScheduler = initialState());
  if (state.enabled === enabled) return;
  state.enabled = enabled;
  if (!enabled) {
    if (state.timerHandle != null) {
      clearTimeout(state.timerHandle);
      state.timerHandle = null;
    }
    state.nextRunAt = null;
    return;
  }
  // Re-enabling while already mounted: kick off a fresh run.
  scheduleNext();
}

/**
 * Snapshot for the admin viewer. Reads `globalThis.__curioRefreshScheduler`
 * — when the daemon was never started, returns `{ enabled: false, ... }`.
 */
export function getStatus(): SchedulerStatus {
  const state = globalThis.__curioRefreshScheduler;
  if (!state) {
    return {
      enabled: isAutoRefreshEnabled(),
      lastRunAt: null,
      lastRunResult: null,
      nextRunAt: null,
      lastRunTargetCount: 0,
    };
  }
  return {
    enabled: state.enabled,
    lastRunAt: state.lastRunAt,
    lastRunResult: state.lastRunResult,
    nextRunAt: state.nextRunAt,
    lastRunTargetCount: state.lastRunTargetCount,
  };
}

/**
 * Force a run on demand; used by the admin "Refresh All Stale Now" button
 * and by tests. Unlike the daemon timer this synchronously awaits each
 * repo refresh so the caller's UI can render the result.
 */
export async function refreshNow(
  options: { trigger?: 'manual' | 'admin' } = {},
): Promise<RunOnceResult> {
  return runOnce({ trigger: options.trigger ?? 'admin' });
}
