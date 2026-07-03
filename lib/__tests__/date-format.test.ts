// Pin the timezone before importing the SUT so `Intl` resolves against
// UTC regardless of the host machine's local TZ (e.g. CI runners often
// default to UTC, devs in CN see Asia/Shanghai). The whole point of these
// helpers is locale determinism — TZ is part of that contract.
process.env.TZ = 'UTC';

import { describe, it, expect } from 'vitest';
import {
  formatLocalDate,
  formatLocalDateTime,
  formatLocalTime,
} from '../date-format';

/**
 * The helpers all funnel into `Intl.DateTimeFormat('zh-CN', …)`, so the
 * assertions below pin the exact ICU output for a known ISO instant.
 * If Node upgrades ICU data and the separator or zero-padding changes,
 * these tests will catch it and force a deliberate update.
 */
describe('formatLocalDate', () => {
  it('renders a zh-CN date with zero-padded year/month/day', () => {
    expect(formatLocalDate('2024-01-15T10:30:45Z')).toBe('2024/01/15');
  });

  it('handles single-digit months and days by zero-padding', () => {
    expect(formatLocalDate('2024-03-05T00:00:00Z')).toBe('2024/03/05');
  });

  it('does not shift the calendar day across timezones', () => {
    // 23:30 UTC on Jan 15 is 07:30 +08 on Jan 16; the date formatter must
    // stay on the user's local day, not the UTC day. With TZ=UTC pinned
    // above, the local day IS the UTC day, so this also doubles as a
    // smoke test for the TZ pin.
    expect(formatLocalDate('2024-01-15T23:30:00Z')).toBe('2024/01/15');
  });

  it('returns the empty string for empty / null / undefined input', () => {
    expect(formatLocalDate('')).toBe('');
    expect(formatLocalDate(null)).toBe('');
    expect(formatLocalDate(undefined)).toBe('');
  });

  it('returns the empty string for malformed input', () => {
    expect(formatLocalDate('not-a-date')).toBe('');
    expect(formatLocalDate('2024-13-99')).toBe('');
  });

  it('accepts numeric millis (e.g. fs timestamps like trash trashedAt)', () => {
    expect(formatLocalDate(Date.UTC(2024, 0, 15, 10, 30, 45))).toBe('2024/01/15');
  });

  it('accepts a Date instance', () => {
    expect(formatLocalDate(new Date('2024-01-15T10:30:45Z'))).toBe('2024/01/15');
  });
});

describe('formatLocalDateTime', () => {
  it('renders a zh-CN date + 24-hour time, zero-padded', () => {
    expect(formatLocalDateTime('2024-01-15T10:30:45Z')).toBe('2024/01/15 10:30:45');
  });

  it('keeps 24-hour clock even after noon / midnight', () => {
    expect(formatLocalDateTime('2024-01-15T00:00:00Z')).toBe('2024/01/15 00:00:00');
    expect(formatLocalDateTime('2024-01-15T23:59:59Z')).toBe('2024/01/15 23:59:59');
  });

  it('returns the empty string for empty / null / undefined input', () => {
    expect(formatLocalDateTime('')).toBe('');
    expect(formatLocalDateTime(null)).toBe('');
    expect(formatLocalDateTime(undefined)).toBe('');
  });

  it('returns the empty string for malformed input', () => {
    expect(formatLocalDateTime('garbage')).toBe('');
  });

  it('accepts numeric millis', () => {
    expect(formatLocalDateTime(Date.UTC(2024, 0, 15, 10, 30, 45))).toBe('2024/01/15 10:30:45');
  });
});

describe('formatLocalTime', () => {
  it('renders a zh-CN 24-hour time, zero-padded', () => {
    expect(formatLocalTime('2024-01-15T10:30:45Z')).toBe('10:30:45');
  });

  it('does not introduce AM/PM markers (zh-CN locale uses 24-hour)', () => {
    const out = formatLocalTime('2024-01-15T15:00:00Z');
    expect(out).toBe('15:00:00');
    expect(out).not.toMatch(/AM|PM|上午|下午/i);
  });

  it('returns the empty string for empty / null / undefined input', () => {
    expect(formatLocalTime('')).toBe('');
    expect(formatLocalTime(null)).toBe('');
    expect(formatLocalTime(undefined)).toBe('');
  });

  it('returns the empty string for malformed input', () => {
    expect(formatLocalTime('garbage')).toBe('');
  });

  it('accepts numeric millis', () => {
    expect(formatLocalTime(Date.UTC(2024, 0, 15, 10, 30, 45))).toBe('10:30:45');
  });
});