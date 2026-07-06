import { describe, it, expect } from 'vitest';
import { friendlyActionError } from '../friendly-error';
import { PermissionDeniedError } from '../permissions';

/**
 * Tests for the client-side `friendlyActionError(e)` helper. The contract:
 * - Pure function — accepts `unknown`, returns a Chinese string.
 * - Recognized error patterns get a Chinese rewrite.
 * - Unrecognized errors fall through to the raw message (we never want to
 *   drop a thrown message on the floor — better to show English than blank).
 */
describe('friendlyActionError', () => {
  it('returns a sensible message for null/undefined', () => {
    expect(friendlyActionError(null)).toBe('未知错误');
    expect(friendlyActionError(undefined)).toBe('未知错误');
  });

  it('translates the "Invalid GitHub URL" throw', () => {
    expect(friendlyActionError(new Error('Invalid GitHub URL: foo bar'))).toMatch(
      /GitHub URL 格式无效/,
    );
    // Should NOT contain the raw English "Invalid GitHub URL".
    expect(friendlyActionError(new Error('Invalid GitHub URL: foo bar'))).not.toContain(
      'Invalid GitHub URL',
    );
  });

  it('translates the "Invalid slug" throw (capital and lower case)', () => {
    expect(friendlyActionError(new Error('Invalid slug: foo/bar'))).toMatch(
      /仓库标识格式无效/,
    );
    expect(friendlyActionError(new Error('invalid slug "x" (expected "owner/name")'))).toMatch(
      /仓库标识格式无效/,
    );
  });

  it('translates the "Repo not found" throw and preserves the slug', () => {
    expect(friendlyActionError(new Error('Repo not found: foo/bar'))).toBe(
      '仓库 foo/bar 不存在',
    );
  });

  it('translates network error throws to a generic network message', () => {
    const samples = [
      new Error('fetch failed'),
      Object.assign(new Error('something'), { code: 'ECONNRESET' }),
      Object.assign(new Error('something'), { code: 'ETIMEDOUT' }),
      Object.assign(new Error('something'), { code: 'ENOTFOUND' }),
      Object.assign(new Error('something'), { code: 'EAI_AGAIN' }),
      new Error('Network Error: getaddrinfo ENOTFOUND'),
    ];
    for (const e of samples) {
      expect(friendlyActionError(e)).toMatch(/网络异常/);
    }
  });

  it('falls through to the raw message for unrecognized errors', () => {
    expect(friendlyActionError(new Error('Boom'))).toBe('Boom');
    expect(friendlyActionError(new Error('  spaced out  '))).toBe('spaced out');
  });

  it('handles non-Error throwables (string, number, object)', () => {
    expect(friendlyActionError('just a string')).toBe('just a string');
    expect(friendlyActionError(42)).toBe('42');
    expect(friendlyActionError({ toString: () => 'fake' })).toBe('fake');
  });

  it('returns 未知错误 when the Error has an empty message', () => {
    expect(friendlyActionError(new Error(''))).toBe('未知错误');
  });

  it('translates M13-T1 PermissionDeniedError to a friendly zh message', async () => {
    // The action throws PermissionDeniedError; the client catches and
    // renders the friendly Chinese copy. Confirm we surface the
    // permission field name so the user can flip the right config key.
    const e = new PermissionDeniedError('canDeleteRepo');
    const msg = friendlyActionError(e);
    expect(msg).toMatch(/config\.uiVisibility/);
    expect(msg).toMatch(/canDeleteRepo/);
    // The raw English stack text ("权限不足：当前 config.uiVisibility…")
    // should NOT leak to the user — we own the copy.
    expect(msg).not.toContain('PermissionDeniedError');
  });
});