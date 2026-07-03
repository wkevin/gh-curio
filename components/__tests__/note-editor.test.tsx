// @vitest-environment jsdom

/**
 * Regression tests for M5-T3 — "Saving…" status getting stuck on.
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
    expect(getByText('Saved')).toBeTruthy();
    expect(queryByText('Not saved yet.')).toBeNull();
  });

  it('shows "Not saved yet." when initial value is empty', () => {
    // Companion to the case above — pins the inverse branch so a future
    // refactor doesn't accidentally flip the conditional.
    const { getByText, queryByText } = render(
      <NoteEditor initialValue="" save={async () => {}} />,
    );
    expect(getByText('Not saved yet.')).toBeTruthy();
    expect(queryByText('Saved')).toBeNull();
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
    const textareas = getAllByLabelText('Markdown notes') as HTMLTextAreaElement[];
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
    expect(queryAllByText('Saving…').length).toBeGreaterThan(0);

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
    expect(queryAllByText('Saving…')).toHaveLength(0);

    // And the "Saved" status (relative time or plain "Saved") should now
    // be visible, confirming setLastSavedAt ran too. We use the
    // synchronous queryByText because the test runs under fake timers and
    // `findByText` polls via real setTimeout, which never fires.
    expect(queryAllByText(/Saved/).length).toBeGreaterThan(0);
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

    const textareas = getAllByLabelText('Markdown notes') as HTMLTextAreaElement[];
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

    expect(queryAllByText('Saving…')).toHaveLength(0);
    expect(queryAllByText(/Failed to save: disk full/).length).toBeGreaterThan(0);
  });
});