/**
 * Playwright global setup.
 *
 * Runs ONCE before any test file. Two side effects:
 *
 *   1. Provision a fresh `CURIO_USER_DIR` so the test never touches the
 *      developer's real `~/.gh-curio` data. We do this by setting
 *      `process.env.CURIO_USER_DIR` before the webServer starts; Playwright
 *      spawns the webServer with the inherited environment.
 *
 *   2. Copy `e2e/fixtures/scraper-stub.mjs` to `scripts/scraper/index.js`,
 *      which is where `lib/scraper.ts` looks for the custom scraper. Without
 *      this, the E2E "add repo" flow would hit real GitHub and depend on
 *      network access / rate-limit headroom. The stub returns deterministic
 *      `RepoMeta` JSON for any input.
 *
 * Teardown reverses both: deletes the scraper stub and the temp user root.
 * We export a function (Playwright calls it after all tests complete) so
 * cleanup runs even if a test crashes mid-run.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';

// Resolved from `process.cwd()` (the project root the Playwright CLI is
// invoked from) rather than `import.meta.url`: `package.json` has no
// `"type": "module"`, so Playwright transpiles this file to CJS and
// `import.meta` is a SyntaxError there — globalSetup failed to load at all
// and the whole E2E suite aborted before running a single test.
const SCRAPER_STUB_PATH = resolve(process.cwd(), 'e2e/fixtures/scraper-stub.mjs');
const SCRAPER_TARGET_PATH = resolve(process.cwd(), 'scripts/scraper/index.js');

export default async function globalSetup(): Promise<() => Promise<void>> {
  // 1. Temp user root. Lives in the OS tmpdir so a stale dir from a prior
  //    crash gets reclaimed by the OS rather than piling up under the repo.
  const userRoot = mkdtempSync(join(tmpdir(), 'gh-curio-e2e-'));
  process.env.CURIO_USER_DIR = userRoot;

  // 2. Install the scraper stub. Skip silently if it's already there
  //    (e.g. the developer left one in place from a previous run).
  if (!existsSync(SCRAPER_TARGET_PATH)) {
    // `scripts/scraper/` isn't in the repo — it only ever holds this stub —
    // and `copyFileSync` doesn't create parent dirs, so make it first.
    mkdirSync(dirname(SCRAPER_TARGET_PATH), { recursive: true });
    copyFileSync(SCRAPER_STUB_PATH, SCRAPER_TARGET_PATH);
  }

  // 3. LLM disabled so the add-repo flow doesn't try to call Anthropic.
  //    The scraper stub returns canned README text, so the LLM step would
  //    be a wasted network call (and CI doesn't have a key).
  process.env.CURIO_LLM_ENABLED = 'false';
  process.env.NEXT_PUBLIC_LLM_ENABLED = 'false';

  return async (): Promise<void> => {
    if (existsSync(SCRAPER_TARGET_PATH)) {
      rmSync(SCRAPER_TARGET_PATH);
    }
    rmSync(userRoot, { recursive: true, force: true });
  };
}