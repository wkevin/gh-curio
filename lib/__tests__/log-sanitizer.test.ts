import { describe, it, expect } from 'vitest';
import { sanitize, sanitizeRecord, sanitizeForLog } from '../log-sanitizer';

/**
 * Pure-Node tests for the log sanitizer. We DO NOT assert exact token strings
 * in the redacted output (we never want a real-looking secret in source) — we
 * assert on:
 *   1. The original secret value MUST NOT appear in the output.
 *   2. The output MUST contain a redacted sentinel.
 *   3. The surrounding "shape" of the string is preserved where possible.
 */

const TOKEN_SENTINEL = '[REDACTED:TOKEN]';
const HEADER_SENTINEL = '[REDACTED:HEADER]';

describe('sanitize — provider-prefixed tokens', () => {
  it('redacts a classic GitHub PAT (ghp_)', () => {
    const out = sanitize('Authorization: Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(out).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    // The Authorization header form is matched first and the value is dropped.
    expect(out).toContain(HEADER_SENTINEL);
  });

  it('redacts a bare ghp_ token in body text', () => {
    const out = sanitize('failed login with token ghp_abcdefghijklmnopqrstuvwxyz0123456789 ok');
    expect(out).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(out).toContain(TOKEN_SENTINEL);
    // The surrounding words stay readable.
    expect(out).toContain('failed login with token');
    expect(out).toContain('ok');
  });

  it('redacts all GitHub PAT prefixes', () => {
    const prefixes = ['ghp_', 'gho_', 'ghs_', 'ghu_', 'ghr_'];
    for (const prefix of prefixes) {
      const token = prefix + 'A'.repeat(36);
      const out = sanitize(`token=${token}`);
      expect(out, `prefix ${prefix} should be redacted`).not.toContain(token);
      expect(out).toContain(TOKEN_SENTINEL);
    }
  });

  it('redacts a fine-grained GitHub PAT (github_pat_)', () => {
    const token =
      'github_pat_11ABCDEFGHI_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ0123456789abc';
    const out = sanitize(`config has ${token} somewhere`);
    expect(out).not.toContain(token);
    expect(out).toContain(TOKEN_SENTINEL);
  });

  it('redacts an OpenAI-style sk- key', () => {
    const token = 'sk-proj-' + 'a'.repeat(48);
    const out = sanitize(`openai key: ${token}`);
    expect(out).not.toContain(token);
    expect(out).toContain(TOKEN_SENTINEL);
  });

  it('redacts an Anthropic-style sk-ant- key', () => {
    const token = 'sk-ant-' + 'a'.repeat(48);
    const out = sanitize(`anthropic: ${token}`);
    expect(out).not.toContain(token);
    expect(out).toContain(TOKEN_SENTINEL);
  });

  it('redacts a plain sk- key (no provider prefix)', () => {
    const token = 'sk-' + 'a'.repeat(48);
    const out = sanitize(`key: ${token}`);
    expect(out).not.toContain(token);
    expect(out).toContain(TOKEN_SENTINEL);
  });

  it('does NOT redact short sk-prefixed strings (< 20 chars body)', () => {
    // Avoid false positives on simple things like `sk-test`.
    const out = sanitize('short: sk-abcdef');
    expect(out).toBe('short: sk-abcdef');
  });
});

describe('sanitize — Authorization headers', () => {
  it('redacts `Authorization: Bearer <token>` (colon form)', () => {
    const out = sanitize('Request failed: Authorization: Bearer ghp_xxx... oh no');
    // We don't need to verify the token value is gone (Authorization header
    // matching always wins) — just that the header value is masked.
    expect(out).not.toMatch(/Bearer\s+ghp_/);
    // The sentinel appears; surrounding text stays readable.
    expect(out).toContain(HEADER_SENTINEL);
    expect(out).toContain('Request failed');
  });

  it('redacts `Authorization=<token>` (equals form, case-insensitive)', () => {
    const out = sanitize('headers={authorization=foo123456789}');
    expect(out).not.toContain('foo123456789');
    expect(out).toMatch(/authorization\s*=\s*\[REDACTED:HEADER\]/);
  });

  it('preserves the separator (`:` vs `=`) in the redacted output', () => {
    expect(sanitize('Authorization: tokenabc123')).toMatch(/Authorization:\s*\[REDACTED:HEADER\]/);
    expect(sanitize('Authorization=tokenabc123')).toMatch(/Authorization=\[REDACTED:HEADER\]/);
  });

  it('masks a standalone Bearer token in body text', () => {
    const out = sanitize('look here: Bearer xyz123abc456def789');
    expect(out).not.toContain('xyz123abc456def789');
    expect(out).toMatch(/Bearer\s+\[REDACTED:TOKEN\]/);
  });
});

describe('sanitize — secret-like key/value pairs', () => {
  it('redacts api_key=value (URL-encoded form)', () => {
    const out = sanitize('params: api_key=sk-mykeyvalue1234567890&name=alice');
    expect(out).not.toContain('sk-mykeyvalue1234567890');
    expect(out).toContain(TOKEN_SENTINEL);
    // The non-secret query param is preserved.
    expect(out).toContain('name=alice');
  });

  it('redacts "api_key": "value" (JSON form)', () => {
    const out = sanitize('{"api_key":"sk-mykeyvalue1234567890","name":"alice"}');
    expect(out).not.toContain('sk-mykeyvalue1234567890');
    expect(out).toContain(TOKEN_SENTINEL);
    expect(out).toContain('"name":"alice"');
  });

  it('redacts apiKey=value (camelCase)', () => {
    const out = sanitize('{apiKey: ghp_myvalue1234567890}');
    expect(out).not.toContain('ghp_myvalue1234567890');
    expect(out).toContain(TOKEN_SENTINEL);
  });

  it('redacts api-key=value (kebab-case)', () => {
    const out = sanitize('api-key=sk-myvalue1234567890abc');
    expect(out).not.toContain('sk-myvalue1234567890abc');
    expect(out).toContain(TOKEN_SENTINEL);
  });

  it('redacts token=value', () => {
    const out = sanitize('token=ghp_myvalue1234567890abc');
    expect(out).not.toContain('ghp_myvalue1234567890abc');
    expect(out).toContain(TOKEN_SENTINEL);
  });

  it('redacts access_token and access-token', () => {
    expect(sanitize('access_token=value1234567890abcde')).toContain(TOKEN_SENTINEL);
    expect(sanitize('access-token=value1234567890abcde')).toContain(TOKEN_SENTINEL);
  });

  it('redacts secret and password', () => {
    expect(sanitize('secret=verylongpasswordvalue1234')).toContain(TOKEN_SENTINEL);
    expect(sanitize('password=hunter2longvalue')).toContain(TOKEN_SENTINEL);
  });

  it('does NOT redact unknown keys ("name=value")', () => {
    const original = 'name=alice&color=blue';
    expect(sanitize(original)).toBe(original);
  });

  it('does NOT redact short values (under the key-value boundary)', () => {
    // The key-value value-terminator excludes `}`, ` `, `,`, `&`, `;`.
    // The boundary keeps unrelated short strings alone.
    expect(sanitize('token=ok')).toBe('token=ok');
  });
});

describe('sanitize — combinatorics', () => {
  it('handles a real-looking Octokit 401 error message without leaking the token', () => {
    const msg =
      'Request failed with status code 401: ' +
      '{"message":"Bad credentials","documentation_url":"https://docs.github.com/rest",' +
      '"headers":{"Authorization":"Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789","X":"y"}}';
    const out = sanitize(msg);
    expect(out).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(out).toContain(HEADER_SENTINEL);
  });

  it('does not modify strings with no secret-like content', () => {
    const samples = [
      'Repository not found: foo/bar',
      'rate limit resets at 2026-07-03T00:00:00.000Z',
      'No matching tag',
      'a normal commit message',
    ];
    for (const s of samples) {
      expect(sanitize(s), `expected ${s} to pass through`).toBe(s);
    }
  });

  it('returns empty string unchanged', () => {
    expect(sanitize('')).toBe('');
  });
});

describe('sanitizeRecord', () => {
  it('redacts string leaves and preserves non-strings', () => {
    const out = sanitizeRecord({
      error: 'Authorization: Bearer ghp_xyz12345678901234567890123456789012',
      count: 42,
      ok: false,
      nested: { token: 'sk-myvalue1234567890abcdefgh' },
      missing: null,
    });
    expect(out.error).not.toContain('ghp_xyz12345678901234567890123456789012');
    expect(out.error).toContain(HEADER_SENTINEL);
    expect(out.count).toBe(42);
    expect(out.ok).toBe(false);
    expect(out.nested.token).toContain(TOKEN_SENTINEL);
    expect(out.nested.token).not.toContain('sk-myvalue1234567890abcdefgh');
    expect(out.missing).toBe(null);
  });

  it('recurses through arrays', () => {
    const out = sanitizeRecord({
      messages: [
        'plain text',
        'token=ghp_myvalue1234567890abcdefgh',
        { deep: 'Bearer abc' },
      ],
    });
    expect(out.messages[0]).toBe('plain text');
    expect(out.messages[1]).not.toContain('ghp_myvalue1234567890abcdefgh');
    expect(out.messages[1]).toContain(TOKEN_SENTINEL);
    const deep = out.messages[2] as { deep: string };
    expect(deep.deep).toContain(TOKEN_SENTINEL);
  });

  it('does not mutate the input', () => {
    const original = { api_key: 'sk-keep-this-as-evidence-1234567890abcdefgh' };
    const before = JSON.stringify(original);
    sanitizeRecord(original);
    expect(JSON.stringify(original)).toBe(before);
  });

  it('sanitizeForLog is an alias and returns a new object', () => {
    const out = sanitizeForLog({ error: 'token=ghp_myvalue1234567890abcdefgh' });
    expect(out.error).toContain(TOKEN_SENTINEL);
  });
});
