/**
 * Strip credentials from any string before it lands in a log (stderr / log
 * aggregator / Sentry / etc.). The threat model is "an error message echoes
 * a request back to us with the headers attached, and we naively `console.error(
 * err.message, err)` it" — a real bug we've seen across many Octokit-using
 * codebases (GitHub's `request-error` dumps failed-request headers, including
 * `Authorization`, into the thrown error message on rate-limit responses).
 *
 * ## What we redact
 *
 * 1. **Provider-prefixed token forms** — these are high-confidence credentials
 *    with publisher-defined prefixes, so a regex is safe and tight:
 *      - `ghp_` / `gho_` / `ghs_` / `ghu_` / `ghr_` + 36 alphanumerics (classic + scoped GitHub PATs)
 *      - `github_pat_<body>` (fine-grained PATs)
 *      - `sk-…` (OpenAI + Anthropic legacy / new) incl. `sk-ant-…`, `sk-proj-…`
 *    Each match is replaced with `[REDACTED:TOKEN]` so a future operator can
 *    see "yes, a token WAS here" without seeing its value.
 *
 * 2. **`Authorization: <value>` and standalone `Bearer <token>` substrings**
 *    — covers raw HTTP header dumps (curl-style logs, gateway access logs)
 *    and SDK error strings where the scheme+value pair appears inline.
 *
 * 3. **Named secret keys in `key=value` and `"key": "value"` forms** — covers
 *    env dumps, JSON request bodies, URL query strings. The key set is small
 *    and conservative: `token`, `api_key`, `apikey`, `api-key`, `access_token`,
 *    `access-token`, `accesstoken`, `secret`, `password`, `passwd`,
 *    `client_secret`, `client-secret`.
 *
 * ## Non-goals
 *
 * - **Encryption**: redaction is a denylist, not a guarantee. We keep the
 *   surface tiny (provider prefixes + a handful of known key names) so false
 *   positives stay close to zero. A user pasting a long random hex string in
 *   a README is NOT matched (no known prefix).
 * - **Validation**: we do not phone-home to validate format.
 * - **JWTs / generic random strings**: only the JWT carrying an `Authorization`
 *    header gets caught (via case 2). We don't try to fingerprint arbitrary
 *    opaque tokens without a prefix.
 *
 * ## Return values
 *
 * - `sanitize(s: string)` — string → string (one-to-one char-safe)
 * - `sanitizeRecord(value)` — recursively rewrites every string leaf in a
 *    plain record; numbers / booleans / null preserved; arrays / objects
 *    recursed. Returns a fresh tree; input is NOT mutated.
 *
 * Pure: no side effects, deterministic. Safe to call from anywhere.
 */

const REDACTED_TOKEN = '[REDACTED:TOKEN]';
const REDACTED_HEADER = '[REDACTED:HEADER]';

/** Provider-prefixed token regexes. High-confidence (publisher-defined). */
const TOKEN_PATTERNS: readonly RegExp[] = [
  // Classic GitHub PAT and OAuth tokens: `ghp_<36 alnum>`, `gho_<36 alnum>`, etc.
  /\bgh[psoru]_[A-Za-z0-9]{36,}\b/g,
  // Fine-grained GitHub PAT: `github_pat_<body>`. The body is `<11 alnum>_<59 alnum>`
  // today but GitHub has nudged the format, so we accept any sufficiently-long body.
  /\bgithub_pat_[A-Za-z0-9_]{30,200}\b/g,
  // OpenAI / Anthropic keys. We match the broad `sk-[A-Za-z0-9-_]{20,}` form so
  // legacy `sk-…`, current `sk-proj-…`, and Anthropic's `sk-ant-…` all match
  // without enumerating every variant.
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_\-]{20,}\b/g,
];

/**
 * `Authorization: <value>` / `Authorization=<value>` (case-insensitive match;
 * preserves the original case in the redacted output via the captured keyword).
 * The value covers any scheme word (`Bearer …` / `Basic …`) and a broad token
 * character class (incl. brackets, so we still match if the token has already
 * been masked to `[REDACTED:TOKEN]` by an earlier pass — avoids a dangling
 * redaction sentinel leaking the framework's internal value).
 *
 * Group 1 captures the keyword itself (`Authorization` / `authorization`) so
 * the replacement preserves its case.
 */
const AUTH_HEADER_PATTERN =
  /\b(authorization)\b\s*[:=]\s*(?:Bearer\s+|Basic\s+|bearer\s+|basic\s+)?[\w.+/=:[{}\]-]+/gi;

/**
 * JSON-encoded variant: `"Authorization":"Bearer …"`. Distinct from the raw
 * form because the JSON syntax puts the colon AFTER a closing quote.
 */
const JSON_AUTH_HEADER_PATTERN = /"authorization"\s*:\s*"[^"]*"/gi;

/**
 * Standalone `Bearer <token>` (no preceding `Authorization:` keyword) — common
 * in SDK error messages and curl-style request logs. We swallow any
 * non-whitespace token body (a real Bearer token is always >= 8 chars; we
 * don't impose a min length here to keep the rule simple and to catch
 * short testing tokens like `Bearer abc`).
 */
const BEARER_PATTERN = /\bBearer\s+(\S+)/gi;

/** Known secret-like keys, escaped for regex alternation. */
const SECRET_KEY_NAMES = [
  'token',
  'api_key',
  'apikey',
  'api-key',
  'access_token',
  'access-token',
  'accesstoken',
  'secret',
  'password',
  'passwd',
  'client_secret',
  'client-secret',
];

/**
 * JSON / form-style `key=value` and `"key": "value"`. Five capture groups:
 *  - group 1: key + separator (`"api_key": `, `api_key=`, etc.)
 *  - group 2: double-quoted JSON value (`"…"` form)
 *  - group 3: single-quoted value (`'…'` form)
 *  - group 4: unquoted value (>= 4 chars; terminates at whitespace, `&`, `;`,
 *    `,`, `}`). The 4-char minimum avoids false positives on placeholder
 *    strings like `token=ok`.
 *
 * Optional `["']?` after the key matches the closing quote of a JSON key
 * (`"api_key"`), and optional `["']?` before the value matches the opening
 * quote of a JSON value. Both default to "off", so URL/JS-object form
 * (`api_key=sk-…`, `{ token: 'sk-…' }`) keeps working unchanged.
 */
function buildKeyValuePattern(): RegExp {
  const escapedKeys = SECRET_KEY_NAMES.map((k) => k.replace(/[-_]/g, '[-_]')).join('|');
  return new RegExp(
    `((?:${escapedKeys})\\s*["']?\\s*[:=]\\s*["']?)(?:"([^"]*)"|'([^']*)'|([^\\s,;&` +
      '`' +
      `}]{4,}))`,
    'gi',
  );
}
const KEY_VALUE_PATTERN = buildKeyValuePattern();

/**
 * Internal worker. We apply rules in a fixed order:
 *
 *  1. TOKEN_PATTERNS — provider prefixes always win so we never half-mask.
 *  2. AUTH_HEADER_PATTERN — drop values after raw `Authorization:` headers.
 *  3. JSON_AUTH_HEADER_PATTERN — JSON-encoded `"Authorization":"…"` headers
 *     (Octokit's `RequestError` flattens response headers into JSON, so
 *     these show up verbatim in `err.message` on 401/403).
 *  4. BEARER_PATTERN — standalone `Bearer xyz` outside any header.
 *  5. KEY_VALUE_PATTERN — generic `key=value` for known secret keys.
 *
 * `Authorization` (raw + JSON) runs BEFORE `Bearer` so a `Bearer xyz` token
 * that's part of the header value is masked once, not double-flagged.
 */
function redactString(input: string): string {
  if (!input) return input;
  let out = input;

  for (const re of TOKEN_PATTERNS) {
    out = out.replace(re, REDACTED_TOKEN);
  }

  // Raw `Authorization: <value>` → `Authorization: [REDACTED:HEADER]`
  // (preserves the original case + `:` vs `=` separator). The value (incl.
  // inline `Bearer xyz` or `Basic xyz`) is dropped deliberately.
  out = out.replace(AUTH_HEADER_PATTERN, (match, keyword) => {
    const sep = match.includes('=') ? '=' : ':';
    return `${keyword}${sep}${REDACTED_HEADER}`;
  });

  // JSON-encoded `"authorization":"…"` → `"authorization":"[REDACTED:HEADER]"`.
  // Common shape in Octokit 401/403 messages where failed-request headers are
  // dumped as part of the error payload.
  out = out.replace(JSON_AUTH_HEADER_PATTERN, () => {
    return `"authorization":"${REDACTED_HEADER}"`;
  });

  // Standalone `Bearer <token>` → `Bearer [REDACTED:TOKEN]`.
  out = out.replace(BEARER_PATTERN, () => {
    return 'Bearer ' + REDACTED_TOKEN;
  });

  // `key=value` and `"key": "value"` for known secret keys.
  out = out.replace(KEY_VALUE_PATTERN, (_match, lhs, q1, q2, raw) => {
    if (q1 !== undefined) return `${lhs}"${REDACTED_TOKEN}"`;
    if (q2 !== undefined) return `${lhs}'${REDACTED_TOKEN}'`;
    if (raw !== undefined) return `${lhs}${REDACTED_TOKEN}`;
    return _match;
  });

  return out;
}

/**
 * Scrub a plain string. Pure.
 *
 * @example
 *   sanitize('Authorization: Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789');
 *   // => 'Authorization: [REDACTED:HEADER]'
 *
 *   sanitize('{"api_key":"sk-abcdefghijklmnopqrstuvwxyz12","name":"alice"}');
 *   // => '{"api_key":"[REDACTED:TOKEN]","name":"alice"}'
 */
export function sanitize(input: string): string {
  return redactString(input);
}

/**
 * Recursively rewrite a log record (or any plain object) so every string
 * leaf has been passed through `sanitize()`. Number / boolean / null leaves
 * are preserved. Arrays and nested objects are recursed into. The returned
 * shape is a fresh tree — the input is NOT mutated.
 *
 * @example
 *   sanitizeRecord({ error: 'Bearer abc...', cause: { msg: 'api_key=sk-...' }, count: 3 });
 *   // => { error: 'Bearer [REDACTED:TOKEN]', cause: { msg: 'api_key=[REDACTED:TOKEN]' }, count: 3 }
 */
export function sanitizeRecord<T>(value: T): T {
  if (value == null) return value;
  if (typeof value === 'string') return redactString(value) as unknown as T;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((v) => sanitizeRecord(v)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = sanitizeRecord(v);
  }
  return out as T;
}

/** Same as `sanitizeRecord` — alias kept for call sites that frame it as
 *  "ready to log". */
export function sanitizeForLog(record: Record<string, unknown>): Record<string, unknown> {
  return sanitizeRecord(record);
}
