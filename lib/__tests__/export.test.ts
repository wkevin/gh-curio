import { describe, it, expect } from 'vitest';
import {
  parseExportFormat,
  exportFilename,
  reposToCsv,
  reposToJson,
  formatFromRequest,
  csvCell,
} from '../export';
import type { RepoFrontmatter } from '../frontmatter';

/**
 * Unit tests for `lib/export.ts`. The route handler at
 * `app/api/export/route.ts` is a thin shell over these helpers, so the
 * meaningful logic (CSV escaping, JSON envelope shape, filename/format
 * resolution) is exercised here without standing up a Next.js runtime.
 */

/** Build a minimal-but-realistic `RepoFrontmatter` with the fields the
 *  CSV projection actually reads. Tests override individual fields per
 *  case rather than re-deriving the whole object every time. */
function fm(overrides: Partial<RepoFrontmatter> = {}): RepoFrontmatter {
  return {
    slug: 'facebook/react',
    url: 'https://github.com/facebook/react',
    title: 'React',
    description: '',
    stars: 128000,
    forks: 26000,
    watchers: 6700,
    openIssues: 1500,
    defaultBranch: 'main',
    language: 'JavaScript',
    languages: { JavaScript: 80000, TypeScript: 1200 },
    license: 'MIT',
    createdAt: '2013-05-24T00:00:00Z',
    pushedAt: '2025-06-20T00:00:00Z',
    fetchedAt: '2026-07-01T00:00:00Z',
    sizeKB: 1024,
    topics: ['javascript', 'typescript', 'ui'],
    readme: '',
    tags: { shape: ['lib'], modality: [], task: [], 'domain': [], industry: [] },
    reviewStatus: 'reading',
    priority: 'P1',
    confidence: 'high',
    personalRating: 5,
    relatedRepos: [],
    references: [],
    ...overrides,
  };
}

describe('parseExportFormat', () => {
  it('defaults missing/empty to json', () => {
    expect(parseExportFormat(null)).toBe('json');
    expect(parseExportFormat(undefined)).toBe('json');
    expect(parseExportFormat('')).toBe('json');
  });

  it('defaults unrecognized values to json (no passthrough)', () => {
    expect(parseExportFormat('xml')).toBe('json');
    expect(parseExportFormat('yaml')).toBe('json');
    expect(parseExportFormat('parquet')).toBe('json');
  });

  it('accepts csv and json case-insensitively', () => {
    expect(parseExportFormat('csv')).toBe('csv');
    expect(parseExportFormat('CSV')).toBe('csv');
    expect(parseExportFormat('Csv')).toBe('csv');
    expect(parseExportFormat(' json ')).toBe('json');
    expect(parseExportFormat('JSON')).toBe('json');
  });
});

describe('exportFilename', () => {
  it('uses YYYY-MM-DD in server local time and the requested extension', () => {
    // Pick a fixed date to make the test timezone-independent.
    const d = new Date(2026, 6, 3, 12, 0, 0); // local 2026-07-03
    expect(exportFilename('csv', d)).toBe('gh-curio-repos-2026-07-03.csv');
    expect(exportFilename('json', d)).toBe('gh-curio-repos-2026-07-03.json');
  });

  it('zero-pads single-digit months and days', () => {
    const d = new Date(2026, 0, 5, 12, 0, 0); // local 2026-01-05
    expect(exportFilename('csv', d)).toBe('gh-curio-repos-2026-01-05.csv');
  });
});

describe('formatFromRequest', () => {
  it('reads format from the URL search params', () => {
    const req = new Request('http://localhost/api/export?format=csv');
    expect(formatFromRequest(req)).toBe('csv');
  });

  it('defaults to json when format is missing', () => {
    const req = new Request('http://localhost/api/export');
    expect(formatFromRequest(req)).toBe('json');
  });

  it('defaults to json for an unknown format value', () => {
    const req = new Request('http://localhost/api/export?format=parquet');
    expect(formatFromRequest(req)).toBe('json');
  });
});

describe('csvCell', () => {
  it('emits empty string for null and undefined', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('emits empty string for non-finite numbers (NaN, Infinity)', () => {
    // Excel can't parse `NaN`; better a blank cell than a poison pill.
    expect(csvCell(Number.NaN)).toBe('');
    expect(csvCell(Number.POSITIVE_INFINITY)).toBe('');
    expect(csvCell(Number.NEGATIVE_INFINITY)).toBe('');
  });

  it('renders finite numbers as plain text (no quoting)', () => {
    expect(csvCell(0)).toBe('0');
    expect(csvCell(128000)).toBe('128000');
    expect(csvCell(-1)).toBe('-1');
    expect(csvCell(1.5)).toBe('1.5');
  });

  it('leaves the empty string bare (no superfluous "")', () => {
    // The empty string should NOT be `""""` — that's misleading.
    expect(csvCell('')).toBe('');
  });

  it('quotes any non-empty string', () => {
    expect(csvCell('react')).toBe('"react"');
  });

  it('escapes embedded double quotes by doubling them (RFC 4180)', () => {
    expect(csvCell('he said "hi"')).toBe('"he said ""hi"""');
  });

  it('escapes commas, newlines, and CR characters by quoting', () => {
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell('line1\r\nline2')).toBe('"line1\r\nline2"');
  });

  it('joins array of primitives with `;` and quotes the joined result', () => {
    expect(csvCell(['ui', 'framework'])).toBe('"ui;framework"');
    expect(csvCell([])).toBe('');
  });

  it('JSON-stringifies nested objects', () => {
    const obj = { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' };
    // The whole string gets quoted (contains `:` and `{`), and embedded
    // double-quotes are doubled.
    const out = csvCell(obj);
    expect(out.startsWith('"')).toBe(true);
    expect(out.endsWith('"')).toBe(true);
    expect(out).toContain('""slug""');
  });
});

describe('reposToCsv', () => {
  it('emits header-only for an empty input', () => {
    const out = reposToCsv([]);
    const lines = out.split('\r\n');
    // Header + trailing CRLF → ends with '' (empty after split on CRLF).
    expect(lines.length).toBe(2);
    expect(lines[1]).toBe('');
    expect(lines[0]).toContain('slug');
    expect(lines[0]).toContain('tag_domain_app');
    expect(lines[0]).toContain('readme');
  });

  it('emits header + one CRLF-terminated row per repo', () => {
    const out = reposToCsv([fm()]);
    const lines = out.split('\r\n');
    // header + 1 row + trailing ''
    expect(lines.length).toBe(3);
    expect(lines[2]).toBe('');
  });

  it('column order is stable and starts with slug,title,url,stars', () => {
    const header = reposToCsv([fm()]).split('\r\n')[0];
    const cols = header.split(',');
    expect(cols[0]).toBe('"slug"');
    expect(cols[1]).toBe('"title"');
    expect(cols[2]).toBe('"url"');
    expect(cols[3]).toBe('"stars"');
  });

  it('renders tag buckets as four separate semicolon-joined columns', () => {
    const row = fm({
      tags: {
        shape: ['lib', 'framework'],
        modality: ['text'],
        task: ['generation'],
        'domain': ['web-ui'],
        industry: [],
      },
    });
    const out = reposToCsv([row]);
    const dataLine = out.split('\r\n')[1];
    expect(dataLine).toContain('"lib;framework"');
    expect(dataLine).toContain('"text"');
    expect(dataLine).toContain('"generation"');
    expect(dataLine).toContain('"web-ui"');
  });

  it('escapes tricky values in the title and description columns', () => {
    const row = fm({
      title: 'He said "wow", then ran',
      description: 'a,b,c\nnewline',
    });
    const out = reposToCsv([row]);
    const dataLine = out.split('\r\n')[1];
    // The title cell escapes the comma by quoting, and doubles the
    // inner double-quote.
    expect(dataLine).toContain('"He said ""wow"", then ran"');
    // The description cell is a string with a comma + a newline, so the
    // whole multiline string must be inside one set of quotes.
    expect(dataLine).toContain('"a,b,c\nnewline"');
  });

  it('keeps embedded newlines inside the quoted cell (so the row stays a single CRLF-terminated record)', () => {
    const row = fm({ description: 'first\nsecond\nthird' });
    const out = reposToCsv([row]);
    // Even though the description contains two `\n` characters, only one
    // header row + one data row + trailing CRLF should be present after
    // splitting on the RFC 4180 line separator `\r\n`.
    const lines = out.split('\r\n');
    expect(lines.length).toBe(3); // header / row / ''
    // The whole multiline description is preserved inside the quoted cell
    // — the column doesn't split the row.
    expect(lines[1]).toContain('"first\nsecond\nthird"');
  });

  it('JSON-stringifies the structured fields (references, llmSuggestedTags, languages)', () => {
    const row = fm({
      languages: { JavaScript: 10 },
      references: [{ label: 'docs', url: 'https://example.com' }],
      llmSuggestedTags: [
        { slug: 'lib', dimension: 'shape', confidence: 0.9, rationale: 'r' },
      ],
    });
    const out = reposToCsv([row]);
    // The structured columns surface as JSON strings — we don't try to
    // flatten them. Confirms at least that the values are quoted+escaped
    // (the embedded `"` in the JSON becomes `""`).
    expect(out).toContain('""slug"":""lib""');
    expect(out).toContain('{""label"":""docs""');
  });
});

describe('reposToJson', () => {
  it('wraps the input array with exportedAt, format, count', () => {
    const out = reposToJson([], new Date('2026-07-03T00:00:00Z'));
    expect(out.format).toBe('json');
    expect(out.count).toBe(0);
    expect(out.repos).toEqual([]);
    expect(out.exportedAt).toBe('2026-07-03T00:00:00.000Z');
  });

  it('preserves the input repos array verbatim', () => {
    const repos = [fm()];
    const out = reposToJson(repos);
    expect(out.count).toBe(1);
    expect(out.repos).toBe(repos); // same reference — caller already has the array
  });
});
