'use client';

/**
 * M13-T2 — client side of the admin login form.
 *
 * Submits to `POST /api/admin/login` (not a Server Action) because the
 * brute-force guard lives in that route handler and we want a single
 * source of truth for the rate-limit response. A Server Action would
 * route through React's transition machinery, which would mask 4xx
 * responses with the same `ok: false, error: ...` JSON we already
 * speak here.
 *
 * On `200 { ok: true }` we navigate to `/admin`. On `401 / 429 / 403`
 * we keep the user on the page with the corresponding banner. The 429
 * response also sets `Retry-After`; we surface that as a "try again in
 * Xs" countdown so the user isn't left guessing.
 */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldAlert, ShieldCheck } from 'lucide-react';

type ErrorState =
  | { kind: 'idle' }
  | { kind: 'client'; message: string }
  | { kind: 'cooldown'; retryAfterMs: number };

interface LoginResponseBody {
  ok: boolean;
  error?: 'BAD_TOKEN' | 'COOLDOWN' | 'BAD_INPUT' | 'NO_TOKEN_CONFIGURED';
  retryAfterMs?: number;
  message?: string;
}

export function LoginForm({
  initialError,
}: {
  initialError?: string;
}) {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [error, setError] = useState<ErrorState>(
    initialError ? { kind: 'client', message: initialError } : { kind: 'idle' },
  );
  const [isPending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (token.length === 0) {
      setError({ kind: 'client', message: '请输入 Token' });
      return;
    }
    setError({ kind: 'idle' });

    startTransition(async () => {
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const body = (await res.json()) as LoginResponseBody;
        if (res.ok && body.ok) {
          // IF-21-01 / UC-18-01: `/admin` is now a 307 redirect to
          // `/admin/settings`. Land directly on the settings page so
          // we skip the extra hop (and so the post-login URL matches
          // any bookmark the user navigated from).
          router.push('/admin/settings');
          router.refresh();
          return;
        }
        if (res.status === 429 && body.error === 'COOLDOWN') {
          setError({
            kind: 'cooldown',
            retryAfterMs: body.retryAfterMs ?? 0,
          });
          return;
        }
        if (body.error === 'NO_TOKEN_CONFIGURED') {
          setError({ kind: 'client', message: body.message ?? '服务端未配置 admin token' });
          return;
        }
        setError({ kind: 'client', message: 'Token 不正确' });
      } catch (err) {
        setError({
          kind: 'client',
          message: err instanceof Error ? err.message : '网络异常，请重试',
        });
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label htmlFor="admin-token" className="text-sm font-medium">
          Admin Token
        </label>
        <input
          id="admin-token"
          type="password"
          autoComplete="current-password"
          spellCheck={false}
          autoFocus
          value={token}
          onChange={(e) => setToken(e.target.value)}
          disabled={isPending || error.kind === 'cooldown'}
          className="mt-1 block w-full rounded-md border bg-background px-3 py-2 font-mono text-sm shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          placeholder="从 .env 中的 CURIO_ADMIN_TOKEN 复制"
        />
      </div>

      {error.kind === 'client' && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error.message}</span>
        </div>
      )}
      {error.kind === 'cooldown' && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            尝试次数过多，请在 {Math.ceil((error.retryAfterMs ?? 0) / 60_000) || 1} 分钟后重试
          </span>
        </div>
      )}

      <button
        type="submit"
        disabled={isPending || error.kind === 'cooldown' || token.length === 0}
        className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-muted-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 focus:outline-none transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
      >
        <ShieldCheck className="h-4 w-4" />
        {isPending ? '验证中…' : '登录'}
      </button>
    </form>
  );
}
