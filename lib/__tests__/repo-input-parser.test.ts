import { describe, it, expect } from 'vitest';
import { parseRepoUrls } from '../repo-input-parser';

/**
 * IF-12-01 — multi-URL parser. Pure function; covers separator mixes, full
 * URLs (incl. extra path), dedupe, invalid tokens, and single-URL back-compat.
 */

describe('parseRepoUrls', () => {
  it('parses a single owner/name (UC-01-01 back-compat)', () => {
    const r = parseRepoUrls('facebook/react');
    expect(r.repos).toEqual([{ owner: 'facebook', name: 'react', raw: 'facebook/react' }]);
    expect(r.errors).toEqual([]);
    expect(r.duplicates).toEqual([]);
  });

  it('splits on a mix of separators (comma, semicolon, space, newline, tab)', () => {
    const r = parseRepoUrls('a/b, c/d; e/f\ng/h\ti/j');
    expect(r.repos.map((x) => `${x.owner}/${x.name}`)).toEqual([
      'a/b',
      'c/d',
      'e/f',
      'g/h',
      'i/j',
    ]);
    expect(r.errors).toEqual([]);
  });

  it('collapses runs of separators and skips empty tokens', () => {
    const r = parseRepoUrls('  a/b ,,  ; \n\n c/d  ');
    expect(r.repos.map((x) => `${x.owner}/${x.name}`)).toEqual(['a/b', 'c/d']);
  });

  it('parses full GitHub URLs, .git suffix, and URLs with extra path', () => {
    const r = parseRepoUrls(
      'https://github.com/a/b https://github.com/c/d.git https://github.com/e/f/tree/main',
    );
    expect(r.repos.map((x) => `${x.owner}/${x.name}`)).toEqual(['a/b', 'c/d', 'e/f']);
    expect(r.errors).toEqual([]);
  });

  it('strips backtick wrapping', () => {
    const r = parseRepoUrls('`a/b`');
    expect(r.repos.map((x) => `${x.owner}/${x.name}`)).toEqual(['a/b']);
  });

  it('de-dupes by owner/name (case-insensitive), first wins', () => {
    const r = parseRepoUrls('a/b, A/B, a/b, c/d');
    expect(r.repos.map((x) => `${x.owner}/${x.name}`)).toEqual(['a/b', 'c/d']);
    expect(r.duplicates).toEqual(['A/B', 'a/b']);
  });

  it('collects errors for invalid tokens without dropping valid ones', () => {
    const r = parseRepoUrls('a/b, 12345, notaslug, c/d');
    expect(r.repos.map((x) => `${x.owner}/${x.name}`)).toEqual(['a/b', 'c/d']);
    const bad = r.errors.map((e) => e.raw).sort();
    expect(bad).toEqual(['12345', 'notaslug']);
    expect(r.errors.find((e) => e.raw === '12345')!.reason).toMatch(/数字/);
    expect(r.errors.find((e) => e.raw === 'notaslug')!.reason).toMatch(/\//);
  });

  it('handles empty / whitespace-only input', () => {
    expect(parseRepoUrls('')).toEqual({ repos: [], errors: [], duplicates: [] });
    expect(parseRepoUrls('   \n\t ')).toEqual({ repos: [], errors: [], duplicates: [] });
  });

  it('strips a leading BOM', () => {
    const r = parseRepoUrls('﻿a/b');
    expect(r.repos.map((x) => `${x.owner}/${x.name}`)).toEqual(['a/b']);
  });

  it('rejects a too-short token with a friendly reason', () => {
    const r = parseRepoUrls('x');
    expect(r.repos).toEqual([]);
    expect(r.errors[0]!.reason).toMatch(/太短/);
  });

  it('ignores stray shell line-continuation backslashes (not invalid)', () => {
    // Pasted from a multi-line shell command with trailing ` \`.
    const r = parseRepoUrls('anthropics/skills \\\nanthropics/claude-plugins-official \\\n');
    expect(r.repos.map((x) => `${x.owner}/${x.name}`)).toEqual([
      'anthropics/skills',
      'anthropics/claude-plugins-official',
    ]);
    // The `\` tokens are skipped silently — NOT reported as invalid.
    expect(r.errors).toEqual([]);
  });

  it('ignores symbol-only tokens generally (|, >, -, .)', () => {
    const r = parseRepoUrls('a/b | c/d > \\ - .');
    expect(r.repos.map((x) => `${x.owner}/${x.name}`)).toEqual(['a/b', 'c/d']);
    expect(r.errors).toEqual([]);
  });
});
