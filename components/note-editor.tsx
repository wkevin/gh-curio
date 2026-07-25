'use client';

/**
 * Markdown note editor with debounced auto-save and a live preview pane.
 *
 * Two callers today:
 * - `app/repos/[...slug]/page.tsx` — repo-level notes (`heading="Notes"`).
 * - `app/tags/[dim]/[slug]/page.tsx` — per-tag study note (`heading="Tag note"`).
 *
 * Save contract: `save` receives the full body on every debounced fire. Throw
 * (or reject) to signal failure — the editor surfaces the error inline and
 * keeps the unsaved text so the user can fix forward.
 *
 * Concurrency notes:
 * - A `seqRef` bumped per `runSave` invocation ensures post-await setters
 *   (`setSaving` / `setLastSavedAt` / `setError`) only fire for the
 *   most-recent invocation. Older in-flight saves that complete late are
 *   silently dropped instead of stomping the UI with stale data.
 * - A `cancelledRef` is flipped on unmount so a save that resolves after the
 *   editor has torn down does not attempt to set state on a dead component.
 *
 * Dirty-state & beforeunload:
 * - `dirty` is true between the first keystroke and the next successful
 *   save. While it is true the editor registers a `beforeunload` handler so
 *   closing the tab during the 800 ms debounce window shows a native
 *   discard-warning instead of silently dropping the typed text.
 *
 * The `tailwindcss-typography` plugin (the `prose` class) is NOT configured
 * in this project (see `tailwind.config.ts`), so the preview pane uses plain
 * `whitespace-pre-wrap` styling instead of `prose prose-sm`. That keeps the
 * editor independent of a styling dependency and avoids dragging a
 * typography plugin in just for one preview pane.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Loader2, Network, FileText } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useDebouncedCallback, NOTES_DEBOUNCE_MS } from '@/lib/debounce';
import { friendlyActionError } from '@/lib/friendly-error';
import {
  SHORTCUT_EVENT,
  type ShortcutEventDetail,
} from '@/lib/shortcut-map';
import { NoteMindmap } from './note-mindmap';

export interface NoteEditorProps {
  initialValue: string;
  /** Async save function; receives the full body. Throw to signal failure. */
  save: (body: string) => Promise<void>;
  placeholder?: string;
  /** Label for the card header (e.g. "Notes" or "Tag note"). Default: "Notes". */
  heading?: string;
  /**
   * M13-T1 — render in read-only mode. The textarea is disabled, the
   * preview-pane toggle is hidden, and the `beforeunload` + debounced
   * `save` paths are skipped (the user can type locally but no save
   * will fire; the textarea is `disabled` so they can't even type).
   * The server action `updateRepoNotesAction` rejects the call
   * regardless — defence in depth.
   */
  readOnly?: boolean;
}

export function NoteEditor({
  initialValue,
  save,
  placeholder = '用 Markdown 写下你的笔记…',
  heading = '笔记',
  readOnly = false,
}: NoteEditorProps) {
  const router = useRouter();
  const [value, setValue] = useState(initialValue);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [previewOpen, setPreviewOpen] = useState(true);
  // UC-03-04 — preview mode tab. Persisted to localStorage so a user
  // who prefers the mindmap view sees it across reloads / page nav.
  // 'markdown' is the safe default — the existing rendered preview,
  // identical to what shipped before the tab.
  //
  // Read once on mount; subsequent localStorage changes in another
  // tab don't sync (single-user project, no need).
  const [previewMode, setPreviewMode] = useState<'markdown' | 'mindmap'>(() => {
    if (typeof window === 'undefined') return 'markdown';
    const stored = window.localStorage.getItem('gh-curio-note-preview-mode');
    return stored === 'mindmap' ? 'mindmap' : 'markdown';
  });
  // Mirror changes back to localStorage so the next mount picks them up.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem('gh-curio-note-preview-mode', previewMode);
    } catch {
      /* private browsing — silently degrade to in-memory only */
    }
  }, [previewMode]);
  // 1s tick so the relative "Saved Xs ago" label updates without a full re-render
  // storm on every parent state change.
  const [, setTick] = useState(0);
  // True between the first edit and the next successful save. Drives the
  // beforeunload warning: closing the tab while a debounce is pending would
  // otherwise silently discard typed text.
  const [dirty, setDirty] = useState(false);

  // Keep the latest `save` reference without re-creating the debounced wrapper.
  const saveRef = useRef(save);
  saveRef.current = save;

  // Per-invocation sequence number; post-await setters skip themselves if
  // a newer save has started. Combined with the unmount ref below this also
  // handles "save resolves after the editor has torn down".
  const seqRef = useRef(0);
  const cancelledRef = useRef(false);
  useEffect(() => {
    // Reset on every (re)mount. React 19 StrictMode (default ON in Next.js 15
    // dev) intentionally runs effects twice on mount, and the cleanup flips
    // cancelledRef to true. Without this re-arm, every post-await setter in
    // runSave bails out — `setSaving(false)` never fires, the UI gets stuck on
    // "Saving…" even though the server-side write completed.
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const runSave = useCallback(
    async (next: string) => {
      const my = ++seqRef.current;
      setSaving(true);
      setError(null);
      try {
        await saveRef.current(next);
        if (cancelledRef.current || my !== seqRef.current) return;
        setLastSavedAt(new Date());
        setDirty(false);
      } catch (e) {
        if (cancelledRef.current || my !== seqRef.current) return;
        // Translate raw Server Action throws (e.g. "Repo not found: …") into
        // a Chinese message so the user doesn't see English stack-trace text.
        setError(friendlyActionError(e));
      } finally {
        if (cancelledRef.current || my !== seqRef.current) return;
        setSaving(false);
      }
    },
    [],
  );

  const debouncedSave = useDebouncedCallback(runSave, NOTES_DEBOUNCE_MS);

  // Trigger a refresh of the server-rendered page on a successful save so any
  // other state (e.g. derived frontmatter) catches up. Failure paths skip
  // this — we don't want a refresh to mask the error UI.
  useEffect(() => {
    if (!lastSavedAt) return;
    router.refresh();
    // We deliberately depend only on lastSavedAt — re-running on every save
    // is fine; re-running on `router` identity churn is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSavedAt]);

  // Tick once a second to refresh the "Saved Xs ago" label.
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // M12-T1: pressing `e` anywhere on the repo detail page should land the
  // caret in the note textarea. We hold a ref to the textarea and listen
  // for the global `enter-edit` shortcut fired by KeyboardShortcuts. The
  // listener is mounted for every NoteEditor instance, but on pages
  // without notes (none today) the ref is null and the call is a no-op.
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    function onShortcut(e: Event) {
      const detail = (e as CustomEvent<ShortcutEventDetail>).detail;
      if (detail?.action !== 'enter-edit') return;
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      // Move the caret to the end so the user can keep typing — matches
      // the typical "start appending" mental model when pressing `e`.
      const end = ta.value.length;
      ta.setSelectionRange(end, end);
    }
    window.addEventListener(SHORTCUT_EVENT, onShortcut);
    return () => window.removeEventListener(SHORTCUT_EVENT, onShortcut);
  }, []);

  // While the editor has unsaved text, warn before the tab is closed so a
  // quick "type then close" doesn't silently lose the keystrokes inside the
  // debounce window. The handler is only registered while `dirty` is true.
  useEffect(() => {
    if (!dirty) return;
    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  function onChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const next = e.target.value;
    setValue(next);
    setDirty(true);
    debouncedSave(next);
  }

  function retry() {
    if (error == null) return;
    setError(null);
    debouncedSave(value);
  }

  // UC-03-01 — readOnly locks the preview tab to 'markdown'. We still
  // render the markdown view (since the textarea is replaced by a
  // rendered preview anyway), but the tab switcher must not be
  // available because there is nothing to "switch to" without a way to
  // edit the underlying notes — clicking Mindmap would render an
  // ephemeral tree from text the user can't modify, which is a
  // misleading affordance.
  const effectivePreviewMode = readOnly ? 'markdown' : previewMode;

  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{heading}</h2>
        {!readOnly && (
          <div className="flex items-center gap-2">
            {/*
              UC-03-04 — preview mode tab. Sits next to the show/hide
              toggle so the user can pick a view before/while the pane
              is open. `aria-pressed` per-button announces the active
              mode to screen readers; the surrounding wrapper is a
              simple inline-flex group (not role=tablist, since the
              underlying preview is one panel that swaps content).
            */}
            <div
              role="group"
              aria-label="预览模式"
              className="inline-flex rounded-md border bg-card p-0.5"
            >
              <button
                type="button"
                aria-pressed={previewMode === 'markdown'}
                aria-label="Markdown 预览"
                title="Markdown 预览"
                onClick={() => setPreviewMode('markdown')}
                className={
                  'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium focus:outline-none ' +
                  (previewMode === 'markdown'
                    ? 'bg-muted-foreground text-background'
                    : 'text-muted-foreground hover:text-foreground')
                }
              >
                <FileText className="h-3 w-3" />
                Markdown
              </button>
              <button
                type="button"
                aria-pressed={previewMode === 'mindmap'}
                aria-label="脑图预览"
                title="脑图预览"
                onClick={() => setPreviewMode('mindmap')}
                className={
                  'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium focus:outline-none ' +
                  (previewMode === 'mindmap'
                    ? 'bg-muted-foreground text-background'
                    : 'text-muted-foreground hover:text-foreground')
                }
              >
                <Network className="h-3 w-3" />
                脑图
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPreviewOpen((p) => !p)}
              className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs hover:bg-accent focus:outline-none"
              aria-pressed={previewOpen}
              aria-label={previewOpen ? '隐藏预览' : '显示预览'}
            >
              {previewOpen ? (
                <>
                  <EyeOff className="h-3 w-3" />
                  隐藏预览
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" />
                  显示预览
                </>
              )}
            </button>
          </div>
        )}
      </div>

      <div className={previewOpen && !readOnly ? 'mt-3 grid gap-4 lg:grid-cols-2' : 'mt-3'}>
        {readOnly ? (
          /*
           * M13-T1: when canEditRepoNotes=false we render the persisted
           * body as a one-column rendered preview instead of a textarea —
           * there's nothing to edit, and react-markdown gives the same
           * display the live editor would have.
           */
          <div className="min-h-[12rem] rounded-md border bg-muted/30 p-3 text-sm">
            {value.trim() ? (
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                className="whitespace-pre-wrap break-words text-sm leading-relaxed [&_a]:underline [&_code]:rounded [&_code]:bg-background [&_code]:px-1 [&_h1]:mb-2 [&_h1]:mt-3 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:text-sm [&_h3]:font-semibold [&_li]:ml-4 [&_li]:list-disc [&_p]:my-1.5 [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-background [&_pre]:p-2 [&_ul]:my-1.5"
              >
                {value}
              </ReactMarkdown>
            ) : (
              <p className="text-sm text-muted-foreground">暂无笔记内容。</p>
            )}
          </div>
        ) : (
        <textarea
          ref={textareaRef}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          aria-label="Markdown 笔记"
          spellCheck={false}
          className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none min-h-[12rem] resize-y font-mono"
        />
        )}

        {previewOpen && !readOnly && (
          effectivePreviewMode === 'markdown' ? (
            <div className="min-h-[12rem] rounded-md border bg-muted/30 p-3 text-sm">
              {value.trim() ? (
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  className="whitespace-pre-wrap break-words text-sm leading-relaxed [&_a]:underline [&_code]:rounded [&_code]:bg-background [&_code]:px-1 [&_h1]:mb-2 [&_h1]:mt-3 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:text-sm [&_h3]:font-semibold [&_li]:ml-4 [&_li]:list-disc [&_p]:my-1.5 [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-background [&_pre]:p-2 [&_ul]:my-1.5"
                >
                  {value}
                </ReactMarkdown>
              ) : (
                <p className="text-sm text-muted-foreground">暂无内容可预览。</p>
              )}
            </div>
          ) : (
            // UC-03-04 — Mindmap view. Empty notes show a hint instead
            // of an empty SVG (markmap renders nothing for whitespace
            // input, which looks like a bug).
            <div className="min-h-[12rem] rounded-md border bg-muted/30 p-3">
              {value.trim() ? (
                <NoteMindmap markdown={value} />
              ) : (
                <p className="text-sm text-muted-foreground">暂无内容可预览。</p>
              )}
            </div>
          )
        )}
      </div>

      {!readOnly && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {saving && (
            <span className="inline-flex items-center gap-1" role="status">
              <Loader2 className="h-3 w-3 animate-spin" />
              正在保存…
            </span>
          )}
          {!saving && !error && lastSavedAt && (
            <span role="status">已保存 {formatRelative(lastSavedAt)}</span>
          )}
          {!saving && !error && !lastSavedAt && value.trim() !== '' && (
            <span>已保存</span>
          )}
          {!saving && !error && !lastSavedAt && value.trim() === '' && (
            <span>尚未保存。</span>
          )}
          {error && (
            <span
              role="alert"
              className="inline-flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
            >
              保存失败：{error}
              {lastSavedAt && (
                <span className="text-[10px] opacity-70">
                  （上次保存于 {formatRelative(lastSavedAt)}）
                </span>
              )}
              <button
                type="button"
                onClick={retry}
                className="rounded border border-current px-1.5 py-0.5 text-[10px] font-medium hover:bg-red-100 focus:outline-none dark:hover:bg-red-900"
              >
                重试
              </button>
            </span>
          )}
        </div>
      )}
      {readOnly && (
        <p className="mt-2 text-xs text-muted-foreground">
          当前 config.uiVisibility.canEditRepoNotes = false，笔记以只读模式展示。
        </p>
      )}
    </section>
  );
}

/** Compact "刚刚" / "X 分钟前" formatter. */
function formatRelative(d: Date): string {
  const ms = Date.now() - d.getTime();
  if (ms < 5_000) return '刚刚';
  if (ms < 60_000) return `${Math.round(ms / 1000)} 秒前`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} 分钟前`;
  return `${Math.round(ms / 3_600_000)} 小时前`;
}
