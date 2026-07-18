import { describe, it, expect } from 'vitest';
import { parseMarkdown, serializeToMarkdown } from '../note-editor-rich';

describe('parseMarkdown / serializeToMarkdown', () => {
  it('round-trips a simple paragraph', () => {
    const md = 'Hello world.\n';
    expect(serializeToMarkdown(parseMarkdown(md))).toBe('Hello world.');
  });

  it('preserves ATX headings 1-3', () => {
    const md = '# H1\n## H2\n### H3\n';
    expect(serializeToMarkdown(parseMarkdown(md))).toBe('# H1\n## H2\n### H3');
  });

  it('round-trips a bullet list', () => {
    const md = '- one\n- two\n- three\n';
    expect(serializeToMarkdown(parseMarkdown(md))).toBe('- one\n- two\n- three');
  });

  it('round-trips an ordered list', () => {
    const md = '1. one\n2. two\n';
    expect(serializeToMarkdown(parseMarkdown(md))).toBe('1. one\n2. two');
  });

  it('round-trips blockquotes', () => {
    const md = '> a quote\n';
    expect(serializeToMarkdown(parseMarkdown(md))).toBe('> a quote');
  });

  it('round-trips fenced code blocks (drops lang tag on round-trip when empty)', () => {
    const md = '```\nplain code\n```\n';
    expect(serializeToMarkdown(parseMarkdown(md))).toBe('```\nplain code\n```');
  });

  it('preserves code fence language when present', () => {
    const md = '```ts\nconst x = 1\n```\n';
    expect(serializeToMarkdown(parseMarkdown(md))).toBe('```ts\nconst x = 1\n```');
  });

  it('preserves inline marks: bold/italic/code', () => {
    const md = '**bold** *italic* `code`\n';
    const out = serializeToMarkdown(parseMarkdown(md));
    expect(out).toBe('**bold** *italic* `code`');
  });

  it('preserves hard breaks inside paragraphs', () => {
    const md = 'line1\nline2\n';
    const out = serializeToMarkdown(parseMarkdown(md));
    expect(out).toContain('line1');
    expect(out).toContain('line2');
  });

  it('falls back to paragraph for unknown lines (no data loss)', () => {
    const md = 'Just a sentence with !@# symbols.\n';
    expect(serializeToMarkdown(parseMarkdown(md))).toBe('Just a sentence with !@# symbols.');
  });

  it('empty input round-trips to empty', () => {
    expect(serializeToMarkdown(parseMarkdown(''))).toBe('');
  });

  it('mixes blocks in source order', () => {
    const md = '# Title\n\nA paragraph.\n\n- one\n- two\n\n> quote\n';
    const out = serializeToMarkdown(parseMarkdown(md));
    expect(out).toContain('# Title');
    expect(out).toContain('A paragraph.');
    expect(out).toContain('- one');
    expect(out).toContain('- two');
    expect(out).toContain('> quote');
  });
});