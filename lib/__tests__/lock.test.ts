import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../path';
import { withFileLock, LockBusyError } from '../lock';

let root: string;
let target: string;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `lock-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  target = path.join(root, 'protected.md');
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(target, 'initial', 'utf8');
  setRoot(root);
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('withFileLock', () => {
  it('runs the critical section serially (no overlap)', async () => {
    const log: string[] = [];
    const task = (id: string) =>
      withFileLock(target, async () => {
        log.push(`start-${id}`);
        await new Promise((r) => setTimeout(r, 30));
        log.push(`end-${id}`);
      });

    await Promise.all([task('A'), task('B'), task('C')]);
    // Invariant: every `start-X` is immediately followed by `end-X` (no
    // overlap). The order A/B/C depends on scheduling, so we don't assert it.
    expect(log).toHaveLength(6);
    for (let i = 0; i < log.length; i += 2) {
      expect(log[i]).toMatch(/^start-[A-Z]$/);
      expect(log[i + 1]).toBe(`end-${log[i].slice(6)}`);
    }
  });

  it('passes the return value through', async () => {
    const result = await withFileLock(target, async () => 42);
    expect(result).toBe(42);
  });

  it('releases the lock even if the critical section throws', async () => {
    await expect(
      withFileLock(target, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    // After the error, a new lock should be acquirable.
    const result = await withFileLock(target, async () => 'ok');
    expect(result).toBe('ok');
  });

  it('throws LockBusyError when timeout is hit', async () => {
    let holdDone!: () => void;
    const holding = withFileLock(target, async () => {
      await new Promise<void>((r) => {
        holdDone = r;
      });
      return 'held';
    });

    // Give the first lock a moment to acquire
    await new Promise((r) => setTimeout(r, 20));
    const start = Date.now();
    let caught: unknown = null;
    try {
      await withFileLock(target, async () => 'unreachable', 200);
    } catch (err) {
      caught = err;
    }
    const elapsed = Date.now() - start;
    holdDone!(); // release the holding lock
    await holding;

    expect(caught).toBeInstanceOf(LockBusyError);
    expect(elapsed).toBeGreaterThanOrEqual(150);
  });

  it('does not leak a lock granted after the timeout fired (IF-01-04)', async () => {
    // A holder keeps the lock just long enough that a second waiter times out
    // *before* the holder releases. Because acquisition retries forever, the
    // waiter's lock request is still in flight and will be granted shortly
    // after it gave up. If that late-granted lock is not released, the next
    // acquirer would see a false-positive LockBusyError.
    let holdDone!: () => void;
    const holding = withFileLock(target, async () => {
      await new Promise<void>((r) => {
        holdDone = r;
      });
      return 'held';
    });
    await new Promise((r) => setTimeout(r, 20));

    // Waiter times out at 100ms.
    await expect(withFileLock(target, async () => 'unreachable', 100)).rejects.toBeInstanceOf(
      LockBusyError,
    );

    // Release the original holder; give the orphaned acquisition time to be
    // granted and then auto-released by the leak guard.
    holdDone!();
    await holding;
    await new Promise((r) => setTimeout(r, 600));

    // A fresh acquisition must succeed quickly — proving no lock leaked.
    const start = Date.now();
    const result = await withFileLock(target, async () => 'ok', 500);
    expect(result).toBe('ok');
    expect(Date.now() - start).toBeLessThan(500);
  });
});
