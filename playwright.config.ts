import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright config for the M10-T2 E2E core-flow tests.
 *
 * Lifecycle:
 *   1. `globalSetup` provisions a temp `CURIO_USER_DIR` and installs the
 *      scraper stub (`e2e/fixtures/scraper-stub.mjs` →
 *      `scripts/scraper/index.js`). The webServer inherits these via
 *      `process.env`.
 *   2. `webServer` boots `pnpm dev` (port 3636, matching the project's dev
 *      script). Playwright waits for the URL to come up before tests run.
 *   3. `globalSetup`'s returned teardown function removes the scraper stub
 *      and the temp user root after every test file finishes.
 *
 * Single-worker (`workers: 1`): every test reuses the same user root, so
 * parallel runs would race on file writes. The core flow is short enough
 * that this isn't a real cost.
 */
export default defineConfig({
  testDir: './e2e',
  // Tests cover the full add → edit → delete → restore path, which is
  // longer than the default 30s once Next.js dev compile + the debounce
  // windows are included.
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  // The `list` reporter is enough for CI; keep it lean.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',

  use: {
    baseURL: 'http://localhost:3636',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 30_000,
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  globalSetup: './e2e/global-setup.ts',

  webServer: {
    command: 'pnpm dev',
    url: 'http://localhost:3636',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // Don't override env — Playwright defaults to inheriting `process.env`,
    // which `globalSetup` has populated with `CURIO_USER_DIR` and the LLM
    // disable flags by the time the webServer is spawned.
  },
});