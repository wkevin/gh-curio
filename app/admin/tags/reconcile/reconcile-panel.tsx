'use client';

/**
 * UC-16-01 — admin tag reconciliation panel (client component).
 *
 * Renders one row per orphan slug with a per-row action selector
 * (delete / map-to-X / re-suggest). Each row can be expanded to show
 * the affected repo list with per-repo checkboxes — admins uncheck
 * repos to exclude from a per-slug bulk operation. On submit,
 * expands each chosen (slug, action) decision into one server
 * decision per included repo, sent as a single `reconcileTagsAction`
 * call. Failed entries land in `result.failed[]`; no rollback.
 *
 * Plain client-only state; no form library needed. Uses
 * `useTransition` so the button can show "提交中…" while the
 * action runs without freezing the rest of the page.
 */

import { useState, useTransition } from 'react';
import * as React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  reconcileTagsAction,
  type ReconcileResult,
} from '@/server/actions/repos';
import { cn } from '@/lib/utils';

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
// UC-16-01 优化升级 — `excludedRepos` is the per-slug subset of
// repos the admin unchecks to skip within a per-slug bulk operation.
// `undefined` / empty Set means "apply to all repos" (default).
type Decision = { action: Action; mapTo?: string; excludedRepos?: string[] };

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
  // UC-16-01 优化升级 — which slug rows are expanded to show their
  // affected-repo list with per-repo checkboxes.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [result, setResult] = useState<ReconcileResult | null>(null);
  const [pending, startTransition] = useTransition();

  function setDecision(slug: string, next: Decision) {
    setDecisions((d) => ({ ...d, [slug]: next }));
  }

  function toggleExpanded(slug: string) {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  }

  function toggleRepo(slug: string, repo: string) {
    setDecisions((d) => {
      const cur = d[slug] ?? { action: 'skip' };
      const excluded = new Set(cur.excludedRepos ?? []);
      if (excluded.has(repo)) excluded.delete(repo);
      else excluded.add(repo);
      return { ...d, [slug]: { ...cur, excludedRepos: Array.from(excluded) } };
    });
  }

  function apply() {
    // UC-16-01 优化升级 — for each orphan slug with a non-skip action:
    //   - if `excludedRepos` is empty ⇒ send ONE server decision per
    //     orphan slug (bulk path; server applies to every repo carrying
    //     that slug).
    //   - if the admin unchecked any repos ⇒ emit one server decision
    //     per (orphanSlug, includedRepo) pair with `repoSlug` set so
    //     the server scopes it to that one repo only.
    //
    // (`slug` in `ReconcileDecision` is the ORPHAN TAG SLUG, not the
    // repo slug — making that explicit in the type doc fixed the silent
    // skip-not-found failures the old shape produced.)
    const serverDecisions: Array<{
      slug: string;
      action: 'delete' | 'map' | 'resuggest';
      mapTo?: string;
      repoSlug?: string;
    }> = [];
    for (const orphanSlug of initial.orphanSlugs) {
      const d = decisions[orphanSlug] ?? { action: 'skip' };
      const base = decisionToServer(d);
      if (!base) continue;
      const entry = initial.bySlug[orphanSlug];
      if (!entry) continue;
      const excluded = new Set(d.excludedRepos ?? []);
      const hasExclusion = excluded.size > 0;
      if (!hasExclusion) {
        // Bulk: server applies to all repos carrying this orphan slug.
        serverDecisions.push({ ...base, slug: orphanSlug });
        continue;
      }
      // Per-repo expansion: only non-excluded repos get scoped decisions.
      for (const repo of entry.repoSlugs) {
        if (excluded.has(repo)) continue;
        serverDecisions.push({ ...base, slug: orphanSlug, repoSlug: repo });
      }
    }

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
            const isExpanded = expanded.has(slug);
            const excluded = new Set(cur.excludedRepos ?? []);
            const includedCount = entry.repoSlugs.length - (excluded.size || 0);
            return (
              <React.Fragment key={slug}>
                <tr className="border-b align-top">
                  <td className="py-2 pr-4 font-mono text-xs">
                    <button
                      type="button"
                      onClick={() => toggleExpanded(slug)}
                      aria-label={isExpanded ? `折叠 ${slug} 详情` : `展开 ${slug} 详情`}
                      className="mr-1 inline-flex items-center text-muted-foreground hover:text-foreground focus:outline-none"
                    >
                      {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                    </button>
                    {slug}
                  </td>
                  <td className="py-2 pr-4 text-xs">{entry.dim}</td>
                  <td className="py-2 pr-4 text-xs">
                    {excluded.size > 0 ? (
                      <span>
                        {includedCount} / {entry.repoSlugs.length}{' '}
                        <span className="text-muted-foreground">
                          ({entry.repoSlugs.slice(0, 3).join(', ')}
                          {entry.repoSlugs.length > 3 ? '…' : ''})
                        </span>
                      </span>
                    ) : (
                      <span>
                        {entry.repoSlugs.length}{' '}
                        <span className="text-muted-foreground">
                          ({entry.repoSlugs.slice(0, 3).join(', ')}
                          {entry.repoSlugs.length > 3 ? '…' : ''})
                        </span>
                      </span>
                    )}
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
                {isExpanded && (
                  <tr className="border-b align-top bg-muted/30">
                    <td colSpan={4} className="py-2 pr-4">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-muted-foreground">
                          勾选 repo 加入此 orphan 的操作;不勾选 = 跳过。
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            // Set empty excluded = all included.
                            setDecisions((d) => {
                              const cur = d[slug] ?? { action: 'skip' };
                              return { ...d, [slug]: { ...cur, excludedRepos: [] } };
                            });
                          }}
                          className="rounded border bg-background px-1.5 py-0.5 text-xs hover:bg-accent focus:outline-none"
                        >
                          全选
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDecisions((d) => {
                              const cur = d[slug] ?? { action: 'skip' };
                              return {
                                ...d,
                                [slug]: {
                                  ...cur,
                                  excludedRepos: entry.repoSlugs.slice(),
                                },
                              };
                            });
                          }}
                          className="rounded border bg-background px-1.5 py-0.5 text-xs hover:bg-accent focus:outline-none"
                        >
                          全不选
                        </button>
                        <span className="text-muted-foreground">
                          ({includedCount}/{entry.repoSlugs.length} 含入)
                        </span>
                      </div>
                      <ul className="mt-2 grid grid-cols-1 gap-y-0.5 sm:grid-cols-2 lg:grid-cols-3">
                        {entry.repoSlugs.map((repo) => {
                          const checked = !excluded.has(repo);
                          return (
                            <li key={repo}>
                              <label
                                className={cn(
                                  'flex items-center gap-1.5 rounded px-1 py-0.5 text-xs font-mono',
                                  checked ? 'text-foreground' : 'text-muted-foreground line-through',
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRepo(slug, repo)}
                                  className="h-3 w-3"
                                />
                                {repo}
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </td>
                  </tr>
                )}
              </React.Fragment>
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
