import { Octokit } from '@octokit/rest';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { parseGitHubUrl, type RepoId } from './path';
import { sanitize } from './log-sanitizer';

/**
 * GitHub metadata fetcher. Default scraper for repo-mind.
 *
 * Output conforms to the `ScraperOutput` contract from the project README,
 * so a custom CLI scraper can drop in at `scripts/scraper/index.js` and
 * `lib/scraper.ts` will shell out to it instead.
 */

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
  readme: string; // first 2000 chars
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
    requestOpts.fetch = ((url: any, init: any = {}) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      undiciFetch(url as any, { ...init, dispatcher } as any)) as typeof undiciFetch;
  }
  return new Octokit({
    auth,
    userAgent: 'gh-curio',
    request: requestOpts,
  });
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

/** Read the first 2KB of a base64-encoded README, decoded as UTF-8. */
function decodeReadme(b64: string): string {
  const buf = Buffer.from(b64.replace(/\n/g, ''), 'base64');
  return buf.toString('utf8');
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
      const e = err as { status: number; headers?: { 'x-ratelimit-remaining'?: string; 'x-ratelimit-reset'?: string } };
      if (e.status === 404) throw new GitHubNotFoundError(id);
      if (e.status === 403 || e.status === 429) {
        const reset = e.headers?.['x-ratelimit-reset']
          ? new Date(Number(e.headers['x-ratelimit-reset']) * 1000)
          : new Date(Date.now() + 60_000);
        throw new GitHubRateLimitError(reset);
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
        readme = decodeReadme(content).slice(0, 2000);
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
