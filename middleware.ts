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

export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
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
 * Matcher: limit middleware execution to admin routes. Without this
 * every request through the app would pay the HMAC-compute cost; the
 * matcher cuts the cost to admin traffic only.
 */
export const config = {
  matcher: ['/admin/:path*', '/api/admin/:path*'],
};
