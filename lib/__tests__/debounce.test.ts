import { describe, it, expect, vi } from 'vitest';
import { createDebouncedTrailing } from '../debounce';

/**
 * Pure-Node tests for the trailing-edge debounce helper. We exercise
 * `createDebouncedTrailing` directly so we don't need a React renderer.
 */
describe('createDebouncedTrailing', () => {
  it('fires exactly once `delay` ms after the last call', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = createDebouncedTrailing(fn, 500);

    debounced.call('a');
    vi.advanceTimersByTime(499);
    expect(fn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('a');
    vi.useRealTimers();
  });

  it('coalesces rapid calls into a single fire', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = createDebouncedTrailing(fn, 500);

    debounced.call(1);
    vi.advanceTimersByTime(100);
    debounced.call(2);
    vi.advanceTimersByTime(100);
    debounced.call(3);
    vi.advanceTimersByTime(100);
    debounced.call(4);
    vi.advanceTimersByTime(100);
    debounced.call(5);
    expect(fn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('forwards the most-recent arguments to `fn`', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = createDebouncedTrailing(fn, 100);

    debounced.call('first', 1);
    vi.advanceTimersByTime(50);
    debounced.call('second', 2);
    vi.advanceTimersByTime(50);
    debounced.call('third', 3);
    vi.advanceTimersByTime(100);

    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('third', 3);
    vi.useRealTimers();
  });

  it('fires twice when bursts are separated by > delay ms', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = createDebouncedTrailing(fn, 200);

    debounced.call('a');
    vi.advanceTimersByTime(200);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenLastCalledWith('a');

    debounced.call('b');
    vi.advanceTimersByTime(200);
    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn).toHaveBeenLastCalledWith('b');
    vi.useRealTimers();
  });

  it('cancel() prevents a pending fire', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = createDebouncedTrailing(fn, 200);

    debounced.call('a');
    vi.advanceTimersByTime(100);
    debounced.cancel();
    vi.advanceTimersByTime(500);
    expect(fn).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('cancel() is a no-op when no timer is pending', () => {
    const debounced = createDebouncedTrailing(() => {}, 200);
    expect(() => debounced.cancel()).not.toThrow();
    expect(() => debounced.cancel()).not.toThrow();
  });

  it('does not crash when fn returns a rejected promise', async () => {
    vi.useFakeTimers();
    const fn = vi.fn(() => Promise.reject(new Error('boom')));
    const debounced = createDebouncedTrailing<[string]>(fn, 100);

    debounced.call('a');
    // Allow queued microtasks to drain — promise rejection happens synchronously
    // after the timer fires, and we just need to confirm the debounce machinery
    // keeps working.
    await vi.runAllTimersAsync();
    expect(fn).toHaveBeenCalledTimes(1);

    // A subsequent call should still schedule a fresh timer cleanly.
    debounced.call('b');
    await vi.runAllTimersAsync();
    expect(fn).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('fires on the next tick when delay is 0', async () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = createDebouncedTrailing(fn, 0);

    debounced.call('a');
    expect(fn).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('a');
    vi.useRealTimers();
  });
});