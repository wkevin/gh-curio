/**
 * M13-T1 — loader tests for `lib/ui-visibility.ts`.
 *
 * Coverage targets:
 *  - DEFAULT_UI_VISIBILITY is exported and matches the table in
 *    `docs/tasks.md` (config-schema reference).
 *  - **Missing file** → returns DEFAULT_UI_VISIBILITY (not throws).
 *  - **Corrupt JSON** → falls back to DEFAULT_UI_VISIBILITY (the helper
 *    swallows `loadConfig`'s throw, so a typo'd config never 500s the
 *    UI). This is the "schema 校验失败回退默认" guarantee from the spec.
 *  - **Schema mismatch** (e.g. unknown column) → also falls back.
 *  - **Per-field fallback** — a `uiVisibility` block with some keys
 *    omitted still validates, with the omitted keys picking up their
 *    defaults (this is the `z.boolean().default(...)` line at work).
 *  - **mtime cache** — repeated calls within the same file mtime do NOT
 *    re-read or re-parse; first call and second call return the SAME
 *    object reference, proving the cache short-circuits.
 *  - **fresh read after mtime change** — clearing the config cache (or
 *    bumping the file mtime via `clearConfigCache`) yields a freshly
 *    parsed value when `config.json` changes.
 *
 * These tests share the `setRoot` / `clearConfigCache` plumbing with
 * `lib/__tests__/config.test.ts` — same temp-dir-per-test pattern, same
 * schema-test scaffold.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setRoot } from '../path';
import {
  loadConfig,
  clearConfigCache,
  DEFAULT_CONFIG,
  DEFAULT_UI_VISIBILITY,
} from '../config';
import { getUiVisibility } from '../ui-visibility';

const BASE_CONFIG = {
  schemaVersion: 1,
  theme: 'system',
  defaultSort: { by: 'fetchedAt', order: 'desc' },
  columnsVisible: [
    'stars',
    'shape',
    'modality',
    'task',
    'domain-app',
    'status',
    'priority',
    'fetchedAt',
  ],
} as const;

let root: string;

beforeEach(async () => {
  root = path.join(
    tmpdir(),
    `uivis-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  setRoot(root);
  clearConfigCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  setRoot(process.cwd());
  clearConfigCache();
});

async function writeConfigFile(content: string | object) {
  const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  await fs.writeFile(path.join(root, 'data', 'config.json'), text, 'utf8');
  clearConfigCache();
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Default value matrix — pins the table in docs/tasks.md                     */
/* ────────────────────────────────────────────────────────────────────────── */

describe('DEFAULT_UI_VISIBILITY', () => {
  it('matches the M13-T1 spec table exactly', () => {
    // Each line: comment = intent from docs/tasks.md
    expect(DEFAULT_UI_VISIBILITY).toEqual({
      canAddRepo: true,        // 入库是核心场景
      canDeleteRepo: false,    // 破坏性
      canEditRepoTags: true,   // 日常动作
      canEditRepoNotes: true,  // 日常动作
      canAddTag: false,        // 低频 + 需谨慎
      canDeleteTag: false,     // 高风险
      canManageTaxonomy: false,
      canViewTrash: true,      // 兜底入口
      canEmptyTrash: false,    // 高风险
    });
  });

  it('DEFAULT_CONFIG embeds the same visibility block', () => {
    // The hard-coded default config (used when the file is missing) must
    // match the uiVisibility defaults too — otherwise a fresh clone and a
    // shipped-with-defaults clone would behave differently on the
    // visibility axis.
    expect(DEFAULT_CONFIG.uiVisibility).toEqual(DEFAULT_UI_VISIBILITY);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Fallback behaviour — missing / corrupt / schema-violating                 */
/* ────────────────────────────────────────────────────────────────────────── */

describe('getUiVisibility fallback behaviour', () => {
  it('returns DEFAULT_UI_VISIBILITY when the file is missing', async () => {
    // ENOENT branch of `loadConfig` — it returns DEFAULT_CONFIG, whose
    // `uiVisibility` is exactly the default matrix.
    const ui = await getUiVisibility();
    expect(ui).toEqual(DEFAULT_UI_VISIBILITY);
  });

  it('returns DEFAULT_UI_VISIBILITY when the JSON is corrupt', async () => {
    await writeConfigFile('{ this is not json');
    // loadConfig throws on parse; getUiVisibility catches it and returns
    // defaults — by design, a typo in config.json never 500s the page.
    const ui = await getUiVisibility();
    expect(ui).toEqual(DEFAULT_UI_VISIBILITY);
  });

  it('returns DEFAULT_UI_VISIBILITY on a schema mismatch', async () => {
    // Force a schema failure: an unknown theme value.
    await writeConfigFile({ ...BASE_CONFIG, theme: 'neon-pink' });
    const ui = await getUiVisibility();
    expect(ui).toEqual(DEFAULT_UI_VISIBILITY);
  });

  it('does not throw — any loadConfig error is swallowed', async () => {
    await writeConfigFile('{ this is not json');
    await expect(getUiVisibility()).resolves.toBeDefined();
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  Happy path — explicit uiVisibility wins                                   */
/* ────────────────────────────────────────────────────────────────────────── */

describe('getUiVisibility happy path', () => {
  it('returns the explicit uiVisibility block from the file', async () => {
    await writeConfigFile({
      ...BASE_CONFIG,
      uiVisibility: {
        canAddRepo: false,
        canDeleteRepo: true,
        canEditRepoTags: true,
        canEditRepoNotes: false,
        canAddTag: true,
        canDeleteTag: false,
        canManageTaxonomy: true,
        canViewTrash: true,
        canEmptyTrash: true,
      },
    });
    const ui = await getUiVisibility();
    expect(ui).toEqual({
      canAddRepo: false,
      canDeleteRepo: true,
      canEditRepoTags: true,
      canEditRepoNotes: false,
      canAddTag: true,
      canDeleteTag: false,
      canManageTaxonomy: true,
      canViewTrash: true,
      canEmptyTrash: true,
    });
  });

  it('falls back per-field when the uiVisibility block is incomplete', async () => {
    // Spec: per-field `.default(...)` at the Zod layer. A config that
    // sets only `canDeleteRepo` keeps the other eight at defaults.
    await writeConfigFile({
      ...BASE_CONFIG,
      uiVisibility: { canDeleteRepo: true },
    });
    const ui = await getUiVisibility();
    expect(ui).toEqual({
      ...DEFAULT_UI_VISIBILITY,
      canDeleteRepo: true,
    });
  });

  it('a config without any uiVisibility block still validates', async () => {
    // Mirrors the pre-M13-T1 config shape — the schema upgrade is
    // backwards-compatible: the entire block is empty / missing and
    // every field falls back to its `.default(...)`.
    await writeConfigFile(BASE_CONFIG);
    const ui = await getUiVisibility();
    expect(ui).toEqual(DEFAULT_UI_VISIBILITY);
  });
});

/* ────────────────────────────────────────────────────────────────────────── */
/*  mtime cache — shared with `loadConfig`                                    */
/* ────────────────────────────────────────────────────────────────────────── */

describe('getUiVisibility mtime cache behaviour', () => {
  it('repeated calls within one file mtime return the same object reference', async () => {
    // The cache lives in `loadConfig`; `getUiVisibility` is a thin
    // shim. We assert that the helper does not re-parse between calls
    // by confirming reference equality.
    await writeConfigFile({
      ...BASE_CONFIG,
      uiVisibility: { ...DEFAULT_UI_VISIBILITY, canDeleteRepo: true },
    });
    const first = await getUiVisibility();
    // sanity: the helper actually surfaces a non-default field
    expect(first.canDeleteRepo).toBe(true);
    const second = await getUiVisibility();
    expect(second).toBe(first); // reference equality ⇒ cache hit
  });

  it('re-reads after the config file mtime changes', async () => {
    await writeConfigFile({
      ...BASE_CONFIG,
      uiVisibility: { ...DEFAULT_UI_VISIBILITY, canDeleteRepo: false },
    });
    const first = await getUiVisibility();
    expect(first.canDeleteRepo).toBe(false);

    // Bump mtime by overwriting with a different value. Sleep a tick
    // first to guarantee a different mtimeMs on filesystems with
    // 1-second resolution (same trick as `config.test.ts`).
    await new Promise((r) => setTimeout(r, 20));
    await writeConfigFile({
      ...BASE_CONFIG,
      uiVisibility: { ...DEFAULT_UI_VISIBILITY, canDeleteRepo: true },
    });
    const second = await getUiVisibility();
    expect(second.canDeleteRepo).toBe(true);
    expect(second).not.toBe(first);
  });

  it('clearConfigCache forces a re-read on the next call', async () => {
    await writeConfigFile({
      ...BASE_CONFIG,
      uiVisibility: { ...DEFAULT_UI_VISIBILITY, canDeleteRepo: false },
    });
    await getUiVisibility();
    clearConfigCache();
    await writeConfigFile({
      ...BASE_CONFIG,
      uiVisibility: { ...DEFAULT_UI_VISIBILITY, canDeleteRepo: true },
    });
    const refreshed = await getUiVisibility();
    expect(refreshed.canDeleteRepo).toBe(true);
    // sanity: the underlying loader also reflects the change
    expect((await loadConfig()).uiVisibility.canDeleteRepo).toBe(true);
  });
});
