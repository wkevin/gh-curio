import { Octokit } from '@octokit/rest';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { parseGitHubUrl, type RepoId } from './path';
import { sanitize } from './log-sanitizer';
import { childLogger } from './logger';

/**
 * GitHub metadata fetcher. Default scraper for repo-mind.
 *
 * Output conforms to the `ScraperOutput` contract from the project README,
 * so a custom CLI scraper can drop in at `scripts/scraper/index.js` and
 * `lib/scraper.ts` will shell out to it instead.
 */

const githubLog = childLogger('github');

/**
 * Hard cap on the README blob we keep on a `RepoMeta.readme` field.
 *
 * Why: a hostile or pathological README (e.g. 50MB of Lorem Ipsum) would
 * blow up both the on-disk cache JSON and the in-process memory footprint
 * of every LRU entry. `MAX_README_BYTES` is a safety net — 512KB is ~50x
 * the size of the next-largest popular repo and still 10x the size of the
 * biggest legitimate README we've ever seen. Bigger content is truncated
 * and a marker is appended so downstream consumers can detect it.
 *
 * The truncation lives here (and is mirrored in `lib/repo-store.ts` for
 * the `readme.md` write path) so the same cap applies whether the README
 * travels through the `RepoMeta` channel or the dedicated
 * `fetchRepoReadme` channel.
 */
export const MAX_README_BYTES = 512 * 1024;

/** Marker appended to a README that was clipped at MAX_README_BYTES so the
 *  LLM tagger and any other consumer can tell that the input is incomplete. */
export const README_TRUNCATED_MARKER = '<!-- truncated -->';

export interface RepoMeta {
  // Core
  stars: number;
  forks: number;
  watchers: number;
  openIssues: number;
  language: string | null;
  languages: Record<string, number>;
  license: string | null;
  createdAt: string;
  pushedAt: string;
  defaultBranch: string;
  topics: string[];
  /**
   * Repository size in **KB** (as GitHub reports it).
   * Divide by 1024 to get MB. 0 means "not reported" (e.g., empty repo).
   */
  sizeKB: number;

  // Convenience
  description: string;
  title: string; // owner/name
  url: string;

  // For the LLM tagger
  /** Full README text (decoded UTF-8 from GitHub's `getReadme` endpoint).
   *  Capped at `MAX_README_BYTES`; oversized content is clipped and
   *  `README_TRUNCATED_MARKER` is appended. M11-T2 removed the legacy
   *  ≤2KB seed window so the LLM tagger can see the README's full first
   *  512KB instead of just the first 2000 chars. */
  readme: string;
}

export class GitHubRateLimitError extends Error {
  constructor(public resetAt: Date) {
    super(`GitHub rate limit hit; resets at ${resetAt.toISOString()}`);
    this.name = 'GitHubRateLimitError';
  }
}

export class GitHubNotFoundError extends Error {
  constructor(public id: RepoId) {
    super(`Repository not found: ${id.owner}/${id.name}`);
    this.name = 'GitHubNotFoundError';
  }
}

/**
 * GitHub responded with a 5xx (server-side) error. Distinct from
 * `GitHubRateLimitError` (429/403) — a 5xx is GitHub's fault, not ours, and is
 * usually transient. We carry a `retryAfter` hint so the UI can tell the user
 * *when* to try again instead of surfacing a raw, truncated Octokit error
 * (IF-02-01: 5xx used to fall through to the final `throw err`, leaking an
 * unfriendly SDK message with no retry guidance).
 */
export class GitHubServerError extends Error {
  constructor(
    public status: number,
    public retryAfter: Date,
  ) {
    super(`GitHub server error (status ${status}); retry after ${retryAfter.toISOString()}`);
    this.name = 'GitHubServerError';
  }
}

/**
 * Turn a `Retry-After` header into an absolute `Date`. Per RFC 7231 the value
 * is either delta-seconds (`"120"`) or an HTTP-date. Missing / unparseable
 * values fall back to "now + 60s" — the same defensive default the rate-limit
 * path uses when `x-ratelimit-reset` is absent.
 */
function parseRetryAfter(headerVal: string | undefined | null): Date {
  if (headerVal) {
    const secs = Number(headerVal);
    if (Number.isFinite(secs) && secs >= 0) return new Date(Date.now() + secs * 1000);
    const asDate = Date.parse(headerVal);
    if (!Number.isNaN(asDate)) return new Date(asDate);
  }
  return new Date(Date.now() + 60_000);
}

function makeClient(): Octokit {
  const auth = process.env.GITHUB_TOKEN;
  const proxyUrl = pickProxyUrl();
  const requestOpts: { timeout: number; fetch?: typeof undiciFetch } = {
    timeout: 10_000,
  };
  if (proxyUrl) {
    // Use undici's `ProxyAgent` + `dispatcher` because:
    //  - Node 18+ `globalThis.fetch` is undici, which IGNORES the `agent` option
    //    (it only accepts `dispatcher`).
    //  - node-fetch@2 (used by @octokit/rest@21) does respect `agent`, but
    //    undici still wins for any path that calls `fetch()` directly.
    // Solution: route ALL fetches through undici with a ProxyAgent dispatcher.
    const dispatcher = new ProxyAgent({ uri: proxyUrl });
    requestOpts.fetch = ((
      url: Parameters<typeof undiciFetch>[0],
      init: Parameters<typeof undiciFetch>[1] = {},
    ) =>
      undiciFetch(url, { ...init, dispatcher } as Parameters<typeof undiciFetch>[1])) as typeof undiciFetch;
  }
  return new Octokit({
    auth,
    userAgent: 'gh-curio',
    request: requestOpts,
  });
}

/**
 * Process-wide Octokit singleton (IF-16-01). The cron refresh route and
 * any future orchestrator that issues multiple GH calls share this
 * instance so Octokit's internal rate-limit accounting is accurate.
 *
 * Each `fetchRepoMetaById` / `fetchRepoReadme` call still builds its
 * own client via `makeClient()` (one-shot, no shared state) because
 * they're invoked from per-request code paths that don't benefit from
 * caching. The singleton here is for orchestration that batches GH
 * calls — the per-call overhead of `makeClient()` is wasted when we
 * have a 200-repo batch to walk.
 */
let cachedClient: Octokit | null = null;
export function getOctokit(): Octokit {
  if (cachedClient == null) {
    cachedClient = makeClient();
  }
  return cachedClient;
}

/** Reset the cached singleton — used by tests that swap env vars
 *  (e.g. `GITHUB_TOKEN`) mid-run. Production code should never call
 *  this. */
export function resetOctokitCache(): void {
  cachedClient = null;
}

/** Read the first proxy URL we recognize from env, or null if none. */
function pickProxyUrl(): string | null {
  return (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    null
  );
}

/** Decode a base64-encoded README (GitHub returns it base64 with embedded
 *  newlines every 60 chars). UTF-8, full content — no length cap here; the
 *  cap is applied by the callers (`fetchRepoMetaById` + `fetchRepoReadme`)
 *  so the same logic is shared. */
function decodeReadme(b64: string): string {
  const buf = Buffer.from(b64.replace(/\n/g, ''), 'base64');
  return buf.toString('utf8');
}

/**
 * Apply the global `MAX_README_BYTES` safety net. Larger content is
 * truncated and `README_TRUNCATED_MARKER` is appended so downstream
 * consumers (the LLM tagger most importantly) can tell the input is
 * incomplete.
 *
 * Operates on a JS string (`length` is UTF-16 code units, not bytes); the
 * 512KB cap is generous enough that a 2-byte-per-char worst case still
 * stays under it. The marker is appended on the OUTPUT side, so the
 * marker itself is not part of the budget.
 */
function capReadmeSize(readme: string): string {
  if (readme.length <= MAX_README_BYTES) return readme;
  return readme.slice(0, MAX_README_BYTES) + '\n' + README_TRUNCATED_MARKER + '\n';
}

export interface FetchRepoMetaOptions {
  /** Skip the README fetch (saves a request). */
  skipReadme?: boolean;
}

/**
 * Fetch full metadata for a repo.
 *
 * @param urlOrId  GitHub URL (`https://github.com/owner/name`) or shorthand `owner/name`.
 */
export async function fetchRepoMeta(
  urlOrId: string,
  options: FetchRepoMetaOptions = {},
): Promise<RepoMeta> {
  const id = parseGitHubUrl(urlOrId);
  if (!id) {
    throw new Error(`Not a valid GitHub URL or shorthand: ${urlOrId}`);
  }
  return fetchRepoMetaById(id, options);
}

export async function fetchRepoMetaById(
  id: RepoId,
  options: FetchRepoMetaOptions = {},
): Promise<RepoMeta> {
  const client = makeClient();

  // 1. Core repo metadata
  let core: Awaited<ReturnType<typeof client.repos.get>>;
  try {
    core = await client.repos.get({ owner: id.owner, repo: id.name });
  } catch (err) {
    if (err && typeof err === 'object' && 'status' in err) {
      const e = err as {
        status: number;
        headers?: {
          'x-ratelimit-remaining'?: string;
          'x-ratelimit-reset'?: string;
          'retry-after'?: string;
        };
      };
      if (e.status === 404) throw new GitHubNotFoundError(id);
      if (e.status === 403 || e.status === 429) {
        const reset = e.headers?.['x-ratelimit-reset']
          ? new Date(Number(e.headers['x-ratelimit-reset']) * 1000)
          : new Date(Date.now() + 60_000);
        throw new GitHubRateLimitError(reset);
      }
      // 5xx — GitHub server-side error, usually transient. Map to a typed
      // error carrying a `retry-after` hint instead of letting the raw
      // Octokit error fall through to the final `throw err` (IF-02-01).
      if (e.status >= 500 && e.status <= 599) {
        throw new GitHubServerError(e.status, parseRetryAfter(e.headers?.['retry-after']));
      }
    }
    throw err;
  }
  const r = core.data;

  // 2. Languages
  const langsRes = await safeCall(() => client.repos.listLanguages({ owner: id.owner, repo: id.name }));
  const languages = (langsRes?.data ?? {}) as Record<string, number>;

  // 3. README (best effort; 404 if no readme)
  let readme = '';
  if (!options.skipReadme) {
    const readmeRes = await safeCall(() => client.repos.getReadme({ owner: id.owner, repo: id.name }));
    if (readmeRes?.data) {
      // `content` is base64-encoded
      const content = (readmeRes.data as { content?: string }).content ?? '';
      if (content) {
        // M11-T2: full README (capped at MAX_README_BYTES). The legacy
        // `slice(0, 2000)` truncation was a problem for the LLM tagger —
        // 2KB is rarely enough to see a project's "what is this?" section,
        // let alone infer tags. We now pass the full first 512KB (with
        // a `<!-- truncated -->` marker if the cap kicked in).
        readme = capReadmeSize(decodeReadme(content));
      }
    }
  }

  return {
    // Use `name` (just the repo) not `full_name` (`owner/name`) so the UI
    // can render the owner separately. The full slug lives in `slug`.
    title: r.name,
    description: r.description ?? '',
    url: r.html_url,
    stars: r.stargazers_count ?? 0,
    forks: r.forks_count ?? 0,
    watchers: r.subscribers_count ?? 0,
    openIssues: r.open_issues_count ?? 0,
    language: r.language ?? null,
    languages,
    license: r.license?.spdx_id ?? null,
    createdAt: r.created_at ?? '',
    pushedAt: r.pushed_at ?? '',
    defaultBranch: r.default_branch ?? 'main',
    topics: r.topics ?? [],
    sizeKB: r.size ?? 0,
    readme,
  };
}

/**
 * Wrap an Octokit call so that 404 returns null instead of throwing.
 * Other errors (rate limit, network) still propagate.
 */
async function safeCall<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    if (err && typeof err === 'object' && 'status' in err) {
      const e = err as { status: number };
      if (e.status === 404) return null;
    }
    throw err;
  }
}

/**
 * Fetch ONLY the README for a repo. Companion to `fetchRepoMetaById` that
 * uses the same `getReadme` endpoint but returns the FULL decoded text
 * (capped at `MAX_README_BYTES` for safety) rather than a 2KB seed.
 *
 * The split exists so the standard `fetchRepoMetaById` path stays light
 * (no README fetch at all when `skipReadme: true`, and a single API call
 * when not) and the README can be fetched in parallel with the metadata
 * by the server actions — keeping the LLM tagger from blocking on a
 * giant README, and the standard meta path from carrying 500KB of
 * `<!-- truncated -->` content around in every cache layer.
 *
 * Returns an empty string (NOT `null`) when the repo has no README —
 * matches the shape of `RepoMeta.readme` and lets the caller treat
 * "missing README" and "empty README" identically.
 *
 * @example
 *   const readme = await fetchRepoReadme('facebook', 'react');
 *   // => "## React\nA declarative, efficient, and flexible JavaScript library..."
 */
export async function fetchRepoReadme(owner: string, repo: string): Promise<string> {
  const client = makeClient();
  const readmeRes = await safeCall(() =>
    client.repos.getReadme({ owner, repo }),
  );
  if (!readmeRes?.data) return '';
  const content = (readmeRes.data as { content?: string }).content ?? '';
  if (!content) return '';
  return capReadmeSize(decodeReadme(content));
}

/**
 * Build a string safe to write to a log (stderr / aggregator / Sentry) for
 * any error that came out of GitHub. The `octokit` package's `request-error`
 * dumps failed-request headers into the thrown `Error.message` — that includes
 * `Authorization: Bearer …`, which is exactly the kind of credential we never
 * want in a log. We walk the error and its most common attached fields,
 * passing every string through `sanitize()` before joining.
 *
 * The function is dependency-free (no I/O) and pure: easy to unit-test and
 * cheap to call from any error-handling layer.
 *
 * @example
 *   try {
 *     await client.repos.get({ owner, repo });
 *   } catch (err) {
 *     console.error('[github]', summarizeGitHubError(err, { owner, name }));
 *     throw err;
 *   }
 */
export function summarizeGitHubError(err: unknown, id?: RepoId): string {
  const e = err as {
    name?: string;
    status?: number;
    message?: string;
  };
  const status = typeof e?.status === 'number' ? e.status : undefined;
  const name = e?.name ?? 'Error';
  // `err.message` is the field most likely to leak — Octokit's request-error
  // shoves raw headers in there.
  const msg = sanitize(typeof e?.message === 'string' ? e.message : String(err));
  const idPart = id ? ` for ${id.owner}/${id.name}` : '';
  if (status !== undefined) {
    return `[${name}] status=${status}${idPart}: ${msg}`;
  }
  return `[${name}]${idPart}: ${msg}`;
}
