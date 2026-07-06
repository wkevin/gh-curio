'use client';

/**
 * M13-T2 — UI visibility toggle table.
 *
 * 9 boolean switches, one per `UiVisibility` key, plus a global
 * "恢复默认值" button. Each switch is wired to its own Server Action
 * (`updateUiVisibilityAction`); the optimistic toggle happens in the
 * client so the UI feels snappy, and we re-fetch the canonical
 * state via `router.refresh()` on success.
 *
 * We use plain `<button>` toggles (per the task spec — no Radix /
 * headless-ui dep needed) and rely on `aria-pressed` for screen
 * readers. Each row also has a Chinese description of what the
 * toggle does so the user doesn't have to read the UI helper text to
 * remember the rule.
 */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RotateCcw } from 'lucide-react';
import type { UiVisibility } from '@/lib/ui-visibility';
import {
  restoreUiVisibilityDefaultsAction,
  updateUiVisibilityAction,
} from './actions';

interface RowSpec {
  key: keyof UiVisibility;
  label: string;
  description: string;
}

const ROWS: RowSpec[] = [
  { key: 'canAddRepo', label: '添加 repo', description: '顶部 / 仓库详情页的「添加 repo」入口与 server action' },
  { key: 'canDeleteRepo', label: '删除 repo', description: '每行的删除按钮与 deleteRepoAction' },
  { key: 'canEditRepoTags', label: '编辑 repo tags', description: 'tag 编辑器（读写模式）与 updateRepoTagsAction' },
  { key: 'canEditRepoNotes', label: '编辑 repo notes', description: 'note 编辑器（读写模式）与 updateRepoNotesAction' },
  { key: 'canAddTag', label: '添加 tag', description: 'taxonomy 抽屉内的 tag 表单与 addTagAction' },
  { key: 'canDeleteTag', label: '删除 tag', description: 'tag 详情页的删除按钮与 deleteTagAction' },
  { key: 'canManageTaxonomy', label: '管理 taxonomy', description: '/tags 的 taxonomy-manager 抽屉入口' },
  { key: 'canViewTrash', label: '查看回收站', description: '顶部「回收站」导航链接（/trash 直接访问不受限）' },
  { key: 'canEmptyTrash', label: '清空回收站', description: '每行的「永久删除」按钮（恢复不受影响）' },
];

export function AdminControls({
  initial,
  defaults,
}: {
  initial: UiVisibility;
  defaults: UiVisibility;
}) {
  const router = useRouter();
  // The optimistic mirror of the server state. We re-seed from
  // `initial` only on mount; subsequent server actions may update the
  // server-side `config.json` (and `revalidatePath` re-runs this page),
  // at which point `initial` changes and React's normal reconciliation
  // re-applies the server render — the optimistic state is therefore a
  // client-local cache, not the source of truth.
  const [state, setState] = useState<UiVisibility>(initial);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function toggle(key: keyof UiVisibility, next: boolean) {
    setError(null);
    const prev = state[key];
    setState((s) => ({ ...s, [key]: next }));
    startTransition(async () => {
      try {
        await updateUiVisibilityAction({ key, value: next });
        // Re-fetch so the next render's `initial` matches.
        router.refresh();
      } catch (err) {
        // Roll back the optimistic flip.
        setState((s) => ({ ...s, [key]: prev }));
        setError(err instanceof Error ? err.message : '写入失败');
      }
    });
  }

  function restore() {
    setError(null);
    setState({ ...defaults });
    startTransition(async () => {
      try {
        await restoreUiVisibilityDefaultsAction();
        router.refresh();
      } catch (err) {
        setState(initial);
        setError(err instanceof Error ? err.message : '恢复默认值失败');
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2">能力</th>
              <th className="px-4 py-2">说明</th>
              <th className="w-32 px-4 py-2 text-right">状态</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {ROWS.map((row) => {
              const value = state[row.key];
              const isDefault = defaults[row.key] === value;
              return (
                <tr key={row.key}>
                  <td className="px-4 py-3 font-medium align-top">
                    <div className="flex items-center gap-2">
                      <code className="text-xs">{row.key}</code>
                      {!isDefault && (
                        <span className="rounded bg-foreground/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                          覆盖
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 align-top text-muted-foreground">
                    <div>{row.label}</div>
                    <p className="mt-0.5 text-xs">{row.description}</p>
                  </td>
                  <td className="px-4 py-3 text-right align-top">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={value}
                      aria-label={`切换 ${row.label}`}
                      disabled={busy}
                      onClick={() => toggle(row.key, !value)}
                      className={`inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                        value ? 'bg-foreground' : 'bg-muted-foreground/30'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-background shadow transition-transform ${
                          value ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={restore}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          恢复默认值
        </button>
        {error && (
          <span role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
