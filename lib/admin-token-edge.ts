/**
 * Edge-runtime twin of `lib/admin-token.ts`.
 *
 * The Next.js middleware (`middleware.ts`) runs in the Edge runtime
 * by default, which does NOT expose Node's `crypto` module — but it
 * DOES expose the Web Crypto API (`globalThis.crypto.subtle`). This
 * module mirrors the cookie signature logic in `admin-token.ts` but
 * uses `crypto.subtle` so the middleware can validate cookies without
 * pulling in the Node-only crypto helpers.
 *
 * Why a separate file (and `lib/admin-shared.ts`) instead of one
 * combined module?
 *
 *   1. **Bundle size**: importing `node:crypto` from a module that
 *      the Edge bundle touches would either error out or bloat the
 *      Edge worker. Keeping the Edge path W3C-only avoids the
 *      question.
 *   2. **Test isolation**: node:crypto and web crypto have
 *      different ergonomics (sync vs async, `Buffer` vs
 *      `ArrayBuffer`). Tests for each stay narrow.
 *
 * The cookie format (`<unix-ms>.<hex(hmac-sha256)>`) and all the
 * runtime-agnostic primitives (cookie name, max-age, path classifier)
 * are pulled from `lib/admin-shared.ts` so a cookie written by the
 * Node route handler is also valid in the Edge middleware.
 */
import {
  ADMIN_COOKIE_NAME,
  COOKIE_MAX_AGE_MS,
  parseCookieValue,
} from './admin-shared';

export {
  ADMIN_COOKIE_NAME,
  COOKIE_MAX_AGE_MS,
  parseCookieValue,
};

/* ────────────────────────────────────────────────────────────────────────── */
/*  Web Crypto helpers                                                        */
/* ────────────────────────────────────────────────────────────────────────── */

/** Hex-encode a Web Crypto `ArrayBuffer`. */
function bufferToHex(buf: ArrayBuffer): string {
  const view = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < view.length; i++) {
    out += view[i].toString(16).padStart(2, '0');
  }
  return out;
}

/** Hex-decode to Uint8Array — used to feed `subtle.verify`. */
function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Error('invalid hex length');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Web-Crypto HMAC-SHA-256 over `message`, keyed by `secret`. Returns
 * the lowercase hex digest, matching `crypto.createHmac('sha256', ...)`
 * from Node — so a Node-side cookie is also Edge-valid.
 *
 * `secret` and `message` are ASCII strings (the secret is the admin
 * token; the message is `<unix-ms>`). For binary contexts, switch to
 * `Uint8Array` inputs.
 */
export async function hmacSha256Hex(
  secret: string,
  message: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(message),
  );
  return bufferToHex(sig);
}

/**
 * End-to-end cookie check for the Edge runtime. Mirrors
 * `lib/admin-token.ts:verifyCookieValue` byte-for-byte so the same
 * signature produced by `buildCookieValue` in Node is accepted here.
 *
 * Returns `false` for any of:
 *   - unparseable cookie value
 *   - signature mismatch
 *   - timestamp outside the 24h window (including future-issued)
 *
 * Constant-time comparison: Web Crypto's `subtle.verify` is
 * constant-time by spec — no separate `timingSafeEqual` shim needed.
 */
export async function verifyCookieValueEdge(
  value: string | undefined | null,
  secret: string,
  nowMs: number = Date.now(),
): Promise<boolean> {
  const parsed = parseCookieValue(value);
  if (!parsed) return false;
  if (nowMs - parsed.ts > COOKIE_MAX_AGE_MS) return false;
  if (nowMs < parsed.ts) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  try {
    const sigBytes = hexToBytes(parsed.sig);
    // Wrap the Uint8Array in a new ArrayBuffer so TypeScript's Web
    // Crypto types accept it across runtimes (recent lib.dom.d.ts
    // narrows `BufferSource` to ArrayBufferView<ArrayBuffer>; a
    // Uint8Array whose backing buffer is technically ArrayBufferLike
    // can confuse the check).
    const sigBuf = sigBytes.buffer.slice(
      sigBytes.byteOffset,
      sigBytes.byteOffset + sigBytes.byteLength,
    ) as ArrayBuffer;
    return await crypto.subtle.verify(
      'HMAC',
      key,
      sigBuf,
      new TextEncoder().encode(String(parsed.ts)),
    );
  } catch {
    // Malformed signature bytes (e.g. unexpected length from a
    // tampered cookie) — treat any throw as "not authenticated".
    return false;
  }
}

/**
 * Pack a cookie value as `<unix-ms>.<hex-signature>` so test fixtures
 * and the login route can share a single source of truth. The format
 * is identical to `lib/admin-token.ts:buildCookieValue`.
 */
export async function buildCookieValueEdge(
  timestamp: number,
  secret: string,
): Promise<string> {
  const sig = await hmacSha256Hex(secret, String(timestamp));
  return `${timestamp}.${sig}`;
}
