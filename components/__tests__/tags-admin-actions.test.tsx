// @vitest-environment jsdom

/**
 * IF-21-01 / UC-16-01 优化升级 — component tests for
 * `TagsAdminActions`.
 *
 * Pins the contract:
 *   - Guest mode renders NOTHING (same rationale as AdminNavTabs —
 *     admin-only actions must not leak their existence).
 *   - Authed mode renders the `tag 体检 / orphan 标签` link to
 *     `/admin/tags/reconcile`.
 *   - The reconcile link is NOT also rendered in the global nav
 *     (the `AdminNavTabs` test guards this from the other side).
 *
 * Together with `admin-nav-tabs.test.tsx`, this is the regression
 * guard for the UC-16-01 优化升级 "管理导航拆页后将 tag 体检入口
 * 归位标签页" — the link moves out of the admin home page into the
 * tags page, and only there, behind admin auth.
 */
import { describe, it, expect } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

import { TagsAdminActions } from '@/components/tags-admin-actions';
import { AdminNavTabs } from '@/components/admin-nav-tabs';

describe('TagsAdminActions (UC-16-01 优化升级)', () => {
  afterEach(() => {
    cleanup();
  });

  it('guest mode: renders nothing', () => {
    const { container } = render(<TagsAdminActions isAdminAuthed={false} />);
    expect(container.innerHTML).toBe('');
  });

  it('authed mode: renders the reconcile link to /admin/tags/reconcile', () => {
    const { container } = render(<TagsAdminActions isAdminAuthed={true} />);
    const links = Array.from(container.querySelectorAll('a'));
    const hrefs = links.map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/admin/tags/reconcile');
    // Visual hint — the button carries a recognizable label so the
    // user can find the orphan-cleanup entry without reading the
    // route URL.
    expect(container.textContent).toContain('tag 体检');
  });

  it('reconcile link lives ONLY on /tags, NOT in the global admin nav', () => {
    // Sanity check from the other direction: the global nav tabs
    // should not include the reconcile route. If this ever changes,
    // the spec violation is loud.
    const { container } = render(<AdminNavTabs isAdminAuthed={true} />);
    const hrefs = Array.from(container.querySelectorAll('a')).map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs).not.toContain('/admin/tags/reconcile');
  });
});