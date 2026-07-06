/**
 * M13-T2 — `GET / POST /api/admin/logout`.
 *
 * Clears the `gh-curio-admin` cookie. The endpoint is reachable from
 * the admin UI via a plain link/form POST; the GET form exists so the
 * user can drop a stale cookie with a single click. The
 * `set-cookie: maxAge=0` directive is the canonical way to delete a
 * cookie — we keep the same name / path / flags so the browser
 * unambiguously matches the existing entry.
 *
 * We accept GET in addition to POST because there's no destructive
 * state to protect (the cookie is in the user's own browser), but a
 * POST variant is also exported so a future hardening pass can flip to
 * POST-only without breaking the existing link.
 *
 * After clearing the cookie we always redirect to `/admin/login`.
 */
import { NextResponse } from 'next/server';
import { ADMIN_COOKIE_NAME } from '@/lib/admin-token';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function logoutResponse(req: Request): Response {
  const url = new URL('/admin/login', req.url);
  const res = NextResponse.redirect(url, 303);
  res.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: '',
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    // `secure` mirrors the original cookie's setting; if the original
    // was set over http (local dev), the deletion must also be over
    // http or the browser refuses to match.
    secure: req.headers.get('x-forwarded-proto') === 'https',
    maxAge: 0,
  });
  return res;
}

export function GET(req: Request): Response {
  return logoutResponse(req);
}

export function POST(req: Request): Response {
  return logoutResponse(req);
}
