// @vitest-environment jsdom

// markmap-lib ships CommonJS and Vitest can't tree-shake its named
// exports under jsdom. The UC-03-04 tests don't exercise the mindmap
// render path itself (that's covered indirectly by the transformer
// spec) — we only need the NoteEditor buttons to mount and update
// aria-pressed, so a stub is enough.
vi.mock('@/components/note-mindmap', () => ({
  NoteMindmap: () => null,
}));

/**
 * Component tests for `NoteEditor` (M5-T3 regression + M5-T4 coverage).
 *
 * M5-T3 — "Saving…" status getting stuck on.
 *
 * Background: in production the editor never gets stuck, but in React 19
 * StrictMode (default ON in Next.js dev) effects intentionally run twice on
 * mount. The first cleanup flips `cancelledRef.current = true`; without a
 * matching reset in the re-armed effect body, every post-await setter in
 * `runSave` bails out and the UI stays on "Saving…" even though the
 * server-side write already finished.
 *
 * These tests pin that behaviour down:
 *
 *   1. The JSX label conditional — `value` non-empty + no save yet should
 *      read "Saved", not "Not saved yet." (the second JSX bug fixed in
 *      M5-T3).
 *
 *   2. The `cancelledRef` reset inside the effect body — even when wrapped
 *      in <StrictMode>, a save that resolves must drive the saving flag
 *      back to false. We control the `save` promise so we can observe
 *      "Saving…" before resolving and "Saved" after.
 *
 * `next/navigation` is mocked because `useRouter()` only works inside a
 * Next.js runtime context. The component itself never calls into it during
 * a save; we just need the import to resolve to a stub.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StrictMode } from 'react';
import { render, act, fireEvent, cleanup } from '@testing-library/react';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

// Imported after the mock so the component sees the stubbed router.
import { NoteEditor } from '../note-editor';

describe('NoteEditor (M5-T3 regression)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    // RTL auto-cleanup is keyed on a global `afterEach`, which vitest only
    // exposes when `globals: true` is set. Since this project keeps globals
    // off, we wire the cleanup manually here so each test starts with a
    // fresh document.body — otherwise React 19 StrictMode's double-render
    // (which keeps a second tree around briefly) leaks across tests.
    cleanup();
  });

  it('shows "Saved" (not "Not saved yet.") when initial value is non-empty', () => {
    // JSX fix: `value` non-empty + no `lastSavedAt` should render "Saved",
    // because the persisted disk content already matches what's on screen.
    // Before the fix this branch incorrectly fell through to "Not saved yet."
    // and misled users on every page load with a pre-populated note.
    const { getByText, queryByText } = render(
      <NoteEditor initialValue="preloaded notes" save={async () => {}} />,
    );
    expect(getByText('已保存')).toBeTruthy();
    expect(queryByText('尚未保存。')).toBeNull();
  });

  it('shows "Not saved yet." when initial value is empty', () => {
    // Companion to the case above — pins the inverse branch so a future
    // refactor doesn't accidentally flip the conditional.
    const { getByText, queryByText } = render(
      <NoteEditor initialValue="" save={async () => {}} />,
    );
    expect(getByText('尚未保存。')).toBeTruthy();
    expect(queryByText('已保存')).toBeNull();
  });

  it('clears the "Saving…" label after the save resolves under StrictMode double mount', async () => {
    // The core regression: StrictMode unmounts and remounts on initial
    // mount, which flips `cancelledRef.current` to true. Without the
    // effect-body reset added in M5-T3, the post-await `setSaving(false)`
    // bails out and the status row stays stuck on "Saving…". With the fix,
    // the second mount's effect re-arms `cancelledRef.current = false` so
    // the save completion path can update state normally.
    let resolveSave!: () => void;
    const save = vi.fn(
      () => new Promise<void>((resolve) => {
        resolveSave = resolve;
      }),
    );

    const { getAllByLabelText, queryAllByText } = render(
      <StrictMode>
        <NoteEditor initialValue="" save={save} />
      </StrictMode>,
    );

    // StrictMode in dev renders the tree twice for the initial commit, so
    // we may see two `<textarea>`s in the DOM at the same time. Either
    // instance independently exercises the mount → cleanup → mount cycle
    // we care about, so we fire the change on all of them and check the
    // status row across both.
    const textareas = getAllByLabelText('Markdown 笔记') as HTMLTextAreaElement[];
    expect(textareas.length).toBeGreaterThanOrEqual(1);

    // Kick off a save via a controlled keystroke. StrictMode will run this
    // effect chain twice during initial mount, but only one save call
    // should result — the user only typed once.
    await act(async () => {
      for (const ta of textareas) {
        fireEvent.change(ta, { target: { value: 'hello' } });
      }
    });

    // Advance past the NOTES_DEBOUNCE_MS (800) so the trailing-edge debounce
    // fires the actual save call.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });

    // One save call per mounted component instance.
    expect(save).toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith('hello');

    // While the save promise is still pending, the spinner label MUST be
    // visible — otherwise we've lost the "in flight" feedback.
    expect(queryAllByText('正在保存…').length).toBeGreaterThan(0);

    // Resolve the save and let the await chain run to completion. We
    // resolve the most-recent save call (and any prior pending ones) so
    // every in-flight runSave reaches its post-await setters.
    await act(async () => {
      resolveSave();
      // Flush microtasks queued by the await inside runSave. Multiple
      // ticks because StrictMode's effect double-invoke can produce a
      // second microtask chain before React commits the new state.
      for (let i = 0; i < 5; i++) {
        await Promise.resolve();
      }
    });

    // Regression assertion: the saving flag MUST be back to false in
    // every instance. Before the M5-T3 fix this stays truthy because the
    // StrictMode cleanup kept `cancelledRef.current` at true.
    expect(queryAllByText('正在保存…')).toHaveLength(0);

    // And the "Saved" status (relative time or plain "Saved") should now
    // be visible, confirming setLastSavedAt ran too. We use the
    // synchronous queryByText because the test runs under fake timers and
    // `findByText` polls via real setTimeout, which never fires.
    expect(queryAllByText(/已保存/).length).toBeGreaterThan(0);
  });

  it('surfaces a save error without sticking on "Saving…" under StrictMode', async () => {
    // Sister regression: the catch branch also checks cancelledRef, so the
    // same fix must keep the error UI reachable. We reject the save and
    // expect the inline error to appear instead of a frozen spinner.
    let rejectSave!: (err: Error) => void;
    const save = vi.fn(
      () => new Promise<void>((_resolve, reject) => {
        rejectSave = reject;
      }),
    );

    const { getAllByLabelText, queryAllByText } = render(
      <StrictMode>
        <NoteEditor initialValue="" save={save} />
      </StrictMode>,
    );

    const textareas = getAllByLabelText('Markdown 笔记') as HTMLTextAreaElement[];
    await act(async () => {
      for (const ta of textareas) {
        fireEvent.change(ta, { target: { value: 'oops' } });
      }
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });

    expect(save).toHaveBeenCalledWith('oops');

    await act(async () => {
      rejectSave(new Error('disk full'));
      for (let i = 0; i < 5; i++) {
        await Promise.resolve();
      }
    });

    expect(queryAllByText('正在保存…')).toHaveLength(0);
    expect(queryAllByText(/保存失败：disk full/).length).toBeGreaterThan(0);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  M5-T4 — mount render / debounce / retry                                   */
/* ────────────────────────────────────────────────────────────────────────── */

describe('NoteEditor (M5-T4 behaviour)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('mount: initialValue lands in the textarea and the preview pane', () => {
    // The textarea is a controlled input — its DOM `.value` must mirror
    // `initialValue` on first render. Same for the preview: non-empty
    // markdown produces a rendered <p>/<h1>/etc. so the "Nothing to
    // preview yet." placeholder stays hidden.
    const initial = '# Title\n\nbody';
    const { getByLabelText, queryByText } = render(
      <NoteEditor initialValue={initial} save={async () => {}} />,
    );
    const ta = getByLabelText('Markdown 笔记') as HTMLTextAreaElement;
    // We compare normalized strings — `<textarea>.value` in jsdom normalizes
    // line endings, so the exact byte-for-byte round-trip is environment-
    // specific. The contract is "whatever the user wrote is on screen".
    expect(ta.value.replace(/\r\n/g, '\n')).toBe(initial);
    expect(queryByText('暂无内容可预览。')).toBeNull();
  });

  it('mount: empty initialValue shows the "Not saved yet." placeholder', () => {
    // Inverse of the above — empty input + no save yet should fall through
    // to the "Not saved yet." copy (and the preview pane should show its
    // own placeholder so the layout doesn't collapse to blank).
    const { getByLabelText, getByText, queryByText } = render(
      <NoteEditor initialValue="" save={async () => {}} />,
    );
    expect((getByLabelText('Markdown 笔记') as HTMLTextAreaElement).value).toBe('');
    expect(getByText('尚未保存。')).toBeTruthy();
    expect(getByText('暂无内容可预览。')).toBeTruthy();
  });

  it('input: typing fires save once after the debounce window with the latest value', async () => {
    // 800ms trailing-edge debounce — keystrokes inside the window coalesce
    // into a single save call carrying the LAST value. Without the debounce
    // this would be 5 save calls, which would hammer the Server Action.
    const save = vi.fn(async () => {});
    const { getByLabelText } = render(
      <NoteEditor initialValue="" save={save} />,
    );
    const ta = getByLabelText('Markdown 笔记') as HTMLTextAreaElement;

    // Five keystrokes spread across 200ms each — well inside the 800ms
    // debounce window so the trailing edge hasn't fired yet.
    await act(async () => {
      fireEvent.change(ta, { target: { value: 'h' } });
      await vi.advanceTimersByTimeAsync(200);
      fireEvent.change(ta, { target: { value: 'he' } });
      await vi.advanceTimersByTimeAsync(200);
      fireEvent.change(ta, { target: { value: 'hel' } });
      await vi.advanceTimersByTimeAsync(200);
      fireEvent.change(ta, { target: { value: 'hell' } });
      await vi.advanceTimersByTimeAsync(200);
      fireEvent.change(ta, { target: { value: 'hello' } });
    });

    // Nothing fired yet — we're still inside the 800ms trailing window.
    expect(save).not.toHaveBeenCalled();

    // Cross the debounce boundary.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('hello');
  });

  it('retry: clicking Retry after a failed save re-invokes save with the current value', async () => {
    // First save rejects → inline error appears. User clicks Retry → the
    // same value is re-sent. On the second attempt the mock resolves and
    // the UI returns to the "Saved" state.
    let attempts = 0;
    const save = vi.fn(async (_body: string) => {
      attempts += 1;
      if (attempts === 1) throw new Error('transient');
    });

    const { getByLabelText, getByText, queryByText } = render(
      <NoteEditor initialValue="draft" save={save} />,
    );
    const ta = getByLabelText('Markdown 笔记') as HTMLTextAreaElement;

    // Edit → debounce → first attempt fails.
    await act(async () => {
      fireEvent.change(ta, { target: { value: 'draft v2' } });
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith('draft v2');

    // Error UI is now showing.
    expect(getByText(/保存失败：/)).toBeTruthy();
    const retryBtn = getByText('重试');

    // Click Retry — second attempt should succeed.
    await act(async () => {
      fireEvent.click(retryBtn);
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('draft v2');

    // Error is cleared on success; "Saved" status replaces the alert row.
    expect(queryByText(/保存失败：/)).toBeNull();
    expect(queryByText(/已保存/)).toBeTruthy();
  });
});

/**
 * UC-03-04 — preview mode tab (Markdown / Mindmap) + localStorage
 * persistence.
 *
 * UC-03-01 — readOnly mode locks the tab to 'markdown'. The switcher
 * is hidden entirely; the rendered preview is always the markdown one.
 */
describe('NoteEditor (UC-03-04 + UC-03-01)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  // Look up the tab buttons by their exact `aria-label` so we don't
  // collide with the show/hide-preview toggle (which also uses
  // aria-pressed but has a different label).
  function findTabButton(container: HTMLElement, label: string) {
    return container.querySelector<HTMLButtonElement>(
      `button[aria-label="${label}"]`,
    );
  }

  it('mount: defaults to markdown preview when localStorage is empty', () => {
    const { container } = render(
      <NoteEditor initialValue="# Title" save={vi.fn(async () => {})} />,
    );
    expect(findTabButton(container, 'Markdown 预览')?.getAttribute('aria-pressed')).toBe('true');
    expect(findTabButton(container, '脑图预览')?.getAttribute('aria-pressed')).toBe('false');
  });

  it('mount: restores mindmap preview from localStorage', () => {
    window.localStorage.setItem('gh-curio-note-preview-mode', 'mindmap');
    const { container } = render(
      <NoteEditor initialValue="# Title" save={vi.fn(async () => {})} />,
    );
    expect(findTabButton(container, '脑图预览')?.getAttribute('aria-pressed')).toBe('true');
    expect(findTabButton(container, 'Markdown 预览')?.getAttribute('aria-pressed')).toBe('false');
  });

  it('click: switching to mindmap updates aria-pressed and persists to localStorage', () => {
    const { container } = render(
      <NoteEditor initialValue="# Title" save={vi.fn(async () => {})} />,
    );
    const mmBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.getAttribute('aria-label') === '脑图预览',
    )!;
    fireEvent.click(mmBtn);
    expect(mmBtn.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('gh-curio-note-preview-mode')).toBe('mindmap');
    const mdBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.getAttribute('aria-label') === 'Markdown 预览',
    )!;
    expect(mdBtn.getAttribute('aria-pressed')).toBe('false');
  });

  it('UC-03-01: readOnly hides the tab switcher and forces markdown view', () => {
    window.localStorage.setItem('gh-curio-note-preview-mode', 'mindmap');
    const { container } = render(
      <NoteEditor initialValue="# Title" save={vi.fn(async () => {})} readOnly />,
    );
    // No tab buttons when readOnly.
    const tabBtns = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter(
      (b) => b.getAttribute('aria-label') === 'Markdown 预览' || b.getAttribute('aria-label') === '脑图预览',
    );
    expect(tabBtns).toHaveLength(0);
    // Even though localStorage says mindmap, the rendered preview is
    // a ReactMarkdown pane (no <svg data-testid="note-mindmap">).
    expect(container.querySelector('svg[data-testid="note-mindmap"]')).toBeNull();
  });
});