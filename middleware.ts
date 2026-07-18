/**
 * M13-T2 — Next.js middleware gating `/admin*` and `/api/admin/*`.
 *
 * Edge runtime by default. The decision logic lives in
 * `lib/admin-auth.ts` so the same code runs under Edge (here) and
 * under Node (the test suite) without Webpack pulling `node:crypto`
 * into the Edge bundle.
 *
 * Behaviour comes from `decideAdminAuth` — keep this file as small
 * as possible. It exists only as the glue that constructs the
 * NextResponse, applies the optional cookie-clear directive, and
 * enforces the route prefix.
 */
import { NextResponse, type NextRequest } from 'next/server';
import {
  ADMIN_COOKIE_NAME,
  decideAdminAuth,
} from '@/lib/admin-auth';
import { checkRateLimit, pickTier } from '@/lib/rate-limit';

/** Best-effort client IP from proxy headers (Edge runtime has no socket). */
function clientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0]!.trim();
  return req.headers.get('x-real-ip') ?? 'unknown';
}

export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;

  // IF-07-05 — generic token-bucket rate limit on write endpoints (+ the
  // login POST). Runs before auth so a flood can't even reach the HMAC
  // verify. Reads (GET) are never limited (pickTier returns null).
  const tier = pickTier(pathname, req.method);
  if (tier) {
    const { allowed, retryAfterSeconds } = checkRateLimit(
      `${clientIp(req)}|${tier.name}`,
      tier.config,
    );
    if (!allowed) {
      return NextResponse.json(
        { error: '请求过于频繁，请稍后再试。', retryAfterSeconds },
        {
          status: 429,
          headers: { 'Retry-After': String(retryAfterSeconds) },
        },
      );
    }
  }

  const cookieValue = req.cookies.get(ADMIN_COOKIE_NAME)?.value ?? null;

  const decision = await decideAdminAuth({ pathname, cookieValue });
  if (decision.action === 'allow') {
    return NextResponse.next();
  }

  const res = NextResponse.redirect(new URL(decision.to, req.url), 307);
  if (decision.clearCookie) {
    res.cookies.set({
      name: ADMIN_COOKIE_NAME,
      value: '',
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: req.nextUrl.protocol === 'https:',
      maxAge: 0,
    });
  }
  return res;
}

/**
 * Re-validate the cookie HMAC using Edge Web Crypto on every admin
 * request — currently identical to the result `decideAdminAuth`
 * already computed. Left as a documented hook so future hardening
 * (audit logging every page-view, etc.) has an obvious place to
 * plug in.
 *
 * Exported only for tests; not part of the runtime contract.
 */
export async function _verifyInEdge(
  cookieValue: string | undefined | null,
  secret: string,
): Promise<boolean> {
  // Re-uses the Edge twin directly; `secret` passed in so the
  // function is test-deterministic.
  return (await import('@/lib/admin-auth')).verifyAdminCookie(
    cookieValue,
    secret,
  );
}

/**
 * Matcher: admin routes (auth + rate limit) plus the repo write API
 * (`/api/repos/*`, rate limit only — auth passes through). Keeping the
 * matcher tight means non-matched traffic pays zero middleware cost.
 */
export const config = {
  matcher: ['/admin/:path*', '/api/admin/:path*', '/api/repos/:path*'],
};
