/**
 * M13-T2 — `/admin/login` page (server component).
 *
 * Renders the single-input login form. The page is publicly reachable
 * (the middleware deliberately does NOT gate `/admin/login` so we
 * don't get a redirect loop). Token comparison happens server-side in
 * `POST /api/admin/login`; this page renders whatever failure
 * message the client surface (`app/admin/login/login-form.tsx`)
 * passes up.
 *
 * The page also picks up a `?error=` query string on bounced redirects
 * (e.g. middleware redirect after a stale cookie) — those surface as
 * a friendly inline notice above the form.
 */
import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { LoginForm } from './login-form';

const ERROR_MESSAGES: Record<string, string> = {
  SESSION_EXPIRED: '登录状态已过期，请重新登录。',
  BAD_TOKEN: 'Token 不正确。',
  NO_TOKEN_CONFIGURED:
    '服务端未配置 CURIO_ADMIN_TOKEN（请在 .env 中运行 `openssl rand -hex 32` 生成并写入）。',
};

type SearchParams = Promise<{ error?: string }>;

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const errorMessage = sp.error ? ERROR_MESSAGES[sp.error] : undefined;

  return (
    <div className="mx-auto max-w-md px-6 py-12">
      <Link
        href="/"
        className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground focus:outline-none"
      >
        <ArrowLeft className="h-4 w-4" />
        返回仓库列表
      </Link>

      <header className="mt-4 flex items-center gap-3">
        <ShieldCheck className="h-6 w-6 text-muted-foreground" />
        <div>
          <h1 className="text-2xl font-bold">管理员登录</h1>
          <p className="text-sm text-muted-foreground">
            输入 <code className="text-xs">CURIO_ADMIN_TOKEN</code> 进入管理页面。
          </p>
        </div>
      </header>

      <section className="mt-6 rounded-lg border bg-card p-6">
        <LoginForm initialError={errorMessage} />
      </section>

      <p className="mt-4 text-xs text-muted-foreground">
        Token 仅保存在浏览器 cookie（httpOnly）中，
        <br />
        不会发送到任何外部服务。
      </p>
    </div>
  );
}
