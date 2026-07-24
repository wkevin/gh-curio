/**
 * IF-22-03 — unit tests for `lib/export-deliver.ts`.
 *
 * Coverage:
 *   - `appendExportTime` — each format gets a tail line with the
 *     ISO timestamp; line-break conventions follow the format
 *     (LF for md / txt, CRLF for csv).
 *   - `buildExportFilename` — `gh-curio-repos-YYYY-MM-DD.{ext}` from
 *     the LOCAL date (not UTC), zero-padded month / day.
 *   - `formatIsoUtc` — strict ISO 8601 with `Z` suffix; pinned via
 *     a fixed Date to avoid TZ flakes.
 *
 * The browser-API wrappers (`copyToClipboard`, `downloadText`) are
 * intentionally thin and only tested via a smoke check that
 * `typeof` reports them as functions — full coverage lives in the
 * e2e suite (Playwright) where the actual navigator.clipboard /
 * Blob / anchor click paths can run for real.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  appendExportTime,
  buildExportFilename,
  copyToClipboard,
  downloadText,
} from '../export-deliver';

describe('appendExportTime', () => {
  // Fixed timestamp: 2026-07-24T12:34:56Z. Avoid `Date.now()` in
  // assertions — TZ-dependent when used with local-time helpers,
  // and the test should pin the contract not the wall clock.
  const fixed = new Date('2026-07-24T12:34:56Z');

  it('appends a blockquote tail line in md', () => {
    const out = appendExportTime('| A | B |', 'md', fixed);
    expect(out).toBe('| A | B |\n\n> 导出时间: 2026-07-24T12:34:56Z');
  });

  it('appends a quoted single-column row in csv with CRLF', () => {
    const out = appendExportTime('"A","B"', 'csv', fixed);
    expect(out).toBe('"A","B"\r\n"导出时间: 2026-07-24T12:34:56Z"');
  });

  it('appends a bare tail line in txt', () => {
    const out = appendExportTime('A  B', 'txt', fixed);
    expect(out).toBe('A  B\n> 导出时间: 2026-07-24T12:34:56Z');
  });

  it('uses UTC (Z suffix) regardless of local TZ', () => {
    // Set TZ to a wildly different zone — the output must still
    // be 12:34:56Z because formatIsoUtc uses UTC fields.
    const prevTz = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      const out = appendExportTime('x', 'txt', fixed);
      expect(out).toContain('2026-07-24T12:34:56Z');
    } finally {
      if (prevTz === undefined) delete process.env.TZ;
      else process.env.TZ = prevTz;
    }
  });
});

describe('buildExportFilename', () => {
  it('uses local date with zero-padded month / day', () => {
    // 2026-01-05 local. We pin to local by constructing a Date
    // whose UTC fields match the LOCAL fields we'd expect (this
    // works regardless of test runner TZ as long as the local
    // date isn't on the day boundary).
    const fixed = new Date(2026, 0, 5, 12, 0, 0); // local 2026-01-05
    expect(buildExportFilename('md', fixed)).toBe('gh-curio-repos-2026-01-05.md');
    expect(buildExportFilename('csv', fixed)).toBe('gh-curio-repos-2026-01-05.csv');
    expect(buildExportFilename('txt', fixed)).toBe('gh-curio-repos-2026-01-05.txt');
  });

  it('zero-pads single-digit months and days', () => {
    const fixed = new Date(2026, 8, 9, 12, 0, 0); // Sep 9
    expect(buildExportFilename('md', fixed)).toBe('gh-curio-repos-2026-09-09.md');
  });
});

describe('browser delivery wrappers (smoke)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('copyToClipboard is exported as a function', () => {
    expect(typeof copyToClipboard).toBe('function');
  });

  it('downloadText is exported as a function', () => {
    expect(typeof downloadText).toBe('function');
  });

  it('copyToClipboard returns unsupported when navigator.clipboard is missing', async () => {
    // Save and clear the global navigator.clipboard. vitest's
    // jsdom env does provide a partial navigator — we override
    // `clipboard` to undefined.
    const original = (globalThis as { navigator?: Navigator }).navigator?.clipboard;
    try {
      Object.defineProperty(globalThis, 'navigator', {
        value: { ...((globalThis as { navigator?: Navigator }).navigator ?? {}), clipboard: undefined },
        configurable: true,
      });
      const result = await copyToClipboard('hello');
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe('unsupported');
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        value: { ...((globalThis as { navigator?: Navigator }).navigator ?? {}), clipboard: original },
        configurable: true,
      });
    }
  });

  it('downloadText returns unsupported when document is missing', () => {
    const originalDocument = (globalThis as { document?: Document }).document;
    try {
      Object.defineProperty(globalThis, 'document', { value: undefined, configurable: true });
      const result = downloadText('hello', 'x.md', 'md');
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe('unsupported');
    } finally {
      Object.defineProperty(globalThis, 'document', {
        value: originalDocument,
        configurable: true,
      });
    }
  });
});