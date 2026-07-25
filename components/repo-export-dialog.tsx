'use client';

/**
 * UC-19-01 — repo list export dialog.
 *
 * Modal-less overlay (a centered card on a backdrop click-to-close)
 * that lets the user pick columns + format and then copy / download
 * the current visible repos.
 *
 * **Why this is a single client component** — the dialog owns
 * three pieces of ephemeral state (column toggles, format, copy
 * feedback) and runs the formatter on every render so the preview
 * is live. Pulling it apart into parent-state + child-form would
 * force a parent re-render on every column click; keeping it
 * self-contained, the column toggle only re-renders the dialog.
 *
 * **No persistence** — the dialog opens with defaults on every
 * mount; closing it forgets everything. Per IF-22-01 优化升级
 * ("列选择只存在于导出弹窗本次交互,不写 admin 配置"),this is
 * intentional: the user's column choice is for THIS export, not a
 * template to be remembered.
 *
 * **Live preview** — recomputed via `formatExport()` on every state
 * change. The preview pane is the cheapest visual feedback we can
 * give ("you clicked stars off, the table no longer shows it")
 * before the user commits to copy / download.
 */
import { useMemo, useState } from 'react';
import { Copy, Download, X } from 'lucide-react';
import {
  DEFAULT_EXPORT_COLUMNS,
  defaultSelectedColumnIds,
  pickColumns,
  type ExportFormat,
} from '@/lib/export-snapshot';
import { formatExport } from '@/lib/export-format';
import {
  appendExportTime,
  buildExportFilename,
  copyToClipboard,
  downloadText,
} from '@/lib/export-deliver';
import type { RepoSummary } from '@/lib/repo-store';

interface RepoExportDialogProps {
  /** Currently visible repos (post-filter / sort / search). Captured
   *  by the parent at dialog-open time — the dialog doesn't reach
   *  back into the list to refresh. */
  repos: readonly RepoSummary[];
  /** Close handler — called on backdrop click, X button, or after a
   *  successful copy/download. */
  onClose: () => void;
}

export function RepoExportDialog({ repos, onClose }: RepoExportDialogProps) {
  const [selectedIds, setSelectedIds] = useState<readonly string[]>(
    defaultSelectedColumnIds(),
  );
  const [format, setFormat] = useState<ExportFormat>('md');
  // Transient toast: 'copied' | 'downloaded' | error message.
  // Cleared when the user changes a control so it doesn't stale.
  const [feedback, setFeedback] = useState<string | null>(null);

  const columns = useMemo(() => pickColumns(selectedIds), [selectedIds]);
  const snapshot = useMemo(
    () => ({ repos, columns, format }),
    [repos, columns, format],
  );
  // Preview is the raw formatter output — no tail line. The tail
  // line shows up only on the actual copy/download because the
  // timestamp is delivery-time, not preview-time.
  const previewText = useMemo(() => formatExport(snapshot), [snapshot]);
  const emptySelection = columns.length === 0;
  const emptyRepos = repos.length === 0;

  function toggleColumn(id: string) {
    setFeedback(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function buildDeliveryText(): string {
    return appendExportTime(formatExport(snapshot), format);
  }

  async function handleCopy() {
    setFeedback(null);
    if (emptySelection) {
      setFeedback('请至少勾选一列再复制。');
      return;
    }
    const result = await copyToClipboard(buildDeliveryText());
    setFeedback(
      result.ok
        ? `已复制到剪切板（${repos.length} 行 · ${columns.length} 列 · ${format}）`
        : `复制失败：${result.message}`,
    );
  }

  function handleDownload() {
    setFeedback(null);
    if (emptySelection) {
      setFeedback('请至少勾选一列再下载。');
      return;
    }
    const filename = buildExportFilename(format);
    const result = downloadText(buildDeliveryText(), filename, format);
    setFeedback(
      result.ok
        ? `已下载 ${filename}（${repos.length} 行 · ${columns.length} 列 · ${format}）`
        : `下载失败：${result.message}`,
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-dialog-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-lg border bg-background shadow-xl">
        <header className="flex items-center justify-between border-b px-4 py-3">
          <h2 id="export-dialog-title" className="text-lg font-semibold">
            导出当前 repo list
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-muted-foreground hover:bg-accent focus:outline-none"
            aria-label="关闭导出对话框"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex flex-1 overflow-hidden">
          {/* Left: column toggles + format selector */}
          <aside className="w-64 shrink-0 overflow-y-auto border-r p-4">
            <div>
              <h3 className="mb-2 text-sm font-medium">导出列</h3>
              <div className="space-y-1.5">
                {DEFAULT_EXPORT_COLUMNS.map((c) => {
                  const checked = selectedIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className="flex items-center gap-2 text-sm cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleColumn(c.id)}
                        className="h-4 w-4 rounded border-input"
                      />
                      <span>{c.label}</span>
                      {c.alignment === 'right' && (
                        <span className="text-xs text-muted-foreground">
                          (右对齐)
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
              {emptySelection && (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                  请至少勾选一列。
                </p>
              )}
            </div>

            <div className="mt-6">
              <h3 className="mb-2 text-sm font-medium">格式</h3>
              <div className="flex flex-col gap-1.5">
                {(['md', 'csv', 'txt'] as const).map((f) => (
                  <label
                    key={f}
                    className="flex items-center gap-2 text-sm cursor-pointer"
                  >
                    <input
                      type="radio"
                      name="export-format"
                      value={f}
                      checked={format === f}
                      onChange={() => {
                        setFeedback(null);
                        setFormat(f);
                      }}
                      className="h-4 w-4"
                    />
                    <span className="font-mono">{f.toUpperCase()}</span>
                    <span className="text-xs text-muted-foreground">
                      {f === 'md'
                        ? 'Markdown 表格'
                        : f === 'csv'
                          ? 'Excel / Numbers 友好'
                          : '固定宽度文本'}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="mt-6 text-xs text-muted-foreground">
              <p>
                当前 {repos.length} 行已筛选 / 排序结果
                {emptyRepos && ' (空结果将只导出表头)'}
              </p>
              <p className="mt-1">
                列选择与格式仅本次会话有效,关闭对话框即丢弃。
              </p>
            </div>
          </aside>

          {/* Right: preview + actions */}
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-auto bg-muted/30 p-4">
              <pre className="whitespace-pre text-xs font-mono leading-relaxed">
                {previewText || '(空)'}
              </pre>
            </div>

            <footer className="border-t bg-background px-4 py-3">
              {feedback && (
                <p
                  className="mb-2 text-xs text-muted-foreground"
                  role="status"
                  aria-live="polite"
                >
                  {feedback}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={emptySelection || emptyRepos}
                  className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none"
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制到剪切板
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={emptySelection || emptyRepos}
                  className="inline-flex items-center gap-1.5 rounded-md bg-muted-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none"
                >
                  <Download className="h-3.5 w-3.5" />
                  下载文件
                </button>
              </div>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
}

