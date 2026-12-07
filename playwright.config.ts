import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright config for the M10-T2 E2E core-flow tests.
 *
 * Lifecycle:
 *   1. `globalSetup` provisions a temp `CURIO_USER_DIR` and installs the
 *      scraper stub (`e2e/fixtures/scraper-stub.mjs` →
 *      `scripts/scraper/index.js`). The webServer inherits these via
 *      `process.env`.
 *   2. `webServer` boots its own `next dev` on a dedicated E2E port.
 *      Playwright waits for the URL to come up before tests run.
 *   3. `globalSetup`'s returned teardown function removes the scraper stub
 *      and the temp user root after every test file finishes.
 *
 * ## Why a dedicated port (3637) and never `reuseExistingServer`
 *
 * This config used to target 3636 (the `pnpm dev` port) with
 * `reuseExistingServer: !process.env.CI`. On a self-hosted box the
 * production container already publishes `127.0.0.1:3636`, so Playwright
 * silently reused *it*: the temp `CURIO_USER_DIR` from `globalSetup` was
 * never applied and the add → edit → delete → restore flow ran against
 * real user data. A dedicated port plus `reuseExistingServer: false`
 * makes that impossible — the suite always boots its own server with the
 * isolated env, and a stray listener on 3636 is simply irrelevant.
 * Override the port with `E2E_PORT` if 3637 collides with something.
 *
 * Single-worker (`workers: 1`): every test reuses the same user root, so
 * parallel runs would race on file writes. The core flow is short enough
 * that this isn't a real cost.
 */
const E2E_PORT = Number(process.env.E2E_PORT ?? 3637);
const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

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
    baseURL: E2E_BASE_URL,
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
    // `next dev` directly rather than `pnpm dev`: the script hardcodes
    // `-p 3636`, and the whole point is to stay off that port.
    command: `pnpm exec next dev -p ${E2E_PORT}`,
    url: E2E_BASE_URL,
    reuseExistingServer: false,
    timeout: 120_000,
    // Don't override env — Playwright defaults to inheriting `process.env`,
    // which `globalSetup` has populated with `CURIO_USER_DIR` and the LLM
    // disable flags by the time the webServer is spawned.
  },
});