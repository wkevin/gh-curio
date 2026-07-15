'use client';

/**
 * M5-SmartTag admin controls (UC-04-07 + UC-04-08):
 *  - "Reload taxonomy" button → `reloadTaxonomyAction`
 *  - "Auto-apply top-1 tags" toggle → `setAutoApplyTop1TagsAction`
 *
 * Both depend on the admin cookie, same as `admin-controls.tsx`. We
 * surface a tiny status line for both errors so the user doesn't have
 * to open the devtools console to see why a write failed.
 */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RotateCw, Sparkles } from 'lucide-react';
import {
  reloadTaxonomyAction,
  setAutoApplyTop1TagsAction,
} from './actions';

export function SmartTagControls({
  initialAutoApplyTop1,
}: {
  initialAutoApplyTop1: boolean;
}) {
  const router = useRouter();
  const [autoApply, setAutoApply] = useState(initialAutoApplyTop1);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reloadOk, setReloadOk] = useState<string | null>(null);

  function toggleAuto(next: boolean) {
    setError(null);
    const prev = autoApply;
    setAutoApply(next);
    startTransition(async () => {
      try {
        await setAutoApplyTop1TagsAction({ value: next });
        router.refresh();
      } catch (err) {
        setAutoApply(prev);
        setError(err instanceof Error ? err.message : '写入失败');
      }
    });
  }

  function reload() {
    setError(null);
    setReloadOk(null);
    startTransition(async () => {
      try {
        await reloadTaxonomyAction();
        setReloadOk('taxonomy 已重新加载（合并 system + $USER_ROOT/taxonomy.yml）');
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Reload 失败');
      }
    });
  }

  return (
    <div className="space-y-3">
      {/* UC-04-08: AI top-1 auto-apply toggle */}
      <div className="overflow-hidden rounded-lg border">
        <div className="flex items-center gap-4 p-4">
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-muted-foreground" />
              <h3 className="font-medium">AI 打标后自动写回 top-1</h3>
              <code className="text-xs text-muted-foreground">isAutoApplyTop1Tags</code>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              仅在 admin 模式下生效。仅对新加的 repo 生效(已有 tag 不覆盖)。
              每个 dim 取置信度最高的 tag, &gt; 0 即写。详情页可二次调整。
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoApply}
            aria-label="切换 isAutoApplyTop1Tags"
            disabled={busy}
            onClick={() => toggleAuto(!autoApply)}
            className={`inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              autoApply ? 'bg-foreground' : 'bg-muted-foreground/30'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-background shadow transition-transform ${
                autoApply ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      </div>

      {/* UC-04-07: Reload taxonomy */}
      <div className="flex items-center gap-3 rounded-lg border p-3">
        <button
          type="button"
          onClick={reload}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RotateCw className="h-3.5 w-3.5" />
          Reload taxonomy
        </button>
        <span className="text-xs text-muted-foreground">
          编辑 <code>$USER_ROOT/taxonomy.yml</code> 后点此清缓存 + 重新合并。
          也可在文件系统直接改完自行 dev restart。
        </span>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {reloadOk && !error && (
        <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">
          {reloadOk}
        </p>
      )}
    </div>
  );
}
