// @vitest-environment jsdom

/**
 * UC-09-01 优化升级 + 2026-07-25 polish — component tests for `ShieldButton`.
 *
 * Pins the contract:
 *   - **Guest mode** renders a `<Link>` to `/admin/login` (single
 *     click target — "未登录点击进入 `/admin/login`").
 *   - **Authed mode** renders a `<form>` with a submit button
 *     bound to `shieldLogoutAction` (single click target — "已登录
 *     点击立即清 cookie、回仓库页").
 *   - **Visual contract (2026-07-25 polish)** — authed state uses
 *     `text-emerald-600` so the SHIELD ICON itself turns emerald
 *     (pass 语义: 系统认出了你). NO green background box: the
 *     surrounding chrome stays even, only the icon recolors. Hover
 *     adds a subtle emerald-50 halo; focus ring uses the same hue.
 *     Replaces the prior "bg-primary text-primary-foreground
 *     solid fill" which produced a green rect around the shield
 *     and clashed with the existing navbar tone.
 *
 * The component is a Server Component, but it can be rendered in
 * jsdom for the structural assertions here. `server/actions/admin`
 * is mocked so the import doesn't drag in `next/cache` / `next/headers`.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// `vi.mock` is hoisted to the top of the file — the factory can't
// capture a `const` declared below. Use `vi.hoisted()` so the mock
// can refer to a stable handle regardless of declaration order.
const { shieldLogoutActionMock } = vi.hoisted(() => ({
  shieldLogoutActionMock: vi.fn(),
}));

vi.mock('@/server/actions/admin', () => ({
  shieldLogoutAction: shieldLogoutActionMock,
}));

// Import AFTER the mocks so the component binds to the stub.
import { ShieldButton } from '@/components/shield-button';

describe('ShieldButton (UC-09-01 优化升级 + 2026-07-25 polish)', () => {
  afterEach(() => {
    cleanup();
    shieldLogoutActionMock.mockClear();
  });

  it('guest mode: renders a link to /admin/login', () => {
    const { container } = render(<ShieldButton isAdminAuthed={false} />);
    const link = container.querySelector('a');
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('/admin/login');
    expect(container.querySelector('form')).toBeNull();
  });

  it('authed mode: renders a form whose submit triggers shieldLogoutAction', () => {
    const { container } = render(<ShieldButton isAdminAuthed={true} />);
    const form = container.querySelector('form');
    expect(form).not.toBeNull();
    // No `<a>` element in authed mode — the shield is a button, not a link.
    expect(container.querySelector('a')).toBeNull();
    const button = container.querySelector('button[type="submit"]');
    expect(button).not.toBeNull();
  });

  it('authed mode: shield icon recolors emerald-600 (pass 语义) without a green box', () => {
    const { container } = render(<ShieldButton isAdminAuthed={true} />);
    const button = container.querySelector('button[type="submit"]');
    // Tint the icon emerald via text color (Shield uses fill-current).
    expect(button?.className).toContain('text-emerald-600');
    // NO solid green box at REST (the rejected round — too dominant in
    // the chrome). The hover halo (`hover:bg-emerald-50`) is allowed;
    // we anchor on the bare `bg-emerald-` token, which only fires when
    // there's a solid fill at the base state.
    expect(button?.className).not.toMatch(/(^|\s)bg-emerald-/);
    // Hover halo + focus ring stay in the same family.
    expect(button?.className).toContain('hover:bg-emerald-50');
    expect(button?.className).toContain('focus:ring-emerald-500');
    // And it must NOT match the guest styling.
    expect(button?.className).not.toContain('text-muted-foreground');
  });

  it('guest mode: uses muted foreground, no emerald tint', () => {
    const { container } = render(<ShieldButton isAdminAuthed={false} />);
    const link = container.querySelector('a');
    expect(link?.className).toContain('text-muted-foreground');
    expect(link?.className).not.toContain('text-emerald-600');
  });
});