import { describe, it, expect } from 'vitest';
import { computeRowWindow } from '../repo-list-table';

/**
 * IF-01-07 / UC-01-02 优化升级 — window virtualization math.
 *
 * jsdom can't measure layout, so the scroll→range calculation is extracted as
 * a pure function and tested here. rowHeight defaults to 36; these tests pin
 * the overscan, clamping, and first-row derivation.
 */
describe('computeRowWindow', () => {
  const base = { bodyTopDoc: 100, viewportH: 720, rowCount: 1000, rowHeight: 36, overscan: 8 };

  it('at the top of the list, start clamps to 0', () => {
    const { start, end } = computeRowWindow({ ...base, scrollY: 0 });
    expect(start).toBe(0);
    // ~20 rows visible (720/36) + 8 overscan, first≈-2 → end ≈ 26, clamped ≥1
    expect(end).toBeGreaterThan(0);
    expect(end).toBeLessThan(base.rowCount);
  });

  it('scrolled into the middle, returns a windowed range with overscan', () => {
    // scrollY places ~first row = (scrollY - bodyTop)/36
    const scrollY = 100 + 500 * 36; // first ≈ 500
    const { start, end } = computeRowWindow({ ...base, scrollY });
    expect(start).toBe(500 - 8); // 492
    expect(end).toBeGreaterThan(start);
    expect(end).toBeLessThanOrEqual(base.rowCount);
  });

  it('near the end, end clamps to rowCount', () => {
    const scrollY = 100 + 995 * 36; // first ≈ 995
    const { start, end } = computeRowWindow({ ...base, scrollY });
    expect(end).toBe(base.rowCount);
    expect(start).toBeLessThan(end);
  });

  it('guarantees at least one rendered row (end > start)', () => {
    const { start, end } = computeRowWindow({ ...base, scrollY: -99999, viewportH: 0 });
    expect(end).toBeGreaterThan(start);
  });
});
