/**
 * Trailing-edge debounce, split into a pure-JS helper (`createDebouncedTrailing`)
 * and a thin React wrapper (`useDebouncedCallback`).
 *
 * Trailing-edge semantics: every `call(...)` resets the timer; the underlying
 * function fires exactly once, `delay` ms after the LAST call. Multiple rapid
 * invocations coalesce into one fire carrying the most-recent arguments.
 *
 * The pure helper is testable without React. The hook layers React lifecycle
 * (latest-fn ref + unmount cleanup) on top.
 *
 * NOTE: this file deliberately does NOT include the `'use client'` directive so
 * the unit test can import `createDebouncedTrailing` directly in a Node env.
 */

import { useCallback, useEffect, useRef } from 'react';

/* ────────────────────────────────────────────────────────────────────────── */
/*  Constants                                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

export const NOTES_DEBOUNCE_MS = 800;
export const TAGS_DEBOUNCE_MS = 300;

/* ────────────────────────────────────────────────────────────────────────── */
/*  Pure JS helper (testable)                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

export interface DebouncedTrailing<TArgs extends unknown[]> {
  /** Trigger / re-arm the timer with these arguments. */
  call: (...args: TArgs) => void;
  /** Cancel any pending fire. Safe to call when no timer is armed. */
  cancel: () => void;
}

/**
 * Build a trailing-edge debounced wrapper around `fn`.
 *
 * The returned `call` forwards all arguments to `fn`; only the final call's
 * arguments are used. `cancel` clears any pending timer without firing.
 */
export function createDebouncedTrailing<TArgs extends unknown[]>(
  fn: (...args: TArgs) => unknown,
  delay: number,
): DebouncedTrailing<TArgs> {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancel = (): void => {
    if (timer != null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const call = (...args: TArgs): void => {
    if (timer != null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      // Swallow thrown / rejected results — debounce callers don't want a
      // crash inside the timer to take the whole page down. They handle their
      // own errors via the async `fn` they pass in.
      try {
        void fn(...args);
      } catch {
        /* ignore */
      }
    }, delay);
  };

  return { call, cancel };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  React hook                                                                */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * React-flavoured trailing-edge debounce.
 *
 * - `fn` and `delay` are read through refs so the returned callback's identity
 *   stays stable across re-renders. Callers can pass inline arrows / changing
 *   props without causing their consumer to re-render.
 * - On unmount, any pending fire is cancelled — no "state update on unmounted
 *   component" warning, no late save attempt on a torn-down editor.
 */
export function useDebouncedCallback<TArgs extends unknown[]>(
  fn: (...args: TArgs) => unknown,
  delay: number,
): (...args: TArgs) => void {
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const delayRef = useRef(delay);
  delayRef.current = delay;

  const debouncerRef = useRef<DebouncedTrailing<TArgs> | null>(null);
  if (debouncerRef.current == null) {
    debouncerRef.current = createDebouncedTrailing<TArgs>(
      (...args) => fnRef.current(...args),
      delayRef.current,
    );
  }

  // Cancel any pending fire on unmount.
  useEffect(() => {
    return () => {
      debouncerRef.current?.cancel();
    };
  }, []);

  return useCallback((...args: TArgs) => {
    debouncerRef.current?.call(...args);
  }, []);
}