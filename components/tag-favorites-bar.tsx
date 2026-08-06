"use client";

/**
 * Horizontal chip strip rendered above the repo table on the home
 * page. Shows the user's saved tag-filter "favorites" (server-side
 * admin + browser-local combined, deduped by id).
 *
 * Why a horizontal chip strip (not the previous sidebar card):
 *
 *   - The previous panel lived at the top of the sidebar and was the
 *     only way to save / recall a filter. It mixed four concerns:
 *     list, inline-create form, row-level tag editing, and a footer
 *     export/import button. The sidebar card became visually heavy
 *     and made the "save my current filter" affordance hard to find
 *     (it was a tiny input bar buried at the top of the sidebar).
 *
 *   - Refactor moves the list above the table — where the filter is
 *     being used — so saving and recalling both sit next to the
 *     "result count" the user is reading. The `+ 收藏当前筛选`
 *     button appears at the end of the strip only when the user has
 *     a live tag selection AND no active favorite, so the affordance
 *     is contextual: the moment the user has something worth saving,
 *     the button shows up next to it.
 *
 *   - Per-row tag editing (add / remove tag from an existing
 *     favorite, toggle include / exclude) moves to the settings
 *     page full editor; the chip strip here is "list + activate +
 *     rename + delete", the minimum needed to use favorites.
 *
 *   - Export / import moves to the settings page entirely; the chip
 *     strip is a session-scoped quick access surface.
 */

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Bookmark, Check, Pencil, Plus, Star, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLocale } from "@/lib/i18n/locale-client";
import {
  addTagFavoriteAction,
  deleteTagFavoriteAction,
  renameTagFavoriteAction,
  type AddTagFavoriteInput,
} from "@/server/actions/tag-favorites";
import type { TagFavorite } from "@/lib/tag-favorites-schema";
import { useLocalTagFavorites } from "@/lib/use-local-tag-favorites";
import { parseOperatorParam, serializeOperatorParam, serializeTagSelection, type Operators, type TagSelection } from "@/lib/repo-filter";
import { ALL_DIMS, type Dimension } from "@/lib/tag-types";
import { TagChip } from "@/components/tag-chip";
import {
  generateFavoriteName,
  type SelectedTagForNaming,
  type TaxonomyTagForNaming,
  type SupportedLocale,
} from "@/lib/tag-favorites-naming";

type FavoriteSource = "admin" | "user";
type FavoriteEntry = TagFavorite & { source: FavoriteSource };

const DEFAULT_FAVORITE_NAME = "我的收藏";

export function TagFavoritesBar({
  serverFavorites,
  activeId,
  isAdmin,
  isStale = false,
  taxonomy,
  locale,
}: {
  serverFavorites: TagFavorite[];
  activeId: string | null;
  isAdmin: boolean;
  /** True when the current URL has drifted from the active favorite's
   *  stored filter. The bar renders a "↻ 更新当前收藏" affordance on
   *  the active chip when set. */
  isStale?: boolean;
  /** Needed by the auto-name generator to resolve `slug → displayName`.
   *  Pass the same `taxonomy.tags` array the page receives from
   *  `loadTaxonomy()`. */
  taxonomy: TaxonomyTagForNaming[];
  locale: SupportedLocale;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const { t } = useLocale();
  const [isPending, startTransition] = useTransition();
  const local = useLocalTagFavorites();

  // ── Local state ─────────────────────────────────────────────────
  const [creating, setCreating] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const createInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  // ── Merge + dedup (server / admin wins on id collision) ─────────
  const merged: FavoriteEntry[] = useMemo(() => {
    const byId = new Map<string, FavoriteEntry>();
    for (const f of local.favorites) byId.set(f.id, { ...f, source: "user" });
    for (const f of serverFavorites) byId.set(f.id, { ...f, source: "admin" });
    return [...byId.values()];
  }, [serverFavorites, local.favorites]);

  const activeEntry = activeId ? (merged.find((f) => f.id === activeId) ?? null) : null;
  const others = merged.filter((f) => f.id !== activeId);
  const ordered = activeEntry ? [activeEntry, ...others] : merged;

  // ── Current URL → selected tags (for the auto-name generator) ──
  const currentTags: SelectedTagForNaming[] = useMemo(() => {
    return sp
      .getAll("tag")
      .map((raw) => {
        let mode: "include" | "exclude" = "include";
        let rest = raw;
        if (rest.startsWith("+") || rest.startsWith("=") || rest.startsWith("-")) {
          mode = rest[0] === "-" ? "exclude" : "include";
          rest = rest.slice(1);
        }
        const decoded = decodeURIComponent(rest);
        // UC-02-01 优化升级: 优先 `:` 分隔符,回退 `/` 以兼容旧 URL
        // (matches `parseSelection` in `lib/repo-filter.ts`).
        const colonIdx = decoded.indexOf(":");
        const slashIdx = decoded.indexOf("/");
        let sepIdx: number;
        if (colonIdx === -1) {
          sepIdx = slashIdx;
        } else if (slashIdx === -1) {
          sepIdx = colonIdx;
        } else {
          sepIdx = Math.min(colonIdx, slashIdx);
        }
        if (sepIdx === -1) return null;
        const dim = decoded.slice(0, sepIdx);
        const slug = decoded.slice(sepIdx + 1);
        if (!(ALL_DIMS as readonly string[]).includes(dim)) return null;
        return { dim: dim as Dimension, slug, mode };
      })
      .filter((x): x is SelectedTagForNaming => x !== null);
  }, [sp]);

  const hasSelection = currentTags.length > 0;
  // Only show the `+` button when the user has a selection AND no
  // active favorite. If they have an active favorite that's drifted
  // from the URL, the active chip's "↻ 更新" affordance is the right
  // primary action — don't double up.
  const showCreate = hasSelection && !activeEntry && !creating;

  // ── Auto-name from current selection ─────────────────────────────
  const autoName = useMemo(
    () => generateFavoriteName(currentTags, taxonomy, locale),
    [currentTags, taxonomy, locale],
  );

  // Pre-fill the create input with the auto-name the moment the
  // inline form opens. The user can edit before Enter.
  useEffect(() => {
    if (creating) {
      setCreateName(autoName || DEFAULT_FAVORITE_NAME);
      setCreateError(null);
      // Autofocus AFTER React commits the input — small timeout to
      // skip the same render that just set state.
      queueMicrotask(() => createInputRef.current?.focus());
    }
  }, [creating, autoName]);

  // Autofocus rename input when entering rename mode.
  useEffect(() => {
    if (renaming) {
      queueMicrotask(() => renameInputRef.current?.focus());
    }
  }, [renaming]);

  // ── Capture current URL into a draft (used for both create + update) ──
  const captureCurrent = (): Omit<AddTagFavoriteInput, "name"> & { id: string } => {
    const tags = sp.getAll("tag");
    const view = sp.get("view") === "list" ? "list" : "card";
    const sortRaw = sp.get("sort") ?? "fetchedAt:desc";
    const [by, order] = sortRaw.split(":");

    const parsedTags = tags
      .map((raw) => {
        let mode: "include" | "exclude" = "include";
        let rest = raw;
        if (rest.startsWith("+") || rest.startsWith("=") || rest.startsWith("-")) {
          mode = rest[0] === "-" ? "exclude" : "include";
          rest = rest.slice(1);
        }
        const decoded = decodeURIComponent(rest);
        // UC-02-01: prefer `:`, fall back to `/` for legacy URLs.
        const colonIdx = decoded.indexOf(":");
        const slashIdx = decoded.indexOf("/");
        let sepIdx: number;
        if (colonIdx === -1) {
          sepIdx = slashIdx;
        } else if (slashIdx === -1) {
          sepIdx = colonIdx;
        } else {
          sepIdx = Math.min(colonIdx, slashIdx);
        }
        if (sepIdx === -1) return null;
        const dim = decoded.slice(0, sepIdx);
        const slug = decoded.slice(sepIdx + 1);
        if (!(ALL_DIMS as readonly string[]).includes(dim)) return null;
        return { dim: dim as Dimension, slug, mode };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      id:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `fav-${Date.now()}`,
      tags: parsedTags,
      view,
      sort: {
        by: (by as AddTagFavoriteInput["sort"]["by"]) ?? "fetchedAt",
        order: (order as "asc" | "desc") ?? "desc",
      },
      operators: parseOperatorParam(sp.get("op") ?? undefined),
    };
  };

  // ── Handlers ────────────────────────────────────────────────────
  const handleCreate = () => {
    if (!hasSelection) return;
    setCreateError(null);
    const name = createName.trim() || autoName || DEFAULT_FAVORITE_NAME;
    const draft = captureCurrent();

    if (isAdmin) {
      startTransition(async () => {
        try {
          await addTagFavoriteAction({ ...draft, name });
          setCreating(false);
          setCreateName("");
          router.refresh();
        } catch (err) {
          setCreateError(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        const favorite: TagFavorite = { ...draft, name, createdAt: Date.now() };
        local.addFavorite(favorite);
        setCreating(false);
        setCreateName("");
      } catch (err) {
        setCreateError(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleApply = (favorite: FavoriteEntry) => {
    router.push(buildApplyUrl(favorite, favorite.id));
  };

  const handleDelete = (favorite: FavoriteEntry) => {
    if (!window.confirm(t("tagFavorites.delete.confirm"))) return;
    if (favorite.source === "admin") {
      startTransition(async () => {
        try {
          await deleteTagFavoriteAction({ id: favorite.id });
          if (activeId === favorite.id) clearActive();
          else router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      local.deleteFavorite(favorite.id);
      if (activeId === favorite.id) clearActive();
    }
  };

  const startRename = (favorite: FavoriteEntry) => {
    setRenaming(favorite.id);
    setRenameDraft(favorite.name);
  };

  const commitRename = (favorite: FavoriteEntry) => {
    const name = renameDraft.trim();
    setRenaming(null);
    if (!name || name === favorite.name) return;
    if (favorite.source === "admin") {
      startTransition(async () => {
        try {
          await renameTagFavoriteAction({ id: favorite.id, name });
          router.refresh();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      try {
        local.renameFavorite(favorite.id, name);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const clearActive = () => {
    const params = new URLSearchParams(sp.toString());
    params.delete("fav");
    // Legacy: old code wrote `?saved=<id>`; clear that too so a
    // bookmark using the old param doesn't reactivate a stale
    // favorite when the user clicks "退出".
    params.delete("saved");
    router.push(params.toString() ? `/?${params.toString()}` : "/");
  };

  /**
   * Remove a single (dim, slug) entry from the `?tag=...` URL params.
   * The active-favorite marker (`?fav=<id>`) is preserved so the user
   * can clear individual tags while keeping the favorite associated
   * — handy when the favorite has multiple tags and they want to
   * fine-tune. Mirrors the cycle() behavior in TagFilterBar but
   * without the mode-advance (the user just wants to remove the
   * chip, not cycle through include / exclude / off).
   *
   * UC-02-01 + IF-23-01 polish (2026-08-05 flesh v2): tag slots are
   * concatenated manually (see `buildApplyUrl`) so the browser address
   * bar stays readable. Surviving legacy `+` / `-` / `=` prefixes are
   * preserved verbatim — they were the wire format from the
   * 2026-07-28 era and the read side still parses them.
   */
  const removeTagFromUrl = (dim: Dimension, slug: string) => {
    const tagSlots: string[] = [];
    for (const k of sp.getAll('tag')) {
      const rest = k.replace(/^[+\-=]/, '');
      const decoded = decodeURIComponent(rest);
      const colonIdx = decoded.indexOf(':');
      const slashIdx = decoded.indexOf('/');
      let sepIdx: number;
      if (colonIdx === -1) sepIdx = slashIdx;
      else if (slashIdx === -1) sepIdx = colonIdx;
      else sepIdx = Math.min(colonIdx, slashIdx);
      if (sepIdx === -1) {
        tagSlots.push(k);
        continue;
      }
      const kDim = decoded.slice(0, sepIdx);
      const kSlug = decoded.slice(sepIdx + 1);
      if (kDim === dim && kSlug === slug) continue; // drop
      tagSlots.push(k);
    }
    const tagQs = tagSlots.map((t) => `tag=${t}`).join('&');
    // Preserve other URL params (fav marker, view, sort, op, etc).
    const other = new URLSearchParams();
    for (const k of sp.keys()) {
      if (k === 'tag') continue;
      for (const v of sp.getAll(k)) other.append(k, v);
    }
    const tailQs = other.toString();
    const merged = [tagQs, tailQs].filter(Boolean).join('&');
    router.push(merged ? `/?${merged}` : '/');
  };

  return (
    <section className="space-y-2" aria-label={t("tagFavorites.bar.label")}>
      {/* ── Active favorite — hero card at the TOP of the sidebar ──
          Prominent single-row display of the currently active
          favorite so the user can always see what's filtering
          results. Renders only when `?fav=<id>` (or legacy
          `?saved=<id>`) is present. Stale variant dims the card
          when the URL has drifted from the stored filter. */}
      {activeEntry && (
        <div
          className={cn(
            "rounded-md border p-2",
            isStale
              ? "border-amber-400/50 bg-amber-50/60 dark:border-amber-500/40 dark:bg-amber-950/20"
              : "border-primary/40 bg-primary/10",
          )}
          aria-label="当前激活的 tag 收藏"
        >
          <div className="flex items-center justify-between gap-1">
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <Star
                aria-hidden="true"
                className={cn(
                  "h-3 w-3 shrink-0 fill-current",
                  isStale ? "text-amber-600 dark:text-amber-400" : "text-primary",
                )}
              />
              {renaming === activeEntry.id ? (
                <input
                  ref={renameInputRef}
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => commitRename(activeEntry)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitRename(activeEntry);
                    }
                    if (e.key === "Escape") {
                      setRenaming(null);
                    }
                  }}
                  className="min-w-0 flex-1 rounded border border-input bg-background px-1.5 py-0.5 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-ring"
                />
              ) : (
                <button
                  type="button"
                  onDoubleClick={() => startRename(activeEntry)}
                  title={t("tagFavorites.rename.aria")}
                  className="min-w-0 truncate text-left text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {activeEntry.name}
                </button>
              )}
              {activeEntry.source === "admin" && (
                <span
                  className="shrink-0 rounded bg-muted px-1 text-[9px] uppercase tracking-wide text-muted-foreground"
                  title={t("tagFavorites.badge.admin")}
                >
                  {t("tagFavorites.badge.admin")}
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={clearActive}
                aria-label={t("tagFavorites.clearActive")}
                title={t("tagFavorites.clearActive")}
                className="rounded px-1.5 py-0.5 text-[10px] hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                退出
              </button>
              <button
                type="button"
                onClick={() => handleDelete(activeEntry)}
                aria-label={`${t("tagFavorites.delete.aria")} ${activeEntry.name}`}
                title={t("tagFavorites.delete.aria")}
                className="rounded p-0.5 text-muted-foreground hover:bg-red-100 hover:text-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-red-950/40"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
          {isStale && (
            <p className="mt-1 text-[10px] text-amber-700 dark:text-amber-400">
              URL 已偏离该收藏。再次点击下方同名收藏可重新激活。
            </p>
          )}
        </div>
      )}

      {/* ── + 收藏当前筛选 — directly BELOW the active card, in the
              sidebar. Contextual: only renders when the user has a
              live tag selection AND no active favorite. ── */}
      {showCreate && (
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-primary/40 bg-primary/5 px-2 py-1.5 text-xs font-medium text-primary hover:border-primary hover:bg-primary/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="h-3 w-3" />
          收藏当前筛选
        </button>
      )}

      {/* ── Active filter chips (with × to remove individual tags) ──
          Moved from the bottom of <TagFilterBar> to HERE so the
          "Active:" label lives at the TOP of the sidebar. The chip
          list shows every tag currently filtering the result set;
          clicking × drops that single (dim, slug) from the URL
          without disturbing any active favorite marker. */}
      {hasSelection && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            Active:
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {currentTags.map((entry) => {
              const tag = taxonomy.find((t) => t.dimension === entry.dim && t.slug === entry.slug);
              return (
                <TagChip
                  key={`active-${entry.dim}-${entry.slug}`}
                  dimension={entry.dim}
                  slug={entry.slug}
                  tag={tag ? { slug: tag.slug, name_i18n: tag.name_i18n } : undefined}
                  mode={entry.mode}
                  locale={locale}
                  onRemove={() => removeTagFromUrl(entry.dim, entry.slug)}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* ── Inline create form ─────────────────────────────────── */}
      {creating && (
        <div className="rounded-md border border-primary/30 bg-primary/5 p-2">
          <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-primary">
            {t("tagFavorites.save.prompt")}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <input
              ref={createInputRef}
              value={createName}
              onChange={(e) => {
                setCreateName(e.target.value);
                setCreateError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleCreate();
                }
                if (e.key === "Escape") {
                  setCreating(false);
                  setCreateName("");
                  setCreateError(null);
                }
              }}
              placeholder={autoName || DEFAULT_FAVORITE_NAME}
              className="min-w-0 flex-1 rounded border border-input bg-background px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <button
              type="button"
              onClick={handleCreate}
              disabled={isPending}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded bg-primary px-2.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Check className="h-3 w-3" />
              保存
            </button>
            <button
              type="button"
              onClick={() => {
                setCreating(false);
                setCreateName("");
                setCreateError(null);
              }}
              aria-label="取消"
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded border bg-background px-2 text-[11px] hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3 w-3" />
              取消
            </button>
          </div>
          {createError && (
            <p role="alert" className="mt-1 text-[11px] text-red-700 dark:text-red-400">
              {createError}
            </p>
          )}
          <p className="mt-1 text-[10px] text-muted-foreground">
            自动命名:
            <span className="ml-1 font-mono">{autoName || `(${DEFAULT_FAVORITE_NAME})`}</span>
          </p>
        </div>
      )}

      {/* ── List of all favorites (BOTTOM of the sidebar) ────────
          Compact chips for the OTHER favorites. The active favorite
          is rendered in the hero card at the top — including it
          here too would create the visual duplicate of "active
          appears at both top and bottom" that the user flagged.
          Header label dynamically reads "其他收藏" when an active
          favorite is filtering the rest out. */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          <Bookmark className="h-3 w-3" />
          {activeEntry ? "其他收藏" : t("tagFavorites.bar.label")}
          <span className="rounded-full bg-muted px-1.5 text-[9px] font-normal text-muted-foreground">
            {others.length}
          </span>
        </div>

        {others.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">
            {activeEntry ? "(无其他收藏)" : t("tagFavorites.empty")}
          </p>
        ) : (
          <ul className="flex flex-wrap items-center gap-1.5">
            {others.map((f) => (
              <li
                key={f.id}
                className="group inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-foreground transition-colors hover:border-foreground/30"
              >
                <button
                  type="button"
                  onClick={() => handleApply(f)}
                  title={`应用 ${f.name}`}
                  aria-label={`tag收藏 ${f.name}`}
                  className="inline-flex max-w-[14ch] items-center truncate focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {f.name}
                </button>
                {f.source === "admin" && (
                  <span
                    className="shrink-0 rounded bg-muted px-1 text-[8px] uppercase tracking-wide text-muted-foreground"
                    title={t("tagFavorites.badge.admin")}
                  >
                    {t("tagFavorites.badge.admin")}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(f)}
                  aria-label={`${t("tagFavorites.delete.aria")} ${f.name}`}
                  title={t("tagFavorites.delete.aria")}
                  className="ml-0.5 inline-flex shrink-0 rounded-full p-0.5 text-muted-foreground hover:bg-red-100 hover:text-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-red-950/40"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * URL-form helper for the active saved favorite. Includes `?fav=<id>`
 * (canonical new name) and `?saved=<id>` (legacy read-only fallback
 * for bookmarks written under the previous version). The page reads
 * `?fav=` first and only falls back to `?saved=` when the new param
 * is missing.
 */
function buildApplyUrl(
  favorite: {
    tags: TagFavorite["tags"];
    view: "card" | "list";
    sort: TagFavorite["sort"];
    operators?: Operators;
  },
  id: string,
): string {
  // UC-02-01 + IF-23-01 polish (2026-08-05 flesh v2): tag slots are
  // assembled as raw strings so the browser address bar stays readable
  // (`?tag=shape:s-doc/book&tag=~task:11-llm` instead of the v1 `%2B…`
  // mess that `URLSearchParams.toString()` produced). The wire format
  // itself is driven by `serializeTagSelection` so this stays in sync.
  const tagQs = serializeTagSelection(favorite.tags)
    .map((t) => `tag=${t}`)
    .join('&');
  // Always write `?view=` and `?sort=` — even when they're at the
  // default — so the URL round-trips exactly the stored filter.
  // (`parseSort` defaults to `stars:desc` when `?sort=` is absent;
  // `captureCurrent` writes `fetchedAt:desc`. Writing the default
  // here closes the round-trip and prevents the fresh-favorite
  // "immediately stale" bug.)
  // Other params go through URLSearchParams because they are
  // single-token (view, sort, op, fav) and don't suffer from the
  // `:`, `/`, `+` triple encoding we'd otherwise introduce.
  const other = new URLSearchParams();
  other.set('view', favorite.view);
  other.set('sort', `${favorite.sort.by}:${favorite.sort.order}`);
  const opParam = serializeOperatorParam(favorite.operators ?? {});
  if (opParam) other.set('op', opParam);
  // Canonical new param. `?saved=` is a legacy alias kept readable
  // server-side but no longer written.
  other.set('fav', id);
  const tailQs = other.toString();
  const merged = [tagQs, tailQs].filter(Boolean).join('&');
  return merged ? `/?${merged}` : '/';
}
