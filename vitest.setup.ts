/**
 * Global test isolation guard.
 *
 * `lib/path.ts` resolves `USER_ROOT` **once at module load** as
 * `process.env.CURIO_USER_DIR ?? ~/.gh-curio`. A test file that exercises a
 * write path without first calling `setRoot()` / `setUserRoot()` therefore
 * writes to the developer's real knowledge base — and on a self-hosted box
 * where `~/.gh-curio` is the directory bind-mounted into the production
 * container, that means a `pnpm test` run appends test fixtures straight
 * into the live audit log (this is how `[addRepo] facebook/react` ended up
 * in the deployed `/feed.xml`).
 *
 * This setup file runs before every test file's imports, so pointing
 * `CURIO_USER_DIR` at a throwaway temp dir here makes "forgot to isolate"
 * harmless by default. Individual tests are still free to call
 * `setRoot()` / `setUserRoot()` with their own tmpdirs; this only changes
 * the fallback.
 *
 * We deliberately override `CURIO_USER_DIR` even when the developer has it
 * set in their shell or `.env`: the suite must never touch real user data,
 * whatever the ambient environment says.
 */
import { afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const guardRoot = mkdtempSync(join(tmpdir(), 'gh-curio-vitest-'));

process.env.CURIO_USER_DIR = guardRoot;

afterAll(() => {
  rmSync(guardRoot, { recursive: true, force: true });
});
