'use client';

/**
 * UC-16-01 — admin tag reconciliation panel (client component).
 *
 * Renders one row per orphan slug with a per-row action selector
 * (delete / map-to-X / re-suggest). On submit, batches the chosen
 * decisions into a single `reconcileTagsAction` call and shows
 * the result inline.
 *
 * Plain client-only state; no form library needed. Uses
 * `useTransition` so the button can show "提交中…" while the
 * action runs without freezing the rest of the page.
 */

import { useState, useTransition } from 'react';
import {
  reconcileTagsAction,
  type ReconcileResult,
} from '@/server/actions/repos';

export type OrphanDisplay = {
  orphanSlugs: string[];
  bySlug: Record<
    string,
    {
      dim: 'shape' | 'modality' | 'task' | 'domain';
      repoSlugs: string[];
    }
  >;
  knownSlugs: string[];
  scannedCount: number;
};

type Action = 'delete' | 'map' | 'resuggest' | 'skip';
type Decision = { action: Action; mapTo?: string };

function decisionToServer(d: Decision): {
  slug: string;
  action: 'delete' | 'map' | 'resuggest';
  mapTo?: string;
} | null {
  if (d.action === 'skip') return null;
  const out: { slug: string; action: 'delete' | 'map' | 'resuggest'; mapTo?: string } = {
    slug: '',
    action: d.action,
  };
  if (d.action === 'map') {
    if (!d.mapTo) return null;
    out.mapTo = d.mapTo;
  }
  return out;
}

export function ReconcilePanel({ initial }: { initial: OrphanDisplay }) {
  const [decisions, setDecisions] = useState<Record<string, Decision>>(() => {
    // Default every orphan to 'skip' — user opts in per row.
    const init: Record<string, Decision> = {};
    for (const slug of initial.orphanSlugs) init[slug] = { action: 'skip' };
    return init;
  });

  const [result, setResult] = useState<ReconcileResult | null>(null);
  const [pending, startTransition] = useTransition();

  function setDecision(slug: string, next: Decision) {
    setDecisions((d) => ({ ...d, [slug]: next }));
  }

  function apply() {
    // Translate client-side decisions into server action input. Skip
    // entries (action: 'skip') are filtered out — the action only
    // sees chosen actions.
    const serverDecisions = initial.orphanSlugs
      .map((slug) => {
        const d = decisions[slug] ?? { action: 'skip' };
        const out = decisionToServer(d);
        return out ? { ...out, slug } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (serverDecisions.length === 0) {
      // No-op call: still run so the user gets a result panel showing
      // "0 affected" — useful confirmation that Apply did run.
    }

    startTransition(async () => {
      const r = await reconcileTagsAction(serverDecisions);
      setResult(r);
    });
  }

  return (
    <div className="space-y-4">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b text-left text-xs uppercase text-muted-foreground">
            <th className="py-2 pr-4">Orphan slug</th>
            <th className="py-2 pr-4">dim</th>
            <th className="py-2 pr-4">受影响 repo 数</th>
            <th className="py-2 pr-4">动作</th>
          </tr>
        </thead>
        <tbody>
          {initial.orphanSlugs.map((slug) => {
            const entry = initial.bySlug[slug];
            const cur = decisions[slug] ?? { action: 'skip' };
            const showMapSelect = cur.action === 'map';
            return (
              <tr key={slug} className="border-b align-top">
                <td className="py-2 pr-4 font-mono text-xs">{slug}</td>
                <td className="py-2 pr-4 text-xs">{entry.dim}</td>
                <td className="py-2 pr-4 text-xs">
                  {entry.repoSlugs.length}{' '}
                  <span className="text-muted-foreground">({entry.repoSlugs.slice(0, 3).join(', ')}
                    {entry.repoSlugs.length > 3 ? '…' : ''})</span>
                </td>
                <td className="py-2 pr-4 space-y-2">
                  <select
                    value={cur.action}
                    onChange={(e) =>
                      setDecision(slug, { action: e.target.value as Action })
                    }
                    className="rounded border px-2 py-1 text-xs bg-background"
                  >
                    <option value="skip">跳过</option>
                    <option value="delete">删除</option>
                    <option value="map">映射到…</option>
                    <option value="resuggest">重打标</option>
                  </select>
                  {showMapSelect && (
                    <select
                      value={cur.mapTo ?? ''}
                      onChange={(e) =>
                        setDecision(slug, {
                          action: 'map',
                          mapTo: e.target.value || undefined,
                        })
                      }
                      className="rounded border px-2 py-1 text-xs bg-background"
                    >
                      <option value="">(选择 mapping target)</option>
                      {initial.knownSlugs
                        .filter((s) => s !== slug)
                        .map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                    </select>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={apply}
          disabled={pending}
          className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {pending ? '提交中…' : '批量应用'}
        </button>
        <span className="text-xs text-muted-foreground">
          {Object.values(decisions).filter((d) => d.action !== 'skip').length}{' '}
          / {initial.orphanSlugs.length} 个已选动作
        </span>
      </div>

      {result && (
        <div className="mt-4 rounded-md border bg-muted/30 p-3 text-xs">
          <p>
            <strong>扫描:</strong> {result.scanned} 个 repo ·{' '}
            <strong>orphan slugs:</strong> {result.orphanSlugs.length} ·{' '}
            <strong>成功应用:</strong> {result.affected} ·{' '}
            <strong>失败:</strong> {result.failed.length}
          </p>
          {result.failed.length > 0 && (
            <div className="mt-2">
              <p className="font-medium text-amber-800 dark:text-amber-300">失败明细:</p>
              <ul className="mt-1 space-y-1">
                {result.failed.map((f, i) => (
                  <li key={i} className="font-mono">
                    <span className="font-semibold">{f.slug}</span>: {f.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-2 text-muted-foreground">
            如失败后想再跑,刷新本页后重选动作。
          </p>
        </div>
      )}
    </div>
  );
}
