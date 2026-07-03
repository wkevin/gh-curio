#!/usr/bin/env node
// @ts-check
/**
 * E2E scraper stub. `lib/scraper.ts` looks for `scripts/scraper/index.js`
 * at the project root and, if present, shells out to it instead of hitting
 * GitHub. Playwright's `globalSetup` copies THIS file to that location so
 * the E2E "add repo" flow doesn't depend on network access, the user's
 * GitHub token, or rate-limit headroom.
 *
 * Contract: see `lib/github.ts:RepoMeta`. We emit a deterministic stub for
 * whatever `owner/name` (or full URL) the action hands us. The owner/name
 * round-trip back into `url` is what `lib/scraper.ts:runCustomScraper`
 * validates, so we get that right and fill the rest with plausible values.
 */
'use strict';

const input = process.argv[2] ?? '';
const m = input.match(/^(?:https?:\/\/github\.com\/)?([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i);
if (!m) {
  console.error(`scraper-stub: cannot parse ${JSON.stringify(input)}`);
  process.exit(2);
}
const owner = m[1];
const name = m[2];
const repo = `${owner}/${name}`;

const out = {
  url: `https://github.com/${repo}`,
  title: repo,
  description: `E2E fixture for ${repo}`,
  stars: 42,
  forks: 7,
  watchers: 9,
  openIssues: 1,
  language: 'TypeScript',
  languages: { TypeScript: 9000, JavaScript: 1000 },
  license: 'MIT',
  createdAt: '2024-01-01T00:00:00Z',
  pushedAt: '2024-06-01T00:00:00Z',
  defaultBranch: 'main',
  topics: ['e2e', 'fixture'],
  sizeKB: 128,
  readme: `# ${repo}\n\nA short stub README so the LLM tagger has *something* to look at.`,
};

process.stdout.write(JSON.stringify(out));