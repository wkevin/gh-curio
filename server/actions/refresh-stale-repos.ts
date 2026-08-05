'use server';

/**
 * IF-25-03 — admin server actions backing `/admin/refresh`.
 *
 * Mirrors `server/actions/repos.ts:batchAutoTagAction` shape (admin gated,
 * audit-log on success/error) so the two admin-batch flows share the
 * same surrounding ceremony. The actual refresh logic lives in
 * `lib/refresh-scheduler.ts:refreshNow` so this action is a thin proxy.
 */

import { isAdminRequest } from '@/lib/ui-visibility';
import { refreshNow, getStatus, setEnabled } from '@/lib/refresh-scheduler';
import { recordAudit } from '@/lib/audit-log';
import { revalidatePath } from 'next/cache';
import { childLogger } from '@/lib/logger';

const refreshLog = childLogger('admin.refresh');

export interface RefreshBatchResult {
  ok: boolean;
  attempted: number;
  refreshed: number;
  failed: number;
  thresholdDays: number;
  errors: { slug: string; error: string }[];
}

/**
 * "Refresh All Stale Now" button. Runs the same
 * `pickRefreshTargets` + `runOnce` path the daemon uses, but synchronously
 * awaiting the whole batch so the page can re-render with fresh counts
 * when the action returns.
 */
export async function refreshStaleReposAction(): Promise<RefreshBatchResult> {
  if (!(await isAdminRequest())) {
    recordAudit('refreshRepo', { result: 'error', error: 'admin required' });
    return {
      ok: false,
      attempted: 0,
      refreshed: 0,
      failed: 0,
      thresholdDays: 0,
      errors: [{ slug: '-', error: '需要管理员登录' }],
    };
  }
  try {
    const result = await refreshNow({ trigger: 'admin' });
    recordAudit('refreshRepo', {
      result: result.failed === 0 ? 'ok' : 'error',
      ...(result.failed > 0
        ? { fields: ['errors'], error: result.errors.map((e) => e.slug).join(',') }
        : {}),
    });
    revalidatePath('/admin/refresh');
    return {
      ok: result.failed === 0,
      attempted: result.attempted,
      refreshed: result.ok,
      failed: result.failed,
      thresholdDays: result.thresholdDays,
      errors: result.errors,
    };
  } catch (err) {
    refreshLog.error({ err }, 'admin refresh batch failed');
    recordAudit('refreshRepo', { result: 'error', error: (err as Error).message });
    return {
      ok: false,
      attempted: 0,
      refreshed: 0,
      failed: 0,
      thresholdDays: 0,
      errors: [{ slug: '-', error: (err as Error).message ?? 'unknown' }],
    };
  }
}

/**
 * Toggle `CURIO_AUTO_REFRESH` programmatically. Reads the desired state
 * from form-data so a plain `<form>` can drive it without a client
 * component. The caller is responsible for ensuring the UI doesn't
 * expose this entry to non-admin (page-level `isAdmin()` guard at
 * `/admin/refresh/page.tsx` + server-side `isAdminRequest()` here).
 */
export async function toggleAutoRefreshAction(formData: FormData): Promise<void> {
  if (!(await isAdminRequest())) {
    recordAudit('refreshRepo', { result: 'error', error: 'admin required for toggle' });
    return;
  }
  const desired = String(formData.get('enabled') ?? 'true') === 'true';
  setEnabled(desired);
  recordAudit('refreshRepo', {
    fields: ['toggle'],
    result: 'ok',
    error: desired ? 'auto refresh enabled' : 'auto refresh disabled',
  });
  revalidatePath('/admin/refresh');
}

/** Re-export `getStatus()` so the page can render a snapshot without
 *  importing the scheduler module directly. Keeps the admin surface
 *  concentrated in `server/actions/refresh-stale-repos.ts`. */
export async function refreshSchedulerStatus() {
  return getStatus();
}
