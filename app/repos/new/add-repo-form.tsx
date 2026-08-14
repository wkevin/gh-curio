'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CircleAlert,
  CircleCheck,
  CircleX,
  Loader2,
  Sparkles,
  Square,
  SquareCheck,
  X,
} from 'lucide-react';
import {
  addRepoAction,
  addRepoBatchAction,
  updateRepoTagsAction,
  type AddRepoResult,
  type AddRepoBatchResult,
} from '@/server/actions/repos';
import { isLlmEnabled } from '@/lib/llm-status';
import { friendlyActionError } from '@/lib/friendly-error';
import type { TagBuckets } from '@/lib/frontmatter';
import type { EnrichedTagSuggestion } from '@/lib/llm';
import { parseRepoUrls, type ParseResult } from '@/lib/repo-input-parser';

/** Default confidence threshold for auto-checking a suggestion. Suggestions
 *  below this bar are pre-selected as unchecked — the user can still pick
 *  them, but the happy path doesn't bloat the repo with low-confidence tags. */
const DEFAULT_CONFIDENCE_THRESHOLD = 0.6;

/** Stable key for a suggestion (a tag is uniquely identified by
 *  `dimension:slug` within a single repo). */
function suggestionKey(s: { dimension: string; slug: string }): string {
  return `${s.dimension}:${s.slug}`;
}

/** Build a `TagBuckets` from a set of selected suggestion keys. Used both
 *  for the initial `Set` and for the "submit" payload. */
function bucketsForSelection(
  selected: ReadonlySet<string>,
  enriched: readonly EnrichedTagSuggestion[],
): TagBuckets {
  const out: TagBuckets = { shape: [], modality: [], task: [], 'domain': [], industry: [] };
  for (const s of enriched) {
    if (selected.has(suggestionKey(s))) {
      out[s.dimension].push(s.slug);
    }
  }
  return out;
}

export function AddRepoForm() {
  const [url, setUrl] = useState('');
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<AddRepoResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Phase 1 (initial): the import is in flight / just finished. The user
  // sees a read-only summary and a "choose tags" form.
  // Phase 2 (applying): the user clicked "Apply & open" — we're writing
  // the selected tags via `updateRepoTagsAction`. The buttons are disabled
  // to prevent double-submits.
  const [isApplying, startApply] = useTransition();
  const [applyError, setApplyError] = useState<string | null>(null);
  const router = useRouter();
  const llmEnabled = isLlmEnabled();

  // UC-12-01 / UC-12-02 — multi-repo mode. `mode === 'multi'` swaps the
  // single <input> for a <textarea> + live parse preview, and replaces the
  // single-add submit with `addRepoBatchAction`. Result view becomes a
  // per-row status list (✅ added / ❌ failed / ⏭ skipped) instead of a
  // single tag picker.
  const [mode, setMode] = useState<'single' | 'multi'>('single');
  const [batchText, setBatchText] = useState('');
  const [batchResult, setBatchResult] = useState<AddRepoBatchResult | null>(null);

  // Live preview of the multi-line text: runs the same pure parser the
  // server action uses, so the "将添加 N 个,跳过 M 个" hint stays accurate
  // as the user types. Cheap (sync) — fine on every keystroke.
  const liveParse: ParseResult = useMemo(
    () => (mode === 'multi' ? parseRepoUrls(batchText) : { repos: [], errors: [], duplicates: [] }),
    [mode, batchText],
  );

  // Pre-fill the checkbox state when a new result lands. `useState`'s
  // initializer only runs once, so a fresh `result` (e.g. user re-submits
  // with a different URL) wouldn't otherwise reset the user's previous
  // selections. We sync `selected` to the pre-selection in an effect
  // keyed on the result.
  const initialSelection = useMemo(() => {
    if (!result) return null;
    const set = new Set<string>();
    for (const s of result.enriched) {
      if (s.confidence >= DEFAULT_CONFIDENCE_THRESHOLD) {
        set.add(suggestionKey(s));
      }
    }
    return set;
  }, [result]);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  useEffect(() => {
    setSelected(initialSelection);
  }, [initialSelection]);

  function toggle(key: string) {
    setSelected((prev) => {
      if (!prev) return prev;
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function selectAll() {
    if (!result) return;
    setSelected(new Set(result.enriched.map(suggestionKey)));
  }

  function clearAll() {
    setSelected(new Set());
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);

    startTransition(async () => {
      try {
        const res = await addRepoAction({ url });
        // If the GitHub scraper itself failed (404 / rate limit / network),
        // `res.githubError` is set and we stay on the form so the user can
        // edit the URL — we don't redirect to a half-broken detail page.
        if (res.githubError) {
          setError(res.githubError.message);
          return;
        }
        setResult(res);
      } catch (err) {
        // Genuine throw (e.g. invalid URL, zod parse failure) — translate to
        // a Chinese message so the user isn't reading stack-trace English.
        setError(friendlyActionError(err));
      }
    });
  }

  function onSubmitBatch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBatchResult(null);
    if (liveParse.repos.length === 0) return;

    startTransition(async () => {
      try {
        const res = await addRepoBatchAction({ text: batchText });
        setBatchResult(res);
        // Drop successful adds from the textarea so the user can see what's
        // left to retry at a glance.
        if (res.added.length > 0) {
          setBatchText((prev) => {
            const remaining = parseRepoUrls(prev).repos
              .filter((r) => !res.added.includes(`${r.owner}/${r.name}`))
              .map((r) => r.raw);
            return remaining.join('\n');
          });
        }
      } catch (err) {
        setError(friendlyActionError(err));
      }
    });
  }

  function applyAndGo() {
    if (!result || !selected) return;
    setApplyError(null);
    startApply(async () => {
      try {
        await updateRepoTagsAction({
          slug: result.slug,
          tags: bucketsForSelection(selected, result.enriched),
        });
        router.push(`/repos/${result.slug}`);
      } catch (err) {
        setApplyError(friendlyActionError(err));
      }
    });
  }

  function skipAndGo() {
    if (!result) return;
    router.push(`/repos/${result.slug}`);
  }

  if (result) {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border bg-card p-6">
          <h2 className="text-lg font-semibold">
            已导入 <code className="text-sm">{result.slug}</code>
          </h2>

          {result.llmError && (
            <div
              className="mt-3 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              role="status"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-medium">智能打标未完成</p>
                <p className="mt-0.5 text-amber-800 dark:text-amber-300">
                  {result.llmError.message}
                </p>
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  仓库已成功导入，可稍后在详情页点击「重新建议」重试。
                </p>
              </div>
            </div>
          )}

          {!llmEnabled && result.enriched.length === 0 && !result.llmError && (
            <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">
              <Sparkles className="inline h-4 w-4" /> LLM 智能打标未启用（缺少{' '}
              <code>ANTHROPIC_API_KEY</code> 或 <code>ANTHROPIC_AUTH_TOKEN</code>
              ）。在 <code>.env</code> 填入即可启用。
            </p>
          )}

          {result.suggestions.dropped.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              已丢弃 {result.suggestions.dropped.length} 条建议（不在词表中）。
            </p>
          )}
        </div>

        {/* Tag picker — only when we have something to pick from. With no
            suggestions, no LLM, or an LLM error, there's nothing to
            choose; show a one-click "go to detail" path instead. */}
        {result.enriched.length > 0 ? (
          <div className="rounded-lg border bg-card p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">选择要应用的 tag</h3>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span>
                  置信度 ≥{(DEFAULT_CONFIDENCE_THRESHOLD * 100).toFixed(0)}% 的已预选
                </span>
                <button
                  type="button"
                  onClick={selectAll}
                  className="rounded border px-2 py-0.5 text-xs hover:bg-muted"
                >
                  全选
                </button>
                <button
                  type="button"
                  onClick={clearAll}
                  className="rounded border px-2 py-0.5 text-xs hover:bg-muted"
                >
                  清空
                </button>
              </div>
            </div>
            {result.suggestions.needsReview && (
              <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                部分建议置信度较低，请仔细确认。
              </p>
            )}
            <ul className="mt-3 space-y-2 text-sm">
              {result.enriched.map((t) => {
                const key = suggestionKey(t);
                const checked = selected?.has(key) ?? false;
                return (
                  <li key={key}>
                    <label
                      className="flex cursor-pointer flex-wrap items-baseline gap-2 rounded-md border border-transparent p-2 hover:border-muted-foreground/20 hover:bg-muted/40 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
                      data-testid={`suggestion-${key}`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={checked}
                        onChange={() => toggle(key)}
                        aria-label={`应用 ${t.dimension} 标签 ${t.slug}`}
                      />
                      <span aria-hidden="true" className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center">
                        {checked ? (
                          <SquareCheck className="h-4 w-4 text-foreground" />
                        ) : (
                          <Square className="h-4 w-4 text-muted-foreground" />
                        )}
                      </span>
                      <span
                        className="rounded-md px-2 py-0.5 text-xs"
                        style={{
                          background: `hsl(var(--tag-${t.dimension}) / 0.15)`,
                          color: `hsl(var(--tag-${t.dimension}-fg))`,
                        }}
                      >
                        {t.dimension}
                      </span>
                      <code>{t.slug}</code>
                      <span className="font-medium">{t.name}</span>
                      {t.description && (
                        <span className="text-xs text-muted-foreground">— {t.description}</span>
                      )}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {(t.confidence * 100).toFixed(0)}%
                      </span>
                      {t.rationale && (
                        <span className="basis-full text-xs text-muted-foreground">
                          — {t.rationale}
                        </span>
                      )}
                    </label>
                  </li>
                );
              })}
            </ul>

            {applyError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <span className="min-w-0">{applyError}</span>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={applyAndGo}
                disabled={isApplying}
                className="inline-flex items-center gap-2 rounded-md bg-muted-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 focus:outline-none disabled:opacity-50"
              >
                {isApplying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    正在应用…
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" />
                    应用 {selected?.size ?? 0} 个 tag 并打开
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={skipAndGo}
                disabled={isApplying}
                className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted focus:outline-none disabled:opacity-50"
              >
                暂不打标
              </button>
            </div>
          </div>
        ) : (
          !result.suggestions.skipped &&
          !result.llmError && (
            <div className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
              未获得 tag 建议（LLM 调用可能失败或返回空）。
              <div className="mt-3">
                <button
                  type="button"
                  onClick={skipAndGo}
                  className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted focus:outline-none"
                >
                  打开详情页
                </button>
              </div>
            </div>
          )
        )}
      </div>
    );
  }

  // UC-12-02 — batch result view: per-row status (✅ / ❌ / ⏭) + summary.
  if (batchResult) {
    const { added, failed, skipped, duplicates, steps } = batchResult;
    return (
      <div className="space-y-4">
        <div className="rounded-lg border bg-card p-6">
          <h2 className="text-lg font-semibold">批处理结果</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            ✅ 已添加 <strong className="text-foreground">{added.length}</strong> 个
            {failed.length > 0 && (
              <> · ❌ 失败 <strong className="text-foreground">{failed.length}</strong> 个</>
            )}
            {skipped.length > 0 && (
              <> · ⏭ 跳过 <strong className="text-foreground">{skipped.length}</strong> 个</>
            )}
            {duplicates.length > 0 && (
              <> · 🔁 重复 <strong className="text-foreground">{duplicates.length}</strong> 个</>
            )}
          </p>
          {added.length > 0 && !llmEnabled && (
            <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
              <Sparkles className="inline h-3.5 w-3.5" /> AI 建议未启用,详情页只能手动打标。
            </p>
          )}

          {/*
            UC-12-02 优化升级 (2026-07-28): 进度 log — 消费 IF-12-03
            新增的 `steps` 数组,按 processedAt 升序展示每条 step 的
            状态。`steps` 顺序与输入对齐;`processedAt` 让 UI 可显示
            时间戳 + (后续)elapsed。
          */}
          {steps.length > 0 && (
            <div className="mt-4 max-h-64 overflow-y-auto rounded-md border bg-muted/30 p-2 text-xs">
              <div className="mb-1 font-semibold uppercase tracking-wide text-muted-foreground">
                进度 log
              </div>
              <ul className="space-y-0.5 font-mono">
                {steps.map((s, i) => {
                  const time = s.processedAt.slice(11, 19); // HH:MM:SS
                  const label = `${s.owner}/${s.name}`.replace(/^\//, '');
                  return (
                    <li
                      key={`step-${i}-${label}-${s.processedAt}`}
                      className="flex items-center gap-2"
                    >
                      <span className="w-16 shrink-0 text-muted-foreground">{time}</span>
                      <span className="w-12 shrink-0">
                        {s.status === 'added' && (
                          <span className="text-emerald-600">✓ added</span>
                        )}
                        {s.status === 'failed' && (
                          <span className="text-red-600">✗ failed</span>
                        )}
                        {s.status === 'skipped' && (
                          <span className="text-amber-500">⏭ skipped</span>
                        )}
                        {s.status === 'duplicate' && (
                          <span className="text-muted-foreground">🔁 dup</span>
                        )}
                      </span>
                      <span className="flex-1 truncate">{label}</span>
                      {s.reason && (
                        <span className="shrink-0 text-muted-foreground">— {s.reason}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <ul className="mt-4 space-y-1.5 text-sm">
            {added.map((slug) => (
              <li key={`a-${slug}`} className="flex items-center gap-2">
                <CircleCheck className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <code className="font-mono">{slug}</code>
                <Link
                  href={`/repos/${slug}`}
                  className="ml-auto text-xs text-muted-foreground hover:text-foreground"
                >
                  打开 →
                </Link>
              </li>
            ))}
            {failed.map((f, i) => (
              <li
                key={`f-${f.owner}-${f.name}-${i}`}
                className="flex items-start gap-2"
              >
                <CircleX
                  className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                  aria-hidden="true"
                />
                <code className="font-mono">{f.owner}/{f.name}</code>
                <span className="text-xs text-muted-foreground">— {f.reason}</span>
              </li>
            ))}
            {skipped.map((s, i) => (
              <li
                key={`s-${i}-${s.raw}`}
                className="flex items-start gap-2"
              >
                <CircleAlert
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
                  aria-hidden="true"
                />
                <code className="font-mono text-muted-foreground">{s.raw}</code>
                <span className="text-xs text-muted-foreground">— {s.reason}</span>
              </li>
            ))}
            {duplicates.map((d, i) => (
              <li
                key={`d-${i}-${d}`}
                className="flex items-center gap-2 text-muted-foreground"
              >
                <span className="ml-1 inline-block h-3 w-3 rounded-full border border-current opacity-60" aria-hidden="true" />
                <code className="font-mono text-xs">{d}</code>
                <span className="text-xs">（已存在,已跳过）</span>
              </li>
            ))}
          </ul>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setBatchResult(null);
              }}
              className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm hover:bg-muted focus:outline-none"
            >
              <X className="h-3.5 w-3.5" />
              再来一批
            </button>
            {added.length > 0 && (
              <Link
                href="/"
                className="inline-flex items-center gap-1 rounded-md bg-muted-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90"
              >
                返回列表
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={mode === 'multi' ? onSubmitBatch : onSubmit} className="space-y-4">
      {/* Mode toggle (UC-12-01) — single URL (legacy) vs multi URL (batch).
          The "single" path is the original v1 AddRepo flow; "multi" uses
          parseRepoUrls + addRepoBatchAction. Both share the same Server
          Action permission gate + parser reuse. */}
      <div className="inline-flex rounded-md border p-0.5 text-xs">
        <button
          type="button"
          aria-pressed={mode === 'single'}
          onClick={() => setMode('single')}
          className={
            mode === 'single'
              ? 'rounded bg-muted-foreground px-3 py-1 text-background'
              : 'rounded px-3 py-1 text-muted-foreground hover:text-foreground'
          }
        >
          单个 URL
        </button>
        <button
          type="button"
          aria-pressed={mode === 'multi'}
          onClick={() => setMode('multi')}
          className={
            mode === 'multi'
              ? 'rounded bg-muted-foreground px-3 py-1 text-background'
              : 'rounded px-3 py-1 text-muted-foreground hover:text-foreground'
          }
        >
          批量
        </button>
      </div>

      {mode === 'multi' ? (
        <>
          <div>
            <label htmlFor="urls" className="block text-sm font-medium">
              GitHub URLs / owner-name
            </label>
            <textarea
              id="urls"
              name="urls"
              rows={5}
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              placeholder={
                '每行一个,或用 , ; ` 空格 等分隔,如:\nfacebook/react, vercel/next.js\ngithub.com/anthropics/claude-code\ne/f g/h'
              }
              className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm placeholder:text-muted-foreground focus:outline-none"
              disabled={isPending}
            />
          </div>
          {/* Live preview — runs the same parseRepoUrls the server action
              uses, so the counts are accurate. Cheap (sync). */}
          {batchText.trim() !== '' && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              将添加 <strong className="text-foreground">{liveParse.repos.length}</strong> 个
              {liveParse.errors.length > 0 && (
                <> · 跳过 {liveParse.errors.length} 个非法行</>
              )}
              {liveParse.duplicates.length > 0 && (
                <> · 重复 {liveParse.duplicates.length} 个</>
              )}
            </p>
          )}
        </>
      ) : (
        <div>
          <label htmlFor="url" className="block text-sm font-medium">
            GitHub URL
          </label>
          <input
            id="url"
            name="url"
            type="text"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://github.com/facebook/react  或  owner/name"
            className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none"
            disabled={isPending}
          />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span className="min-w-0">{error}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={
          isPending ||
          (mode === 'single' ? !url : liveParse.repos.length === 0)
        }
        className="inline-flex items-center gap-2 rounded-md bg-muted-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 focus:outline-none disabled:opacity-50"
      >
        {isPending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            {mode === 'multi' ? '批量添加中…' : '抓取并打标中…'}
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4" />
            导入并建议 tag
          </>
        )}
      </button>

      {!llmEnabled && (
        <p className="text-xs text-muted-foreground">
          提示：在 <code>.env</code> 设置 <code>ANTHROPIC_API_KEY</code> 或{' '}
          <code>ANTHROPIC_AUTH_TOKEN</code> 即可启用 AI tag 建议。
        </p>
      )}
    </form>
  );
}
