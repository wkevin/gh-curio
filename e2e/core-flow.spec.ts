import { test, expect, type Page } from '@playwright/test';

/**
 * M10-T2 — E2E coverage of the core user flow:
 *
 *   添加 repo → 编辑笔记 → 编辑 tag → 跳转 → 删除 → 恢复
 *
 * Why a single test instead of seven small ones:
 *   The whole point of E2E is to exercise the user's full path through the
 *   app. Splitting this into separate specs would force each one to re-seed
 *   the user root (slow, since `pnpm dev` is amortized) and lose the value
 *   of seeing the actions chain together. The internal `test.step()` calls
 *   still give a clear pass/fail per phase when something breaks.
 *
 * Test environment:
 *   - `e2e/global-setup.ts` provisions a fresh `CURIO_USER_DIR` and copies
 *     `e2e/fixtures/scraper-stub.mjs` to `scripts/scraper/index.js`, so the
 *     add-repo step doesn't hit real GitHub and doesn't need a token.
 *   - LLM is disabled via env (`CURIO_LLM_ENABLED=false`); the add-repo
 *     form falls through to a "no tags to apply" state and we drive past
 *     it by clicking the page's `返回` link.
 *
 * Timeouts are generous (90 s on the test, 10 s on each expect) because
 * `pnpm dev` does on-demand compilation of every route we touch.
 */

const TEST_SLUG = 'e2e-test/sample';

/** Always-accept the next native confirm() prompt the page opens. */
function acceptNextConfirm(page: Page): void {
  page.once('dialog', (dialog) => {
    void dialog.accept();
  });
}

test.describe('Core user flow (M10-T2)', () => {
  test('add → edit notes → edit tag → navigate → delete → restore', async ({ page }) => {
    await test.step('add repo', async () => {
      await page.goto('/repos/new');
      await expect(page.getByRole('heading', { name: '添加 repo' })).toBeVisible();

      await page.locator('#url').fill(TEST_SLUG);
      await page.getByRole('button', { name: /导入并建议 tag/ }).click();

      // Wait for the form to confirm the import succeeded. The heading
      // "已导入 <slug>" appears once the Server Action returns. We DON'T
      // wait for the detail page — the add-repo form has no auto-redirect
      // when LLM is disabled (no tag picker to interact with), so the
      // next step is a manual click on the page's `返回` link.
      await expect(page.getByText(`已导入 ${TEST_SLUG}`)).toBeVisible({ timeout: 30_000 });
    });

    await test.step('navigate to detail page via home', async () => {
      // The header layout has a `返回` link from /repos/new back to /.
      await page.getByRole('link', { name: '返回' }).click();
      await expect(page).toHaveURL(/\/$/);

      // The just-added repo should show up on the home page (server-rendered
      // list, revalidated by the addRepoAction).
      const card = page.locator(`a[href="/repos/${TEST_SLUG}"]`).first();
      await expect(card).toBeVisible({ timeout: 15_000 });
      await card.click();

      await expect(page).toHaveURL(new RegExp(`/repos/${TEST_SLUG.replace('/', '\\/')}$`));
      // The detail body has the slug in the page chrome even before Suspense
      // resolves (M4-T5); the title h1 inside the body fills in once data
      // streams in. Either is acceptable — wait for the body title.
      await expect(page.getByRole('heading', { name: TEST_SLUG })).toBeVisible({ timeout: 30_000 });
    });

    await test.step('edit notes (debounced auto-save)', async () => {
      const noteTextarea = page.getByLabel('Markdown 笔记');
      await expect(noteTextarea).toBeVisible();
      const noteBody = '# E2E note\n\nThis was written by Playwright.';
      await noteTextarea.fill(noteBody);

      // NoteEditor debounces 800 ms (`NOTES_DEBOUNCE_MS`), then writes via
      // Server Action. We wait for the "Saved" / "已保存 Xs ago" indicator
      // to flip, which happens once the action resolves.
      await expect(page.getByText(/已保存/)).toBeVisible({ timeout: 10_000 });
    });

    await test.step('edit tags (add one)', async () => {
      // The "Add tags" section renders one button per addable taxonomy tag,
      // with an aria-label like "为该仓库添加 <slug> 标签". Pick the first
      // visible one — whichever taxonomy tag appears first is fine; the
      // assertion only checks that a chip lands in the current-tags section.
      const addable = page.locator('button[aria-label^="为该仓库添加"]');
      await expect(addable.first()).toBeVisible({ timeout: 10_000 });
      const labelText = await addable.first().getAttribute('aria-label');
      await addable.first().click();

      // TagEditor debounces 300 ms (`TAGS_DEBOUNCE_MS`) and the action calls
      // `router.refresh()` on success — wait for the URL-chrome slug h1
      // (rendered by the body, which re-fetches) to come back into view,
      // then for the chip to appear in the "current tags" region.
      await expect(page.getByText('正在保存…').or(page.getByText(/已保存/))).toBeVisible({
        timeout: 5_000,
      });

      // The current-tags section's chip uses the same `<TagChip>` component
      // and the remove button's aria-label includes the slug, e.g.
      // "从该仓库移除 lib 标签". Match the part of the label we captured.
      if (labelText) {
        const slugMatch = labelText.match(/添加\s+(\S+)\s+标签/);
        const slug = slugMatch?.[1];
        if (slug) {
          await expect(
            page.locator(`button[aria-label*="从该仓库移除 ${slug}"]`).first(),
          ).toBeVisible({ timeout: 10_000 });
        }
      }
    });

    await test.step('delete repo (soft → trash)', async () => {
      acceptNextConfirm(page);
      await page.getByRole('button', { name: '删除' }).click();

      // The button calls `deleteRepoAction({ hard: false })` and then
      // `router.push('/')` on success — wait for the home page to come back.
      await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });

      // And the repo should no longer appear in the live list.
      await expect(page.locator(`a[href="/repos/${TEST_SLUG}"]`)).toHaveCount(0);
    });

    await test.step('restore repo from trash', async () => {
      await page.goto('/trash');
      await expect(page.getByRole('heading', { name: '回收站' })).toBeVisible();

      // TrashRow renders the slug in a <code>; the title is the repo's
      // `title` field. Match the slug since it's stable.
      await expect(page.getByText(TEST_SLUG, { exact: true })).toBeVisible({ timeout: 10_000 });

      acceptNextConfirm(page);
      await page.getByRole('button', { name: '恢复' }).first().click();

      // `restoreRepoAction` calls `router.refresh()` — wait for the empty
      // state to appear, confirming the row was removed.
      await expect(page.getByRole('heading', { name: '回收站为空' })).toBeVisible({
        timeout: 15_000,
      });
    });

    await test.step('repo is back on the home page', async () => {
      await page.goto('/');
      await expect(page.locator(`a[href="/repos/${TEST_SLUG}"]`).first()).toBeVisible({
        timeout: 15_000,
      });
    });
  });
});