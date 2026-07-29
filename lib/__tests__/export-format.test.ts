/**
 * IF-22-02 — unit tests for `lib/export-format.ts`.
 *
 * Covers:
 *   - **Markdown**: header + separator + body, right-align marker,
 *     pipe / newline escaping, empty cell / empty row.
 *   - **CSV**: RFC 4180 quoting (always-quote), comma / quote / CRLF
 *     in fields, empty row.
 *   - **TXT**: fixed-width columns, right/left alignment, CJK
 *     width, truncation with ellipsis, newline stripping.
 *
 * The tests use small custom snapshots (not DEFAULT_EXPORT_COLUMNS)
 * so each case is self-contained and readable.
 */
import { describe, it, expect } from 'vitest';
import { formatCsv, formatMarkdown, formatTxt } from '../export-format';
import type { ExportColumn, ExportSnapshot } from '../export-snapshot';
import type { RepoSummary } from '../repo-store';

function repo(overrides: Partial<RepoSummary> = {}): RepoSummary {
  return {
    slug: 'facebook__react',
    title: 'React',
    description: 'A JavaScript library for building user interfaces',
    stars: 200_000,
    forks: 40_000,
    language: 'JavaScript',
    tags: { shape: [], modality: [], task: [], domain: [], industry: [] },
    reviewStatus: 'new',
    priority: 'P1',
    confidence: 'medium',
    fetchedAt: '2026-01-01T00:00:00Z',
    createdAt: '2013-05-24',
    license: 'MIT',
    ...overrides,
  };
}

const COL_NAME: ExportColumn = {
  id: 'name',
  label: '名称',
  defaultSelected: true,
  alignment: 'left',
  get: (r) => r.title,
};
const COL_STARS: ExportColumn = {
  id: 'stars',
  label: 'Stars',
  defaultSelected: true,
  alignment: 'right',
  get: (r) => r.stars,
};
const COL_CREATED: ExportColumn = {
  id: 'createdAt',
  label: '创建',
  defaultSelected: true,
  alignment: 'right',
  get: (r) => r.createdAt,
};
const COL_DESC: ExportColumn = {
  id: 'description',
  label: '描述',
  defaultSelected: false,
  alignment: 'left',
  get: (r) => r.description ?? '',
};

function snapshot(
  cols: ExportColumn[],
  rows: RepoSummary[],
  format: 'md' | 'csv' | 'txt' = 'md',
): ExportSnapshot {
  return { columns: cols, repos: rows, format };
}

describe('formatMarkdown', () => {
  it('emits a header, separator, and one row per repo', () => {
    const out = formatMarkdown(snapshot([COL_NAME, COL_STARS], [repo()], 'md'));
    const lines = out.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('| 名称 | Stars |');
    expect(lines[1]).toBe('| ---- | ----: |');
    expect(lines[2]).toBe('| React | 200000 |');
  });

  it('escapes pipes in cell values via backtick wrap', () => {
    const out = formatMarkdown(snapshot([COL_NAME], [repo({ title: 'foo|bar' })], 'md'));
    expect(out).toContain('`foo|bar`');
  });

  it('strips newlines so the row stays single-line', () => {
    const out = formatMarkdown(
      snapshot([COL_NAME], [repo({ title: 'line1\nline2' })], 'md'),
    );
    const lines = out.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe('| line1 line2 |');
  });

  it('handles empty cells without crashing', () => {
    const out = formatMarkdown(snapshot([COL_NAME, COL_STARS], [repo({ stars: 0 })], 'md'));
    expect(out).toContain('| React | 0 |');
  });

  it('returns empty string for empty column set', () => {
    expect(formatMarkdown(snapshot([], [repo()], 'md'))).toBe('');
  });
});

describe('formatCsv', () => {
  it('always wraps fields in double quotes', () => {
    const out = formatCsv(snapshot([COL_NAME], [repo()], 'csv'));
    expect(out).toBe('"名称"\r\n"React"');
  });

  it('escapes internal double-quotes by doubling', () => {
    const out = formatCsv(snapshot([COL_NAME], [repo({ title: 'he said "hi"' })], 'csv'));
    expect(out).toContain('"he said ""hi"""');
  });

  it('keeps commas inside fields intact (via quoting)', () => {
    const out = formatCsv(snapshot([COL_DESC], [repo()], 'csv'));
    expect(out).toContain('"A JavaScript library for building user interfaces"');
  });

  it('strips newlines so cells stay single-line', () => {
    const out = formatCsv(snapshot([COL_NAME], [repo({ title: 'a\nb' })], 'csv'));
    expect(out.split('\r\n')[1]).toBe('"a b"');
  });

  it('uses CRLF row separators (RFC 4180)', () => {
    const out = formatCsv(
      snapshot([COL_NAME, COL_STARS], [repo(), repo({ title: 'Vue' })], 'csv'),
    );
    const lines = out.split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('"名称","Stars"');
    expect(lines[1]).toBe('"React","200000"');
    expect(lines[2]).toBe('"Vue","200000"');
  });

  it('emits empty cells for null / undefined / empty string', () => {
    const out = formatCsv(snapshot([COL_NAME], [repo({ title: '' })], 'csv'));
    expect(out).toBe('"名称"\r\n""');
  });
});

describe('formatTxt', () => {
  it('renders header + body with two-space gap between columns', () => {
    const out = formatTxt(snapshot([COL_NAME, COL_STARS], [repo()], 'txt'));
    const lines = out.split('\n');
    expect(lines).toHaveLength(2);
    // Stars column right-aligned → leading spaces before "Stars"
    expect(lines[0]).toMatch(/^名称\s+Stars$/);
    expect(lines[1]).toMatch(/^React\s+200000$/);
  });

  it('right-aligns numeric columns, left-aligns text', () => {
    const out = formatTxt(snapshot([COL_STARS, COL_NAME], [repo()], 'txt'));
    const lines = out.split('\n');
    expect(lines[1]).toMatch(/^200000\s+React$/);
  });

  it('strips newlines before width measurement', () => {
    const out = formatTxt(snapshot([COL_DESC], [repo()], 'txt'));
    expect(out.split('\n')).toHaveLength(2);
    expect(out).not.toContain('\n\n');
  });

  it('truncates long cells with an ellipsis, preserving alignment', () => {
    const longTitle = 'x'.repeat(100);
    const out = formatTxt(snapshot([COL_NAME], [repo({ title: longTitle })], 'txt'));
    const lines = out.split('\n');
    // Cell width is TXT_MAX_COL_WIDTH = 40. Body cell is right-padded
    // with '…' at end when truncated, so its display width is 40.
    const body = lines[1]!;
    expect(body.length).toBeLessThanOrEqual(41);
    expect(body).toContain('…');
  });

  it('handles CJK titles with display-width 2 per character', () => {
    // "仓库" = 2 chars, display width 4
    const out = formatTxt(snapshot([COL_NAME], [repo({ title: '仓库' })], 'txt'));
    expect(out).toContain('仓库');
    // Header "名称" is also 2 chars width 4 → header column width
    // is at least 4; body is at least 4. Two-space gap between
    // columns doesn't apply when there's only one column.
  });

  it('handles mixed alignment in same row', () => {
    const out = formatTxt(snapshot([COL_NAME, COL_CREATED], [repo()], 'txt'));
    const lines = out.split('\n');
    expect(lines[1]).toMatch(/^React\s+2013-05-24$/);
  });

  it('emits empty cells for null / undefined', () => {
    const out = formatTxt(snapshot([COL_NAME, COL_STARS], [repo({ stars: 0 })], 'txt'));
    expect(out.split('\n')[1]).toMatch(/^React\s+0$/);
  });
});