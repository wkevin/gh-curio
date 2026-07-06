import Link from 'next/link';
import { ArrowRight, Sparkles, LayoutGrid, List, BookOpen } from 'lucide-react';
import { listReposAction } from '@/server/actions/repos';
import { getRepoSearchDocs } from '@/lib/repo-store';
import { loadTaxonomy } from '@/lib/taxonomy';
import {
  filterRepos,
  parseSelection,
  parseSort,
} from '@/lib/repo-filter';
import { RepoExplorer } from '@/components/repo-explorer';
import { TagFilterBar } from '@/components/tag-filter-bar';
import { OnboardingBanner } from '@/components/onboarding-banner';
import { getUiVisibility } from '@/lib/ui-visibility';
import { cn } from '@/lib/utils';

type SearchParams = Promise<{ tag?: string | string[]; view?: string; sort?: string }>;
type ViewMode = 'card' | 'list';

export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const view: ViewMode = sp.view === 'list' ? 'list' : 'card';
  const sort = parseSort(sp.sort);
  const [repos, taxonomy, searchDocs, ui] = await Promise.all([
    listReposAction(),
    loadTaxonomy(),
    getRepoSearchDocs(),
    getUiVisibility(),
  ]);

  // Pass taxonomy so parseSelection can expand 'include' / 'exclude' entries
  // to include their descendants at parse time.
  const { tags: tagSelection, state: filterState } = parseSelection(sp.tag, taxonomy);
  const filtered = filterRepos(repos, filterState);

  // Preserve tag filter when toggling between card and list views.
  const linkWith = (next: Partial<{ view: ViewMode }>) => {
    const params = new URLSearchParams();
    if (sp.tag) {
      const tags = Array.isArray(sp.tag) ? sp.tag : [sp.tag];
      for (const t of tags) params.append('tag', t);
    }
    if (next.view && next.view !== 'card') params.set('view', next.view);
    const qs = params.toString();
    return qs ? `/?${qs}` : '/';
  };

  return (
    <div className="mx-auto max-w-screen-2xl px-6 py-10">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">仓库</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {repos.length === 0
              ? '知识库还是空的，先添加一个 repo 吧。'
              : `共 ${repos.length} 个仓库，分布在 4 个 tag 维度。`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewToggle current={view} cardHref={linkWith({ view: 'card' })} listHref={linkWith({ view: 'list' })} />
          {/*
            M13-T1: toolbar "添加 repo" CTA hidden when
            `canAddRepo=false`. The OnboardingBanner stays (it's a
            docs-only preview card, not a destructive action); the
            toolbar button + empty-state CTA share the same gate.
          */}
          {ui.canAddRepo && (
            <Link
              href="/repos/new"
              className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none"
            >
              <Sparkles className="h-4 w-4" />
              添加 repo
            </Link>
          )}
        </div>
      </header>

      {repos.length === 0 ? (
        <>
          <OnboardingBanner />
          {ui.canAddRepo ? (
            <EmptyState />
          ) : (
            /*
             * canAddRepo=false: we still show the empty inventory row so
             * the user knows the data is reachable, but without a write
             * affordance. Falling back to a plain paragraph (no card,
             * no CTA) matches the "this UI is read-only" framing.
             */
            <p className="mt-2 text-sm text-muted-foreground">
              知识库是空的，但当前 config.uiVisibility.canAddRepo = false —
              新增 repo 的入口已被关闭。请在 data/config.json 启用该字段。
            </p>
          )}
        </>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          {/* Sidebar — sticky on lg+. Sticky depends on no ancestor having overflow: hidden. */}
          <aside className="lg:sticky lg:top-16 lg:self-start">
            <TagFilterBar
              tags={taxonomy.tags}
              selection={tagSelection}
              totalCount={repos.length}
              filteredCount={filtered.length}
            />
          </aside>

          <section>
            <RepoExplorer
              repos={filtered}
              searchDocs={searchDocs}
              view={view}
              sortBy={sort.by}
              sortOrder={sort.order}
            />
          </section>
        </div>
      )}
    </div>
  );
}

function ViewToggle({
  current,
  cardHref,
  listHref,
}: {
  current: ViewMode;
  cardHref: string;
  listHref: string;
}) {
  return (
    <div
      role="group"
      aria-label="视图切换"
      className="inline-flex rounded-md border bg-card p-0.5"
    >
      <Link
        href={cardHref}
        aria-current={current === 'card' ? 'page' : undefined}
        aria-pressed={current === 'card'}
        className={cn(
          'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors focus:outline-none',
          current === 'card'
            ? 'bg-foreground text-background'
            : 'text-muted-foreground hover:text-foreground',
        )}
        title="卡片视图"
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        卡片
      </Link>
      <Link
        href={listHref}
        aria-current={current === 'list' ? 'page' : undefined}
        aria-pressed={current === 'list'}
        className={cn(
          'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors focus:outline-none',
          current === 'list'
            ? 'bg-foreground text-background'
            : 'text-muted-foreground hover:text-foreground',
        )}
        title="列表视图"
      >
        <List className="h-3.5 w-3.5" />
        列表
      </Link>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border bg-card p-12 text-center">
      <Sparkles className="mx-auto h-10 w-10 text-muted-foreground" />
      <h2 className="mt-4 text-lg font-semibold">还没有添加任何仓库</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        添加第一个 repo 开始使用。我们会从 GitHub 抓取元数据，并让 Claude 推荐 tag，确认后才落盘。
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        如果是首次使用，先看上方 3 步引导，把 <code className="rounded bg-muted px-1 font-mono text-[10px]">GITHUB_TOKEN</code> 配好。
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/repos/new"
          className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 focus:outline-none"
        >
          <Sparkles className="h-4 w-4" />
          添加第一个 repo
          <ArrowRight className="h-4 w-4" />
        </Link>
        <Link
          href="#onboarding"
          className="inline-flex items-center gap-1.5 rounded-md border px-4 py-2 text-sm font-medium text-foreground hover:bg-accent focus:outline-none"
        >
          <BookOpen className="h-4 w-4" />
          查看 3 步引导
        </Link>
      </div>
    </div>
  );
}