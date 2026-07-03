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
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useDebouncedCallback, NOTES_DEBOUNCE_MS } from '@/lib/debounce';
import { friendlyActionError } from '@/lib/friendly-error';

export interface NoteEditorProps {
  initialValue: string;
  /** Async save function; receives the full body. Throw to signal failure. */
  save: (body: string) => Promise<void>;
  placeholder?: string;
  /** Label for the card header (e.g. "Notes" or "Tag note"). Default: "Notes". */
  heading?: string;
}

export function NoteEditor({
  initialValue,
  save,
  placeholder = 'Write your notes in Markdown…',
  heading = 'Notes',
}: NoteEditorProps) {
  const router = useRouter();
  const [value, setValue] = useState(initialValue);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [previewOpen, setPreviewOpen] = useState(true);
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

  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{heading}</h2>
        <button
          type="button"
          onClick={() => setPreviewOpen((p) => !p)}
          className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs hover:bg-accent focus:outline-none"
          aria-pressed={previewOpen}
          aria-label={previewOpen ? 'Hide preview' : 'Show preview'}
        >
          {previewOpen ? (
            <>
              <EyeOff className="h-3 w-3" />
              Hide preview
            </>
          ) : (
            <>
              <Eye className="h-3 w-3" />
              Show preview
            </>
          )}
        </button>
      </div>

      <div className={previewOpen ? 'mt-3 grid gap-4 lg:grid-cols-2' : 'mt-3'}>
        <textarea
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          aria-label="Markdown notes"
          spellCheck={false}
          className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none min-h-[12rem] resize-y font-mono"
        />

        {previewOpen && (
          <div className="min-h-[12rem] rounded-md border bg-muted/30 p-3 text-sm">
            {value.trim() ? (
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                className="whitespace-pre-wrap break-words text-sm leading-relaxed [&_a]:underline [&_code]:rounded [&_code]:bg-background [&_code]:px-1 [&_h1]:mb-2 [&_h1]:mt-3 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:text-sm [&_h3]:font-semibold [&_li]:ml-4 [&_li]:list-disc [&_p]:my-1.5 [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-background [&_pre]:p-2 [&_ul]:my-1.5"
              >
                {value}
              </ReactMarkdown>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
            )}
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {saving && (
          <span className="inline-flex items-center gap-1" role="status">
            <Loader2 className="h-3 w-3 animate-spin" />
            Saving…
          </span>
        )}
        {!saving && !error && lastSavedAt && (
          <span role="status">Saved {formatRelative(lastSavedAt)}</span>
        )}
        {!saving && !error && !lastSavedAt && value.trim() !== '' && (
          <span>Saved</span>
        )}
        {!saving && !error && !lastSavedAt && value.trim() === '' && (
          <span>Not saved yet.</span>
        )}
        {error && (
          <span
            role="alert"
            className="inline-flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          >
            Failed to save: {error}
            {lastSavedAt && (
              <span className="text-[10px] opacity-70">
                (last saved {formatRelative(lastSavedAt)})
              </span>
            )}
            <button
              type="button"
              onClick={retry}
              className="rounded border border-current px-1.5 py-0.5 text-[10px] font-medium hover:bg-red-100 focus:outline-none dark:hover:bg-red-900"
            >
              Retry
            </button>
          </span>
        )}
      </div>
    </section>
  );
}

/** Compact "Xs ago" / "Xm ago" formatter. */
function formatRelative(d: Date): string {
  const ms = Date.now() - d.getTime();
  if (ms < 5_000) return 'just now';
  if (ms < 60_000) return `${Math.round(ms / 1000)}s ago`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m ago`;
  return `${Math.round(ms / 3_600_000)}h ago`;
}
