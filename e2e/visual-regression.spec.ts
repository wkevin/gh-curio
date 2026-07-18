import { test, expect } from '@playwright/test';

/**
 * IF-09-05 — visual regression smoke test.
 *
 * Six pages with stable layout get snapshotted. On the first run Playwright
 * generates the baseline (it lives in `e2e/snapshots/`). On subsequent runs
 * `toHaveScreenshot()` compares with the stored baseline and fails on any
 * pixel-level regression. The `maxDiffPixelRatio: 0.01` allows ~1% of the
 * viewport to differ (handles font hinting on different runners).
 *
 * Why a smoke set and not every route:
 *   Snapshotting every route is the goal long-term, but the cost is
 *   real — every new component needs its baseline updated. We start with
 *   the six canonical surfaces (home cards, home table, detail, admin,
 *   settings, compare) and let PRs grow the set as new pages land.
 *
 * To refresh baselines after an intentional visual change:
 *   `pnpm exec playwright test e2e/visual-regression.spec.ts --update-snapshots`
 */

const SHOTS = [
  { name: 'home-card', path: '/' },
  { name: 'home-list', path: '/?view=list' },
  { name: 'admin', path: '/admin' },
  { name: 'settings', path: '/settings' },
  { name: 'tags', path: '/tags' },
  { name: 'compare', path: '/compare?slug=foo/bar&slug=baz/qux' },
];

test.describe('Visual regression (IF-09-05)', () => {
  for (const shot of SHOTS) {
    test(`${shot.name} matches the baseline`, async ({ page }) => {
      const res = await page.goto(shot.path);
      // Empty pages (compare, detail, repo-less admin) legitimately 200 or 404;
      // we don't fail on the status — the snapshot covers the render either way.
      expect(res, `navigating to ${shot.path} returned no response`).not.toBeNull();
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveScreenshot(`${shot.name}.png`, {
        fullPage: true,
        maxDiffPixelRatio: 0.01,
      });
    });
  }
});