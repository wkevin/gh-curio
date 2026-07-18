import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getRepo, type RepoDoc } from '@/lib/repo-store';
import { loadTaxonomy } from '@/lib/taxonomy';
import { TagChip } from '@/components/tag-chip';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import type { ClientTag as Tag } from '@/lib/taxonomy-schema';

/**
 * UC-01-06 — side-by-side repo comparison.
 *
 * Reached from the home list's "对比" bar (see `components/repo-explorer.tsx`),
 * which serialises the selected slugs into `?slug=a&slug=b…`. Each field is a
 * row; each repo a column, so the values line up horizontally for a fast diff.
 *
 * The selection itself is a transient, sessionStorage-backed set on the client
 * (cleared when the browser closes) — this page is stateless and just renders
 * whatever slugs the URL carries. We cap at 4 columns to keep the table
 * readable; extra slugs are dropped (and noted).
 */
export const dynamic = 'force-dynamic';

const MAX_COLS = 4;

type SearchParams = Promise<{ slug?: string | string[] }>;

function formatDate(iso: string | undefined | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function topLanguages(langs: Record<string, number> | undefined, n = 3): string {
  if (!langs) return '—';
  const entries = Object.entries(langs).sort((a, b) => b[1] - a[1]).slice(0, n);
  if (entries.length === 0) return '—';
  return entries.map(([k]) => k).join(', ');
}

function noteSummary(body: string | undefined): string {
  if (!body) return '—';
  const stripped = body.replace(/[#>*`_-]/g, '').replace(/\s+/g, ' ').trim();
  if (!stripped) return '—';
  return stripped.length > 160 ? stripped.slice(0, 160) + '…' : stripped;
}

export default async function ComparePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const rawSlugs = sp.slug ? (Array.isArray(sp.slug) ? sp.slug : [sp.slug]) : [];
  // De-dupe, preserve order, cap at MAX_COLS.
  const seen = new Set<string>();
  const slugs: string[] = [];
  for (const s of rawSlugs) {
    if (!seen.has(s)) {
      seen.add(s);
      slugs.push(s);
    }
  }
  const dropped = slugs.length > MAX_COLS ? slugs.length - MAX_COLS : 0;
  const picked = slugs.slice(0, MAX_COLS);

  const [taxonomy, ...maybeRepos] = await Promise.all([
    loadTaxonomy(),
    ...picked.map((s) => getRepo(s)),
  ]);
  const repos = maybeRepos.filter((r): r is RepoDoc => r != null);

  const tagMap: Record<string, Pick<Tag, 'slug' | 'name_i18n'>> = {};
  for (const t of taxonomy.tags) tagMap[`${t.dimension}:${t.slug}`] = { slug: t.slug, name_i18n: t.name_i18n };

  return (
    <div className="mx-auto max-w-screen-2xl px-6 py-10">
      <header className="mb-6 flex items-center gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none"
        >
          <ArrowLeft className="h-4 w-4" />
          返回列表
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">对比 {repos.length} 个仓库</h1>
      </header>

      {repos.length < 2 ? (
        <div className="rounded-xl border bg-card p-12 text-center">
          <h2 className="text-lg font-semibold">需要至少 2 个仓库才能对比</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            回到列表页，在卡片右上角勾选 2–4 个仓库，再点「对比」。
          </p>
        </div>
      ) : (
        <>
          {dropped > 0 && (
            <p className="mb-3 text-xs text-amber-600 dark:text-amber-400">
              最多对比 {MAX_COLS} 个，已忽略多出的 {dropped} 个。
            </p>
          )}
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/40">
                  <th className="w-32 p-3 text-left font-medium text-muted-foreground">字段</th>
                  {repos.map((r) => (
                    <th key={r.slug} className="p-3 text-left align-bottom">
                      <Link href={`/repos/${r.slug}`} className="font-mono font-semibold hover:underline">
                        {r.title}
                      </Link>
                      <div className="truncate font-mono text-xs font-normal text-muted-foreground">
                        {r.slug}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <Row label="Stars" repos={repos} render={(r) => r.stars.toLocaleString('en-US')} />
                <Row label="Forks" repos={repos} render={(r) => (r.forks ?? 0).toLocaleString('en-US')} />
                <Row label="Watchers" repos={repos} render={(r) => (r.watchers ?? 0).toLocaleString('en-US')} />
                <Row label="Open Issues" repos={repos} render={(r) => (r.openIssues ?? 0).toLocaleString('en-US')} />
                <Row label="主语言" repos={repos} render={(r) => r.language ?? '—'} />
                <Row label="语言分布" repos={repos} render={(r) => topLanguages(r.languages)} />
                <Row
                  label="Topics"
                  repos={repos}
                  render={(r) => (r.topics && r.topics.length ? r.topics.slice(0, 6).join(', ') : '—')}
                />
                <Row label="License" repos={repos} render={(r) => (r.license ?? '—').toString().toUpperCase()} />
                <Row
                  label="体积"
                  repos={repos}
                  render={(r) => (r.sizeKB != null && r.sizeKB > 0 ? `${(r.sizeKB / 1024).toFixed(1)} MB` : '—')}
                />
                <Row label="创建时间" repos={repos} render={(r) => formatDate(r.createdAt)} />
                <Row label="推送时间" repos={repos} render={(r) => formatDate(r.pushedAt)} />
                <Row label="个人评分" repos={repos} render={(r) => (r.personalRating != null ? `★ ${r.personalRating}` : '—')} />
                <Row label="优先级" repos={repos} render={(r) => r.priority} />
                <Row label="复核状态" repos={repos} render={(r) => r.reviewStatus} />
                <tr className="border-b align-top">
                  <td className="p-3 font-medium text-muted-foreground">Tags</td>
                  {repos.map((r) => {
                    const tags: { dim: Dimension; slug: string }[] = [];
                    for (const dim of ALL_DIMS) for (const slug of r.tags[dim] ?? []) tags.push({ dim, slug });
                    return (
                      <td key={r.slug} className="p-3">
                        {tags.length === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {tags.map((t) => (
                              <TagChip key={`${t.dim}:${t.slug}`} dimension={t.dim} slug={t.slug} tagMap={tagMap} showDim={false} />
                            ))}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
                <tr className="align-top">
                  <td className="p-3 font-medium text-muted-foreground">笔记摘要</td>
                  {repos.map((r) => (
                    <td key={r.slug} className="p-3 text-xs text-muted-foreground">
                      {noteSummary(r.body)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/** One comparison row: a label cell + one value cell per repo. */
function Row({
  label,
  repos,
  render,
}: {
  label: string;
  repos: RepoDoc[];
  render: (r: RepoDoc) => string;
}) {
  return (
    <tr className="border-b">
      <td className="p-3 font-medium text-muted-foreground">{label}</td>
      {repos.map((r) => (
        <td key={r.slug} className="p-3 tabular-nums">
          {render(r)}
        </td>
      ))}
    </tr>
  );
}
