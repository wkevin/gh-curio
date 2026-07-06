/**
 * M13-T2 — `POST /api/admin/login`.
 *
 * Verifies a submitted admin token against `process.env.CURIO_ADMIN_TOKEN`,
 * checks the brute-force guard for the source IP, and on success sets
 * the `gh-curio-admin` cookie. The cookie is httpOnly + Secure (when
 * the request is https) + SameSite=Lax; the body never echoes the
 * token back to the client.
 *
 * The route is also import-safe: a `403`-class failure for "no token
 * configured" is preferred over a `500`, because `.env` not having
 * the var set on a fresh clone is not exceptional — it's a setup step
 * the user hasn't done yet.
 *
 * Response shapes:
 *   - `200 { ok: true }`                  — cookie set, caller should `router.push('/admin')`.
 *   - `400 { ok: false, error: 'BAD_INPUT' }` — request body missing the token field.
 *   - `401 { ok: false, error: 'BAD_TOKEN' }` — wrong token (after brute-force check).
 *   - `403 { ok: false, error: 'NO_TOKEN_CONFIGURED' }` — server has no admin token.
 *   - `429 { ok: false, error: 'COOLDOWN', retryAfterMs }` — rate-limited.
 */
import { NextResponse } from 'next/server';
import { childLogger } from '@/lib/logger';
import {
  ADMIN_COOKIE_NAME,
  COOKIE_MAX_AGE_MS,
  buildCookieValue,
  checkBruteForce,
  clearBruteForce,
  getAdminToken,
  getIpFromHeaders,
  recordBruteForceFailure,
  tokensMatch,
} from '@/lib/admin-token';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const routeLog = childLogger('admin.login');

/**
 * Token verify logger — pino WARN so a sustained burst of failures
 * lights up the operator's dashboard. The IP is logged but NOT the
 * presented token (defense in depth against accidental log-shipper
 * redaction bugs). Brute-force trips get an `error`-level line.
 */
function logAttempt(args: {
  ip: string;
  outcome: 'ok' | 'bad-token' | 'no-token' | 'cooldown' | 'bad-input';
  cooldownMs?: number;
}): void {
  if (args.outcome === 'cooldown') {
    routeLog.error(
      { ip: args.ip, cooldownMs: args.cooldownMs },
      'admin login brute-force cooldown triggered',
    );
    return;
  }
  if (args.outcome === 'bad-token') {
    routeLog.warn({ ip: args.ip }, 'admin login: bad token');
    return;
  }
  routeLog.info({ ip: args.ip, outcome: args.outcome }, 'admin login attempt');
}

/** Body parse — accept JSON or `x-www-form-urlencoded` (the login form). */
async function parseBody(req: Request): Promise<{ token?: string }> {
  const ctype = req.headers.get('content-type') ?? '';
  if (ctype.includes('application/json')) {
    try {
      const body = (await req.json()) as unknown;
      if (body && typeof body === 'object' && 'token' in body) {
        const t = (body as { token: unknown }).token;
        return { token: typeof t === 'string' ? t : undefined };
      }
      return {};
    } catch {
      return {};
    }
  }
  // Default to URL-encoded — the login form posts from the browser as
  // a fetch with `Content-Type: application/x-www-form-urlencoded`.
  try {
    const text = await req.text();
    const params = new URLSearchParams(text);
    const t = params.get('token');
    return { token: t ?? undefined };
  } catch {
    return {};
  }
}

export async function POST(req: Request): Promise<Response> {
  const headers = req.headers;
  const ip = getIpFromHeaders(headers);

  // 1. Cool-down check FIRST — don't even bother parsing the body when
  //    the source IP is currently rate-limited. Returning 429 with a
  //    Retry-After header is the standard contract.
  try {
    checkBruteForce(ip);
  } catch (err) {
    const remainingMs =
      typeof err === 'object' && err && 'remainingMs' in err
        ? (err as { remainingMs: number }).remainingMs
        : 0;
    logAttempt({ ip, outcome: 'cooldown', cooldownMs: remainingMs });
    return NextResponse.json(
      { ok: false, error: 'COOLDOWN', retryAfterMs: remainingMs },
      {
        status: 429,
        headers: { 'Retry-After': String(Math.ceil(remainingMs / 1000)) },
      },
    );
  }

  // 2. Parse + validate body.
  const { token } = await parseBody(req);
  if (!token || token.length === 0) {
    logAttempt({ ip, outcome: 'bad-input' });
    return NextResponse.json(
      { ok: false, error: 'BAD_INPUT' },
      { status: 400 },
    );
  }

  // 3. Server has no admin token configured. Treat as a configuration
  //    error — fail closed (403). The login page renders a friendly
  //    hint based on this status code.
  const expected = getAdminToken();
  if (!expected) {
    logAttempt({ ip, outcome: 'no-token' });
    return NextResponse.json(
      {
        ok: false,
        error: 'NO_TOKEN_CONFIGURED',
        message:
          '服务端未配置 CURIO_ADMIN_TOKEN（请在 .env 中运行 `openssl rand -hex 32` 生成并写入）。',
      },
      { status: 403 },
    );
  }

  // 4. Compare tokens in constant time. The presented value goes
  //    through `tokensMatch` only — we never log it, never include it
  //    in error responses, never put it on the wire.
  if (!tokensMatch(expected, token)) {
    const rec = recordBruteForceFailure(ip);
    logAttempt({ ip, outcome: 'bad-token' });
    if (rec.lockedUntil) {
      // This attempt tipped the bucket into cool-down; surface that
      // explicitly so the client can render a countdown instead of
      // letting the user mash the submit button 10 more times.
      const remainingMs = rec.lockedUntil - Date.now();
      return NextResponse.json(
        { ok: false, error: 'COOLDOWN', retryAfterMs: remainingMs },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.ceil(remainingMs / 1000)) },
        },
      );
    }
    return NextResponse.json(
      { ok: false, error: 'BAD_TOKEN' },
      { status: 401 },
    );
  }

  // 5. Success — clear the brute-force history and set the cookie.
  clearBruteForce(ip);
  logAttempt({ ip, outcome: 'ok' });

  const cookieValue = buildCookieValue(Date.now(), expected);
  const res = NextResponse.json({ ok: true });
  res.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: cookieValue,
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: req.headers.get('x-forwarded-proto') === 'https',
    maxAge: Math.floor(COOKIE_MAX_AGE_MS / 1000),
  });
  return res;
}
