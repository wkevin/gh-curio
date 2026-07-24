// @vitest-environment jsdom

/**
 * IF-21-01 / UC-18-01 + UC-09-01 优化升级 — component tests for
 * `AdminNavTabs`.
 *
 * Pins the contract:
 *   - Guest mode renders NOTHING (not "disabled", not aria-hidden
 *     placeholders — the whole subtree is gone).
 *   - Authed mode renders two tabs: 「审计日志 → /admin/audit」and
 *     「Settings → /admin/settings」, at the chrome level siblings
 *     of the regular 仓库 / 标签 / 看板 nav.
 *
 * The "render nothing for guests" contract is the load-bearing one
 * — if the tabs ever start rendering as a disabled affordance,
 * they leak the existence of admin functionality to anonymous
 * visitors. This test catches that regression directly.
 */
import { describe, it, expect } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

import { AdminNavTabs } from '@/components/admin-nav-tabs';

describe('AdminNavTabs (IF-21-01 + UC-09-01)', () => {
  afterEach(() => {
    cleanup();
  });

  it('guest mode: renders nothing', () => {
    const { container } = render(<AdminNavTabs isAdminAuthed={false} />);
    expect(container.innerHTML).toBe('');
  });

  it('authed mode: renders two links — /admin/audit + /admin/settings', () => {
    const { container } = render(<AdminNavTabs isAdminAuthed={true} />);
    const links = Array.from(container.querySelectorAll('a'));
    const hrefs = links.map((a) => a.getAttribute('href')).sort();
    expect(hrefs).toEqual(['/admin/audit', '/admin/settings']);
  });

  it('authed mode: tabs include the canonical labels (审计日志 / Settings)', () => {
    const { container } = render(<AdminNavTabs isAdminAuthed={true} />);
    const text = container.textContent ?? '';
    expect(text).toContain('审计日志');
    expect(text).toContain('Settings');
  });
});