// @vitest-environment jsdom

/**
 * Component tests for `OnboardingBanner` (M8-T5).
 *
 * Pins down the four behaviours that are easy to break in a refactor:
 *
 *   1. First visit (no localStorage key) → banner is visible with all 3
 *      steps and a working close button.
 *   2. After a previous dismissal (`localStorage[KEY] === '1'`) → banner
 *      returns null on mount. No flash of onboarding for returning users.
 *   3. Clicking the dismiss button writes `'1'` to localStorage AND
 *      removes the banner from the DOM.
 *   4. `localStorage` exceptions (private mode / quota) must not crash
 *      either the read path or the write path — the banner should still
 *      render and dismiss, just losing persistence across reloads.
 *
 * Note on `render()` semantics: @testing-library/react flushes effects
 * inside `act()`, so by the time `render()` returns the mount-effect has
 * already transitioned `status` from `'loading'` to `'visible'` (or
 * `'dismissed'` when the localStorage flag is set). The tests assert
 * against that post-mount state.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { OnboardingBanner, ONBOARDING_STORAGE_KEY } from '../onboarding-banner';

describe('OnboardingBanner (M8-T5)', () => {
  beforeEach(() => {
    // Start each test from a known clean slate so prior tests don't leak
    // dismissal state across the suite.
    try {
      window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
    } catch {
      // jsdom shouldn't throw here, but mirror the component's defensive
      // posture so we don't get test-setup crashes.
    }
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('first visit (no localStorage flag): renders the 3 steps and a dismiss button', () => {
    const { getByRole, getAllByRole } = render(<OnboardingBanner />);

    // Region labelled "Onboarding 引导" is the page-level wrapper.
    expect(getByRole('region', { name: 'Onboarding 引导' })).toBeTruthy();

    // Each step gets its own heading; we expect 3 steps.
    const stepHeadings = getAllByRole('heading', { level: 3 });
    expect(stepHeadings).toHaveLength(3);

    // Steps 2 and 3 carry navigation CTAs (step 1 is a config step with
    // no nav target). Two <a> elements inside the banner.
    const links = getAllByRole('link');
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(links.map((a) => a.getAttribute('href'))).toEqual(
      expect.arrayContaining(['/repos/new', '/tags']),
    );

    // Close button.
    expect(getByRole('button', { name: '关闭引导' })).toBeTruthy();
  });

  it('previously dismissed (localStorage flag set): renders nothing on mount', () => {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');

    const { queryByRole } = render(<OnboardingBanner />);

    // The region shouldn't exist at all — early return, no skeleton.
    expect(queryByRole('region', { name: 'Onboarding 引导' })).toBeNull();
  });

  it('clicking dismiss: writes the flag AND removes the banner', () => {
    expect(window.localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBeNull();

    const { getByRole, queryByRole } = render(<OnboardingBanner />);
    const closeBtn = getByRole('button', { name: '关闭引导' });

    act(() => {
      fireEvent.click(closeBtn);
    });

    // Persistence written.
    expect(window.localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBe('1');
    // Banner unmounted.
    expect(queryByRole('region', { name: 'Onboarding 引导' })).toBeNull();
  });

  it('localStorage read throwing: still renders the banner (fail-open)', () => {
    // Simulate Safari private mode / disabled storage.
    const getItem = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('access denied');
      });

    const { getByRole, queryByRole } = render(<OnboardingBanner />);

    // Better to show onboarding to someone who can't persist than to
    // silently hide it from a first-time user.
    expect(getByRole('region', { name: 'Onboarding 引导' })).toBeTruthy();
    expect(queryByRole('button', { name: '关闭引导' })).toBeTruthy();

    getItem.mockRestore();
  });

  it('localStorage write throwing: dismiss still removes the banner', () => {
    // Reading works, but writing throws — e.g. quota-exceeded.
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('quota exceeded');
      });

    const { getByRole, queryByRole } = render(<OnboardingBanner />);

    act(() => {
      fireEvent.click(getByRole('button', { name: '关闭引导' }));
    });

    // Visual dismiss succeeded even though persistence failed.
    expect(queryByRole('region', { name: 'Onboarding 引导' })).toBeNull();
    expect(setItem).toHaveBeenCalledWith(ONBOARDING_STORAGE_KEY, '1');

    setItem.mockRestore();
  });
});