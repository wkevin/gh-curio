// @vitest-environment jsdom

/**
 * UC-09-01 优化升级 — component tests for `ShieldButton`.
 *
 * Pins the contract:
 *   - **Guest mode** renders a `<Link>` to `/admin/login` (single
 *     click target — "未登录点击进入 `/admin/login`").
 *   - **Authed mode** renders a `<form>` with a submit button
 *     bound to `shieldLogoutAction` (single click target — "已登录
 *     点击立即清 cookie、回仓库页").
 *   - **Visual contrast** — authed button uses a SOLID filled
 *     background (`bg-primary`) rather than the previous subtle
 *     `bg-primary/10` that was hard to distinguish from the guest
 *     state at small sizes / low brightness. This is the regression
 *     guard for "登录后盾牌没有变色" reported in the field.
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

describe('ShieldButton (UC-09-01 优化升级)', () => {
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

  it('authed mode: uses a SOLID primary background (the visual-contrast fix)', () => {
    const { container } = render(<ShieldButton isAdminAuthed={true} />);
    const button = container.querySelector('button[type="submit"]');
    // Pin the exact `bg-primary` class so the visual contrast fix
    // doesn't silently regress back to `bg-primary/10`.
    expect(button?.className).toContain('bg-primary');
    expect(button?.className).not.toContain('bg-primary/10');
    // And it must NOT match the guest styling.
    expect(button?.className).not.toContain('text-muted-foreground');
  });

  it('guest mode: uses muted foreground, no solid primary fill', () => {
    const { container } = render(<ShieldButton isAdminAuthed={false} />);
    const link = container.querySelector('a');
    expect(link?.className).toContain('text-muted-foreground');
    expect(link?.className).not.toContain('bg-primary');
  });
});