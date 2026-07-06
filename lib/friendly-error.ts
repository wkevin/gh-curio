/**
 * Translate any value thrown from a Server Action into a Chinese, end-user
 * message. Used by client components that catch `try { await someAction(...) }
 * catch (e) { … }` and want to show something nicer than the raw
 * `Error.message` (which is often an English internal string like "Repo not
 * found: facebook/react" or "Invalid GitHub URL: …").
 *
 * Design rules:
 * - Pure: no I/O, no `process.env`, no `fs` — safe to call from client code.
 * - Defensive: accepts `unknown` so the call site doesn't have to cast.
 * - Best-effort: if we don't recognize the shape, we fall through to the
 *   raw `Error.message` rather than dropping it on the floor.
 *
 * Recognized Server Action error patterns:
 *
 * | Trigger                                         | Message (zh)                                                  |
 * |-------------------------------------------------|---------------------------------------------------------------|
 * | `Invalid GitHub URL: <url>`                     | GitHub URL 格式无效，请输入形如 https://github.com/owner/name  |
 * | `Invalid slug: <slug>` / `invalid slug "..."`   | 仓库标识格式无效，应为 owner/name                              |
 * | `Repo not found: <slug>`                        | 仓库 <slug> 不存在                                            |
 * | `Network error` / `fetch failed`                | 网络异常，请检查网络后重试                                      |
 * | Anything else                                   | fallback to original message                                   |
 *
 * For `LlmUserError` / `githubError` payloads that come back AS DATA from
 * the action (preferred path — see `server/actions/repos.ts`), the action
 * already returns a pre-translated Chinese `message`. This helper is for the
 * cases where the action still THROWS.
 */
export function friendlyActionError(e: unknown): string {
  if (e == null) return '未知错误';
  // `use server` actions always throw `Error`; the message is the contract.
  // We also check the `code` field for Node-style network errors thrown by
  // undici / @octokit/rest upstream — those carry `code: 'ECONNRESET'` but
  // their `message` is the generic "fetch failed" string, so the code-based
  // check is the reliable signal.
  const raw = e as { message?: string; code?: string; permission?: string } | undefined;
  const msg = raw?.message ?? (e instanceof Error ? e.message : String(e));
  const trimmed = msg.trim();

  // Pattern 0 — M13-T1 server-side permission gate. The action throws a
  // `PermissionDeniedError` carrying `code: 'PERMISSION_DENIED'` and a
  // `permission` key (e.g. `canAddRepo`). Translate to a friendly message
  // before the user sees the raw English-stack equivalent. Check the code
  // before the pattern fallbacks below so a future message-template change
  // can't accidentally hide this category.
  if (raw?.code === 'PERMISSION_DENIED') {
    const which = typeof raw.permission === 'string' ? raw.permission : '该操作';
    return `当前 config.uiVisibility.${which} = false，操作被拒绝。请在 data/config.json 的 uiVisibility 字段启用对应权限后再试。`;
  }
  // Pattern 1 — invalid URL
  if (/^Invalid GitHub URL\b/.test(trimmed)) {
    return 'GitHub URL 格式无效，请输入形如 https://github.com/owner/name 或 owner/name';
  }
  // Pattern 2 — invalid slug
  if (/^Invalid slug\b/.test(trimmed) || /^invalid slug\b/.test(trimmed)) {
    return '仓库标识格式无效，应为 owner/name';
  }
  // Pattern 3 — repo not found (server-side, post-CRUD check)
  const notFoundMatch = trimmed.match(/^Repo not found:\s*(.+)$/);
  if (notFoundMatch) {
    return `仓库 ${notFoundMatch[1]} 不存在`;
  }
  // Pattern 4 — generic network wording (defensive: throw could come from
  // an upstream library). We check BOTH the message and the `code` field
  // because Node-style network errors carry the signal in `code`.
  const lower = trimmed.toLowerCase();
  const code = typeof raw?.code === 'string' ? raw.code : '';
  if (
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('enotfound') ||
    lower.includes('eai_again') ||
    lower.includes('network error')
  ) {
    return '网络异常，请检查网络或代理后重试';
  }
  // Fallback — show whatever the server said. Better than a blank red box.
  return trimmed || '未知错误';
}