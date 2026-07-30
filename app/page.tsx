import Link from 'next/link';
import { cookies } from 'next/headers';
import { ArrowRight, Sparkles, BookOpen } from 'lucide-react';
import { listReposAction } from '@/server/actions/repos';
import { getRepoSearchDocs } from '@/lib/repo-store';
import { loadTaxonomy } from '@/lib/taxonomy';
import {
  filterRepos,
  parseSelection,
  parseSort,
  parseOperatorParam,
  tagSelectionsEqual,
  operatorsEqual,
  type FilterState,
  type TagSelection,
  type Operators,
  type SortBy,
  type SortOrder,
} from '@/lib/repo-filter';
import { RepoExplorer } from '@/components/repo-explorer';
import { TagFilterBar } from '@/components/tag-filter-bar';
import { OnboardingBanner } from '@/components/onboarding-banner';
import { ViewToggle } from '@/components/view-toggle';
// UC-05-04 优化升级 #6 (2026-07-29 flesh) — flatten tag collections.
// `<TagCollectionsDropdown>` (single trigger + popover) replaced by
// `<TagCollectionsPanel>` (flat list inline in the sidebar). The popover
// added an unnecessary focus layer and the save action called
// `window.prompt()` which was silently blocked in many browsers —
// replaced with an inline text-input form. Dual-source mechanism
// (`lib/tag-presets-store.ts` admin + `lib/local-tag-presets.ts` user)
// is unchanged.
import { TagCollectionsPanel } from '@/components/tag-collections-panel';
import { AdminBatchAutoTagButton } from '@/components/admin-batch-auto-tag-button';
import { getUiVisibility, isAdminRequest } from '@/lib/ui-visibility';
import { loadTagPresets, getTagPreset } from '@/lib/tag-presets-store';
import { serializeTagSelection, filterByCollection } from '@/lib/repo-filter';
import { getCollection } from '@/lib/repo-presets-store';
// IF-20-01 / UC-17-01 优化 — repo collections are hidden from the UI but
// the `?collection=<id>` URL + filterByCollection() intersect path stays
// in place so existing bookmarks keep working. The `<RepoCollectionsPanel>`
// used to render here; it's intentionally NOT imported now.


type SearchParams = Promise<{
  tag?: string | string[];
  view?: string;
  sort?: string;
  saved?: string;
  collection?: string;
  op?: string | string[];
}>;
type ViewMode = 'card' | 'list';

/**
 * UC-01-02 — view resolution order:
 *   1. `?view=` query param (explicit, bookmarkable)
 *   2. `gh-curio-view` cookie (sticky across navigation)
 *   3. default to 'card'
 *
 * Keeping the same source-of-truth shape (`'card' | 'list'`) lets the
 * query param win when present — the user can override the cookie for
 * one session by visiting `/?view=card`.
 */
function resolveView(spView: string | undefined, cookieView: string | undefined): ViewMode {
  if (spView === 'list' || spView === 'card') return spView;
  if (cookieView === 'list' || cookieView === 'card') return cookieView;
  return 'card';
}

export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;

  // UC-05-04 — tag presets take precedence over raw query params when
  // `?saved=<id>` resolves. Otherwise the URL is the source of truth
  // (so bookmarking / sharing still works). A missing / unknown id
  // silently falls back to URL params (the dropdown will show "no
  // active view").
  const allViews = await loadTagPresets();
  const activeView = sp.saved ? await getTagPreset(sp.saved) ?? null : null;
  const isAdmin = await isAdminRequest();

  // UC-17-01 — repo collection orthogonal filter (`?collection=<id>`). Decoupled
  // from `?saved=<id>` (tag collection): intersect post-`filterRepos` with
  // the admin collection's repoSlugs. Admin server storage only in v1;
  // user-local collections (IF-20-01) are listed in the sidebar panel but
  // do not yet drive the server-side intersect (future polish).
  const activeCollection = sp.collection ? await getCollection(sp.collection) ?? null : null;

  const effectiveTags = activeView?.tags ?? null;
  const effectiveOperators: Operators = activeView?.operators ?? parseOperatorParam(sp.op);
  const effectiveViewMode = activeView?.view ?? null;
  const effectiveSort = activeView?.sort ?? null;

  const cookieView = (await cookies()).get('gh-curio-view')?.value;
  const view = effectiveViewMode ?? resolveView(sp.view, cookieView);
  const sort = effectiveSort ?? parseSort(sp.sort);

  const [repos, taxonomy, searchDocs, ui] = await Promise.all([
    listReposAction(),
    loadTaxonomy(),
    getRepoSearchDocs(),
    getUiVisibility(),
  ]);

  // When the active view is set, we synthesize a `?tag=...` series from
  // its TagSelection so the rest of the pipeline (parseSelection →
  // filterState → matchesSelection) is identical to the URL-only path.
  // Saves us from teaching every downstream helper about RepoPreset shape.
  const rawTagsForParse: string[] | string | undefined = effectiveTags
    ? serializeTagSelection(effectiveTags as TagSelection)
    : sp.tag;

  // Operators flow through the same priority: saved view (when active) >
  // `?op=` URL — so the sidebar reflects the saved set's per-dim choice
  // even before the URL gets round-tripped.
  const operatorsForParse: Operators = effectiveOperators ?? parseOperatorParam(sp.op);

  const { tags: tagSelection, state: filterState } = parseSelection(
    rawTagsForParse,
    taxonomy,
    { operators: operatorsForParse },
  );
  const filtered = filterRepos(repos, filterState);

  // UC-17-01 — orthogonal collection intersect after tag filter. Pure repo-filter
  // helper keeps the link/orthogonal-叠加 contract: `?saved=X&collection=Y`
  // produces (tag set X) ∩ (collection Y's slug list) without either side
  // knowing about the other.
  const collectionFiltered = filterByCollection(filtered, activeCollection?.repoSlugs ?? null);

  // UC-13-01 (upgrade 2026-07-16) — build a single `(dim, slug) → {
  //  slug, name_i18n, parent }` map server-side once, then hand it
  // down to client list components. Carrying the full per-tag meta
  // lets each TagChip render its displayName-path prefix
  // (`OCR/场景文字识别`) without each chip needing the full Tag
  // object, and without shipping the entire taxonomy array.
  // O(n) over the closed vocab (~50 entries).
  const tagMap: Record<
    string,
    { slug: string; name_i18n: { zh?: string; en?: string } & Record<string, string> }
  > = {};
  for (const t of taxonomy.tags) {
    tagMap[`${t.dimension}:${t.slug}`] = {
      slug: t.slug,
      name_i18n: t.name_i18n,
    };
  }

  // UC-05-04 优化升级 #1 — tag preset is "stale" when the URL's filter
  // state has drifted from the view's stored content (typical case: user
  // clicks the X on a tag chip after activating the view, or otherwise
  // edits URL params such that `?tag=` / `?sort=` / `?view=` no longer
  // round-trip the view's content). The view stays in `?saved=` so a
  // single click re-activates it, but its visual highlight in
  // ViewsPanel fades. We compare against URL-only state (cookie fallback
  // ignored) because the `effectiveTags/effectiveSort/effectiveViewMode`
  // always wins for the filter pipeline — the only thing the user can
  // perceive drift in is the URL.
  //
  // UC-20-01 also accounts for `?op=` — flipping a dim's OR/AND without
  // touching the chip selection still counts as drift (and the saved
  // view's restored state no longer matches the URL).
  const urlOnlyTags: TagSelection = sp.tag
    ? parseSelection(Array.isArray(sp.tag) ? sp.tag : [sp.tag], taxonomy).tags
    : [];
  const urlOnlySort = parseSort(sp.sort);
  const urlOnlyViewMode: 'card' | 'list' = sp.view === 'list' ? 'list' : 'card';
  const urlOnlyOperators = parseOperatorParam(sp.op);
  const isActiveViewStale =
    !!activeView &&
    (!tagSelectionsEqual(urlOnlyTags, activeView.tags) ||
      !operatorsEqual(urlOnlyOperators, activeView.operators ?? {}) ||
      activeView.sort.by !== urlOnlySort.by ||
      activeView.sort.order !== urlOnlySort.order ||
      (activeView.view ?? 'card') !== urlOnlyViewMode);

  // Preserve tag filter + tag-preset marker when toggling between card
  // and list views. The link stays a server-side Link so navigation is
  // a normal RSC re-render (no client transition).
  const linkWith = (next: Partial<{ view: ViewMode }>) => {
    const params = new URLSearchParams();
    if (effectiveTags) {
      for (const t of serializeTagSelection(effectiveTags as TagSelection)) {
        params.append('tag', t);
      }
    } else if (sp.tag) {
      const tags = Array.isArray(sp.tag) ? sp.tag : [sp.tag];
      for (const t of tags) params.append('tag', t);
    }
    if (sp.saved) params.set('saved', sp.saved);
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
          {isAdmin && <AdminBatchAutoTagButton />}
          <ViewToggle current={view} cardHref={linkWith({ view: 'card' })} listHref={linkWith({ view: 'list' })} />
          {/*
            IF-20-01 / UC-17-01 优化 (2026-07-25 flesh): the "我的仓库集"
            sidebar block + `+` button were retired. The underlying storage
            (`lib/repo-presets-store.ts`, `lib/local-repo-presets.ts`,
            `lib/use-local-repo-presets.ts`) + the server-side
            `?collection=<id>` filterByCollection intersect stay in the
            codebase so existing bookmarks keep working without breaking
            `?saved=<id>` (UC-05-04) behavior.
          */}
          {/*
            M13-T1: toolbar "添加 repo" CTA hidden when
            `canAddRepo=false`. The OnboardingBanner stays (it's a
            docs-only preview card, not a destructive action); the
            toolbar button + empty-state CTA share the same gate.
          */}
          {ui.canAddRepo && (
            <Link
              href="/repos/new"
              className="inline-flex items-center gap-1.5 rounded-md bg-muted-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none"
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
          {/* Sidebar — sticky on lg+. IF-01-07 / DA-23: it sticks below the
              h-14 app header and, only when its (collapsed-by-default) dim
              sections are expanded past the viewport, scrolls internally —
              so the page keeps a single native scrollbar. Sticky depends on
              no ancestor having overflow: hidden. */}
          <aside className="lg:sticky lg:top-16 lg:self-start lg:max-h-[calc(100dvh-5rem)] lg:overflow-y-auto space-y-3">
            <div className="rounded-xl border bg-card p-4 space-y-3" aria-label="标签集合">
              <TagCollectionsPanel
                serverViews={allViews}
                activeId={sp.saved ?? null}
                isAdmin={isAdmin}
                isStale={isActiveViewStale}
              />
            </div>
            <TagFilterBar
              tags={taxonomy.tags}
              selection={tagSelection}
              dependencies={taxonomy.dependencies ?? []}
              operators={effectiveOperators}
            />
          </aside>

          <section>
            <RepoExplorer
              repos={collectionFiltered}
              searchDocs={searchDocs}
              view={view}
              sortBy={sort.by as SortBy}
              sortOrder={sort.order as SortOrder}
              tagMap={tagMap}
            />
          </section>
        </div>
      )}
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
          className="inline-flex items-center gap-1.5 rounded-md bg-muted-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 focus:outline-none"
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