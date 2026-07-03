import lockfile from 'proper-lockfile';
import { lockPath, getUserRoot } from './path';

/**
 * File-level mutex using `proper-lockfile`. We lock per-file (not globally)
 * so concurrent reads and unrelated writes don't block each other.
 *
 * Lock files live under the user-data root (`~/.gh-curio/.locks/` by
 * default) — they're runtime artifacts and must not end up in the repo.
 */

export class LockBusyError extends Error {
  constructor(target: string) {
    super(`Could not acquire lock for ${target}`);
    this.name = 'LockBusyError';
  }
}

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_RETRIES = { retries: 10, minTimeout: 50, maxTimeout: 500 };

/**
 * Run `fn` while holding an exclusive lock on `targetAbsPath`.
 *
 * - Lock is per-file (not global), so concurrent reads and unrelated writes
 *   never block each other.
 * - Lock files live under `$USER_ROOT/.locks/` — runtime artifacts, must NOT
 *   be checked into git.
 * - On timeout (default 5s) throws `LockBusyError` so the caller can show a
 *   friendly message instead of waiting through the full retry budget.
 *
 * @param target  Absolute path to the file being protected (lock is keyed off this).
 * @param fn      Critical section.
 * @param timeout Maximum ms to wait for the lock before throwing `LockBusyError`.
 * @returns       Whatever `fn` returns.
 *
 * @example
 *   // Atomic upsert pattern used by upsertRepo / patchRepo:
 *   await withFileLock(repoAbsolutePath(id), async () => {
 *     const raw = await readFileOrNull(abs) ?? '';
 *     const { data } = parseRepoMdOrThrow(raw, abs);
 *     const next = { ...data, ...patch };
 *     await atomicWrite(abs, serializeRepoMd(next, body));
 *   });
 *
 *   // Custom timeout (e.g. for a long scrape):
 *   await withFileLock(abs, async () => { ... }, 15_000);
 */
export async function withFileLock<T>(
  target: string,
  fn: () => Promise<T>,
  timeout: number = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const lockFile = lockPath(target);
  // Ensure the lock directory exists (proper-lockfile needs it).
  const fs = await import('node:fs/promises');
  const lockDir = `${getUserRoot()}/.locks`;
  await fs.mkdir(lockDir, { recursive: true });

  let release: (() => Promise<void>) | null = null;
  try {
    // proper-lockfile locks an *existing* file; create an empty one if needed.
    // Use plain `writeFile` (not `'wx'`) so concurrent first-callers don't
    // race and one of them gets EEXIST.
    try {
      await fs.access(lockFile);
    } catch {
      await fs.writeFile(lockFile, '');
    }

    // Race the lock acquisition against our own timeout. If we lose the race,
    // throw LockBusyError so the caller gets a clear error rather than waiting
    // through proper-lockfile's full retry budget.
    const lockPromise = lockfile.lock(lockFile, {
      ...DEFAULT_RETRIES,
      realpath: false,
    });
    let timer: NodeJS.Timeout | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new LockBusyError(target)), timeout);
    });
    try {
      release = await Promise.race([lockPromise, timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    return await fn();
  } catch (err) {
    if (err instanceof LockBusyError) throw err;
    if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'ELOCKED') {
      throw new LockBusyError(target);
    }
    throw err;
  } finally {
    if (release) {
      try {
        await release();
      } catch {
        // Best effort — proper-lockfile logs internally
      }
    }
  }
}
