// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setUserRoot } from '../path';
import { runTagDoctorScan } from '../tag-doctor';

const CAP = 500; // mirrors `MAX_ISSUES_PER_CATEGORY` in lib/tag-doctor.ts

// tag-doctor depends on repo-store + taxonomy + tax-bucket-fix + tax-reconcile
// — we stub listRepos + loadTaxonomy per test to keep the harness minimal
// (the integration points are exercised separately by the underlying
// scanners' own tests).
vi.mock('../repo-store', () => ({
  listRepos: vi.fn(),
}));
vi.mock('../taxonomy', () => ({
  loadTaxonomy: vi.fn(),
}));

import { listRepos } from '../repo-store';
import { loadTaxonomy } from '../taxonomy';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'curio-tag-doctor-'));
  setUserRoot(dir);
  vi.clearAllMocks();
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function mkRepos(repos: { slug: string; tags: unknown }[]) {
  return repos;
}

describe('runTagDoctorScan', () => {
  it('returns a clean report when there are no repos', async () => {
    vi.mocked(listRepos).mockResolvedValue([] as never);
    vi.mocked(loadTaxonomy).mockResolvedValue({
      tags: [],
      dim: {},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    const report = await runTagDoctorScan();
    expect(report.scannedCount).toBe(0);
    expect(report.totalIssues).toBe(0);
    expect(report.categories).toHaveLength(2);
    expect(report.categories.every((c) => c.total === 0)).toBe(true);
  });

  it('emits misbucketed issues for tags that sit in the wrong bucket', async () => {
    vi.mocked(listRepos).mockResolvedValue(
      mkRepos([
        {
          slug: 'a/b',
          // `d-ai` is canonically in `domain` but the repo puts it in `shape`.
          tags: { shape: ['d-ai'], modality: [], task: [], domain: [], industry: [] },
        },
      ]) as never,
    );
    vi.mocked(loadTaxonomy).mockResolvedValue({
      tags: [{ slug: 'd-ai', dimension: 'domain' }],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      dim: {} as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const report = await runTagDoctorScan();
    const misb = report.categories.find((c) => c.category === 'misbucketed')!;
    expect(misb.total).toBe(1);
    expect(misb.issues[0]!.repoSlug).toBe('a/b');
    expect(misb.issues[0]!.dim).toBe('domain');
    expect(misb.issues[0]!.detail).toContain('shape → domain');
  });

  it('emits orphan issues for tags absent from the merged taxonomy', async () => {
    vi.mocked(listRepos).mockResolvedValue(
      mkRepos([
        {
          slug: 'a/b',
          tags: {
            shape: ['s-ai'],
            modality: ['orphan-mod'],
            task: [],
            domain: [],
            industry: [],
          },
        },
      ]) as never,
    );
    vi.mocked(loadTaxonomy).mockResolvedValue({
      tags: [{ slug: 's-ai', dimension: 'shape' }],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      dim: {} as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const report = await runTagDoctorScan();
    const orph = report.categories.find((c) => c.category === 'orphan')!;
    expect(orph.total).toBe(1);
    expect(orph.issues[0]!.repoSlug).toBe('a/b');
    expect(orph.issues[0]!.dim).toBe('modality');
    expect(orph.issues[0]!.detail).toContain('orphan-mod');
  });

  it('caps each category at the issue ceiling', async () => {
    const bigRepos = Array.from({ length: CAP + 10 }, (_, i) => ({
      slug: `r/${i}`,
      tags: { shape: ['orphan-shared'], modality: [], task: [], domain: [], industry: [] },
    }));
    vi.mocked(listRepos).mockResolvedValue(bigRepos as never);
    vi.mocked(loadTaxonomy).mockResolvedValue({
      tags: [],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      dim: {} as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const report = await runTagDoctorScan();
    const orph = report.categories.find((c) => c.category === 'orphan')!;
    expect(orph.total).toBe(CAP + 10);
    expect(orph.issues).toHaveLength(CAP);
  });

  it('keeps the report going when one category throws', async () => {
    // Force the misbucketed scanner to throw by giving it something the
    // underlying scanner interprets as malformed — a defensive `try/catch`
    // exists at the runTagDoctorScan boundary; here we simulate by
    // mocking loadTaxonomy to throw on the second call. Easier: stub the
    // orphan scanner indirectly by feeding an actually broken tag object
    // (passing a non-object) — but rebucketTags is robust to most shapes,
    // so we exercise the catch by stubbing console.error and forcing a
    // category to throw via the known-bad input path: listRepos returning
    // a repo whose `tags` is undefined triggers a TypeError inside
    // rebucketTags since it calls .shape / .modality / etc. Even safer:
    // pass `null` for tags — that throws.
    vi.mocked(listRepos).mockResolvedValue([
      { slug: 'broken/a', tags: null },
      { slug: 'ok/b', tags: { shape: [], modality: [], task: [], domain: [], industry: [] } },
    ] as never);
    vi.mocked(loadTaxonomy).mockResolvedValue({
      tags: [],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      dim: {} as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    // Suppress the noise from the configured console.error.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const report = await runTagDoctorScan();
    expect(report.categories).toHaveLength(2);
    // The misbucketed scanner swallows its own exception -> empty bucket.
    const misb = report.categories.find((c) => c.category === 'misbucketed')!;
    expect(misb.total).toBe(0);
    expect(errorSpy).toHaveBeenCalled();
  });
});
