"use client";

/**
 * TaxonomyManager — slide-over drawer for adding and removing tags in the
 * global `data/taxonomy.yml`. Triggered from a button on `/tags`; it lists
 * every existing tag (grouped by dimension) and exposes an inline "Add tag"
 * form for new ones.
 *
 * Design notes:
 *
 * - **No new dependencies.** The drawer is a plain fixed-position panel with
 *   a backdrop. We intentionally avoid `@radix-ui/react-dialog` / headlessui
 *   to keep the bundle small; the rest of the app already uses native
 *   `confirm()` for destructive confirmations and we follow that pattern.
 *
 * - **Optimistic list update.** After `addTagAction` / `deleteTagAction`
 *   resolves we update local state instead of trusting `router.refresh()` to
 *   repaint. Refresh is still called so server-derived chrome (e.g. counts
 *   in `app/tags/page.tsx`) catches up, but the user sees the new tag
 *   appear in the drawer immediately.
 *
 * - **`Tag` is a type-only import.** `lib/taxonomy.ts` pulls in `node:fs`
 *   and `js-yaml`, which would explode the client bundle. We carry the
 *   `Tag[]` payload as a prop and use the type for the form's parent
 *   select options.
 *
 * - **Confirmation.** Delete uses the same native `confirm()` flow as
 *   `app/tags/[dim]/[slug]/delete-tag-button.tsx` — keeping the project's
 *   "no toast library" stance and avoiding keyboard-trap bugs a custom
 *   dialog would have to handle.
 *
 * - **Body scroll lock.** While the drawer is open we set `body { overflow:
 *   hidden }` so scrolling the page underneath doesn't feel broken. We
 *   restore on close / unmount.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2, X } from "lucide-react";
import { addTagAction, deleteTagAction, moveTagAction } from "@/server/actions/tags";
import { ALL_DIMS, type Dimension } from "@/lib/tag-types";
import { cn } from "@/lib/utils";
import { friendlyActionError } from "@/lib/friendly-error";
import type { Tag } from "@/lib/taxonomy-schema";
import { displayName as displayTagName, validatePathStyleSlug } from "@/lib/taxonomy-schema";
import { MAX_SLUG_DEPTH } from "@/lib/taxonomy-schema";
import { validateTagMove, type TagId } from "@/lib/taxonomy-move";

export interface TaxonomyManagerProps {
  /** The current taxonomy snapshot, server-fetched. */
  taxonomy: Tag[];
  /** Human-friendly dimension labels keyed by dimension id, for the form
   *  and the list group headings. Server-fetched alongside the taxonomy. */
  dimensionNames: Record<Dimension, string>;
  /**
   * M13-T1 — when `true`, the in-drawer "新增 tag" form (the `AddTagForm`)
   * is hidden. The drawer trigger button + delete buttons still render;
   * this is the per-feature gate for the add-only path. Defaults to
   * `false` so the existing call sites without an explicit prop keep the
   * full-featured drawer (matches the pre-M13-T1 behaviour).
   */
  hideAddForm?: boolean;
}

const EMPTY_FORM = {
  slug: "",
  dimension: "shape" as Dimension,
  nameZh: "",
  nameEn: "",
  description: "",
  parent: "",
};

export function TaxonomyManager({ taxonomy, dimensionNames, hideAddForm = false }: TaxonomyManagerProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  // Local mirror of the taxonomy so add/delete are reflected immediately
  // without waiting for the next server round-trip. We initialize from the
  // prop and patch on every successful action; the parent's `router.refresh()`
  // call eventually reseeds from server data on the next render.
  const [tags, setTags] = useState<Tag[]>(taxonomy);

  useEffect(() => {
    // Reseed when the parent's snapshot changes (e.g. after router.refresh
    // pulls a fresh server snapshot). Use a shallow comparison by reference;
    // we don't expect the prop to be re-created with identical contents in
    // a way that would clobber optimistic updates.
    setTags(taxonomy);
  }, [taxonomy]);

  // Body scroll lock + Escape-to-close.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-sm font-medium hover:bg-accent focus:outline-none"
      >
        <Plus className="h-4 w-4" />
        管理标签
      </button>

      {open && (
        <TaxonomyDrawer
          tags={tags}
          setTags={setTags}
          dimensionNames={dimensionNames}
          hideAddForm={hideAddForm}
          onClose={close}
          onAfterChange={() => router.refresh()}
        />
      )}
    </>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Drawer shell                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

interface DrawerProps {
  tags: Tag[];
  setTags: (next: Tag[]) => void;
  dimensionNames: Record<Dimension, string>;
  onClose: () => void;
  onAfterChange: () => void;
  /**
   * M13-T1 — see {@link TaxonomyManagerProps.hideAddForm}. Threaded
   * through to the drawer so the same prop decides whether the add-tag
   * form is rendered; the delete list still renders, so a manager who
   * can `canManageTaxonomy` but not `canAddTag` can still prune tags.
   */
  hideAddForm?: boolean;
}

function TaxonomyDrawer({
  tags,
  setTags,
  dimensionNames,
  hideAddForm,
  onClose,
  onAfterChange,
}: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  // Move focus to the close button on mount so keyboard users can dismiss
  // the drawer immediately. The backdrop is a `<button>` too so Tab cycles
  // through every interactive element predictably.
  useEffect(() => {
    closeBtnRef.current?.focus();
  }, []);

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="管理标签">
      {/* Backdrop — clicking it closes the drawer. Using a real <button> so
          the click target is keyboard-focusable; aria-hidden is wrong here
          because the backdrop IS part of the dialog. */}
      <button
        type="button"
        aria-label="关闭管理标签"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-black/50"
      />

      {/* Panel — fixed right, full height. focus-trap is left to the natural
          Tab order (escape closes, see parent useEffect). */}
      <div
        ref={panelRef}
        className="absolute inset-y-0 right-0 flex w-full max-w-xl flex-col border-l bg-background shadow-xl"
      >
        <header className="flex items-center justify-between gap-2 border-b px-5 py-3">
          <h2 className="text-base font-semibold">管理标签</h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus:outline-none"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/*
            M13-T1: hide the add-tag form when `hideAddForm` is true. We
            still render the existing-tag list below so the manager can
            drag/delete (those operations are gated separately via
            `canDeleteTag` at the server).
          */}
          {!hideAddForm && (
            <AddTagForm
              tags={tags}
              setTags={setTags}
              dimensionNames={dimensionNames}
              onAfterChange={onAfterChange}
            />
          )}

          <div className={`${hideAddForm ? '' : 'mt-6 border-t pt-4'}`}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              已有标签（{tags.length}）
            </h3>
            <TagList
              tags={tags}
              setTags={setTags}
              dimensionNames={dimensionNames}
              onAfterChange={onAfterChange}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Add tag form                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

interface AddFormProps {
  tags: Tag[];
  setTags: (next: Tag[]) => void;
  dimensionNames: Record<Dimension, string>;
  onAfterChange: () => void;
}

function AddTagForm({ tags, setTags, dimensionNames, onAfterChange }: AddFormProps) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formId = useId();

  // Parent options are filtered to the selected dimension so the user can't
  // pick a parent from another dimension (lib/taxonomy validates that
  // invariant on the server but a dim mismatch is much clearer to surface
  // at form-fill time).
  const parentOptions = useMemo(
    () =>
      tags
        .filter((t) => t.dimension === form.dimension)
        .sort((a, b) => a.slug.localeCompare(b.slug)),
    [tags, form.dimension],
  );

  function reset() {
    setForm(EMPTY_FORM);
    setError(null);
  }

  function update<K extends keyof typeof EMPTY_FORM>(key: K, value: (typeof EMPTY_FORM)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    // Client-side validation mirrors `addTagAction`'s Zod schema so we can
    // surface a friendly message before the round-trip.
    const slug = form.slug.trim();
    const slugError = validatePathStyleSlug(slug);
    if (slugError) {
      setError(slugError);
      return;
    }
    const nameZh = form.nameZh.trim();
    const nameEn = form.nameEn.trim();
    if (nameZh.length === 0 && nameEn.length === 0) {
      setError("请至少填写一个语言的显示名（zh 或 en）");
      return;
    }

    setPending(true);
    try {
      const name_i18n: Record<string, string> = {};
      if (nameZh) name_i18n.zh = nameZh;
      if (nameEn) name_i18n.en = nameEn;
      const created = await addTagAction({
        slug,
        dimension: form.dimension,
        name_i18n,
        description: form.description.trim() || undefined,
        // IF-15-01 步 4: parent no longer a separate input — the slug's
        // first segment encodes it. `form.parent` is kept in local state
        // only as a UX hint for the slug builder; it's not forwarded.
      });
      // Optimistic insert — placed after existing tags of the same dimension
      // so the list ordering is stable.
      setTags([...tags, created]);
      reset();
      onAfterChange();
    } catch (e) {
      setError(friendlyActionError(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <form id={formId} onSubmit={onSubmit} className="space-y-3" noValidate>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        新增 tag
      </h3>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Slug" hint="path-style，如 audio-classification 或 lib/cli">
          <input
            type="text"
            value={form.slug}
            onChange={(e) => update("slug", e.target.value)}
            placeholder="my-new-tag 或 lib/cli"
            spellCheck={false}
            className="block w-full rounded-md border border-input bg-background px-3 py-1.5 font-mono text-sm focus:outline-none"
            aria-invalid={form.slug.length > 0 && validatePathStyleSlug(form.slug) !== null}
          />
        </Field>

        <Field label="维度">
          <select
            value={form.dimension}
            onChange={(e) => update("dimension", e.target.value as Dimension)}
            className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none"
          >
            {ALL_DIMS.map((d) => (
              <option key={d} value={d}>
                {dimensionNames[d]} ({d})
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="名称 (中文)" hint="name_i18n.zh — 主语言">
          <input
            type="text"
            value={form.nameZh}
            onChange={(e) => update("nameZh", e.target.value)}
            placeholder="我的新 tag"
            className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none"
          />
        </Field>

        <Field label="名称 (English)" hint="name_i18n.en — 可选">
          <input
            type="text"
            value={form.nameEn}
            onChange={(e) => update("nameEn", e.target.value)}
            placeholder="My new tag"
            className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none"
          />
        </Field>
      </div>

      <Field label="描述" hint="可选，会显示在 tag 详情页">
        <textarea
          value={form.description}
          onChange={(e) => update("description", e.target.value)}
          rows={2}
          placeholder="这个 tag 代表什么？什么场景下应该使用？"
          className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none"
        />
      </Field>

      <Field label="父 tag" hint="可选 — 同维度的父 tag">
        <select
          value={form.parent}
          onChange={(e) => update("parent", e.target.value)}
          className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none"
        >
          <option value="">— 无（顶层）—</option>
          {parentOptions.map((p) => (
            <option key={`${p.dimension}:${p.slug}`} value={p.slug}>
              {p.slug} {displayTagName(p, "zh") !== p.slug ? `· ${displayTagName(p, "zh")}` : ""}
            </option>
          ))}
        </select>
      </Field>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {error}
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-1.5 rounded-md bg-muted-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none disabled:opacity-50"
        >
          {pending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          添加 tag
        </button>
        <button
          type="button"
          onClick={reset}
          disabled={pending}
          className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none disabled:opacity-50"
        >
          重置
        </button>
        {pending && (
          <span
            className="inline-flex items-center gap-1 text-xs text-muted-foreground"
            role="status"
          >
            <Loader2 className="h-3 w-3 animate-spin" />
            正在保存…
          </span>
        )}
      </div>
    </form>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Existing tag list (with delete)                                           */
/* ────────────────────────────────────────────────────────────────────────── */

interface ListProps {
  tags: Tag[];
  setTags: (next: Tag[]) => void;
  dimensionNames: Record<Dimension, string>;
  onAfterChange: () => void;
}

/**
 * Compact encoding of "which tag is being dragged where". Stored on
 * the dataTransfer object so the drop target can read it without
 * prop-drilling the drag state. `MIME_TYPE` is namespaced under
 * `application/x-gh-curio-` to avoid clashing with other drag sources
 * in the page (e.g. an in-page text selection, a future file drag).
 */
const DRAG_MIME = "application/x-gh-curio-tag-move";
interface DragPayload {
  dimension: Dimension;
  slug: string;
}

function TagList({ tags, setTags, dimensionNames, onAfterChange }: ListProps) {
  const [pending, setPending] = useState<Dimension | string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // M11-T6 — drag state. We track the slug being dragged so the row
  // can render a translucent "ghost" and so the drop handler can read
  // it without trusting the dataTransfer (which Firefox strips on
  // dragend). `hoverKey` is the row currently under the pointer —
  // used to drive the visual highlight + cursor.
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [movePendingKey, setMovePendingKey] = useState<string | null>(null);
  const [dropFlash, setDropFlash] = useState<"ok" | "reject" | null>(null);

  const grouped = useMemo(() => {
    const out: Record<Dimension, Tag[]> = {
      shape: [],
      modality: [],
      task: [],
      "domain": [],
      industry: [],
    };
    for (const t of tags) out[t.dimension].push(t);
    for (const dim of ALL_DIMS) {
      out[dim].sort((a, b) => a.slug.localeCompare(b.slug));
    }
    return out;
  }, [tags]);

  async function onDelete(tag: Tag) {
    if (
      !confirm(
        `删除 tag "${displayTagName(tag, "zh")}" (${tag.dimension}:${tag.slug}) 并从所有仓库移除？此操作不可撤销。`,
      )
    ) {
      return;
    }
    setError(null);
    setPending(`${tag.dimension}:${tag.slug}`);
    try {
      await deleteTagAction({ dimension: tag.dimension, slug: tag.slug, cascade: true });
      setTags(tags.filter((t) => !(t.dimension === tag.dimension && t.slug === tag.slug)));
      onAfterChange();
    } catch (e) {
      setError(friendlyActionError(e));
    } finally {
      setPending(null);
    }
  }

  /**
   * Try the move client-side first (cheap) and only round-trip on
   * success. If validation rejects, we flash a brief red outline and
   * surface the error text so the user knows why nothing happened.
   */
  async function onDropOnTag(target: Tag, payload: DragPayload) {
    setHoverKey(null);
    if (payload.dimension === target.dimension && payload.slug === target.slug) {
      return; // dropped on self
    }
    const targetId: TagId = { dimension: target.dimension, slug: target.slug };
    const result = validateTagMove(payload, targetId, tags);
    if (!result.ok) {
      setError(result.error);
      setDropFlash("reject");
      window.setTimeout(() => setDropFlash(null), 600);
      return;
    }
    const moveKey = `${payload.dimension}:${payload.slug}`;
    setMovePendingKey(moveKey);
    setError(null);
    try {
      // IF-15-01 步 4: drop-on-tag becomes a slug rename. The server
      // cascades child slugs via the path-style prefix scan.
      const updated = await moveTagAction({
        dimension: payload.dimension,
        slug: payload.slug,
        newParent: target.slug,
      });
      // IF-15-01 步 4: drag-reparent renames the slug, so the optimistic
      // state must remove the old slug AND insert the new one — a plain
      // `.map()` keyed on `t.slug === updated.slug` would miss the
      // old tag (its slug changed) and leave it duplicated.
      // IF-15-01 步 4: drag-reparent renames the slug, so the optimistic
      // state must remove the old slug AND insert the new one — a plain
      // `.map()` keyed on `t.slug === updated.slug` would miss the
      // old tag (its slug changed) and leave it duplicated. We split
      // the update into two setTags calls so the SetStateAction
      // inference doesn't have to widen Tag → ClientTag.
      setTags([
        ...tags.filter(
          (t) => !(t.dimension === payload.dimension && t.slug === payload.slug),
        ),
        updated,
      ]);
      setDropFlash("ok");
      window.setTimeout(() => setDropFlash(null), 400);
      onAfterChange();
    } catch (e) {
      setError(friendlyActionError(e));
      setDropFlash("reject");
      window.setTimeout(() => setDropFlash(null), 600);
    } finally {
      setMovePendingKey(null);
    }
  }

  /**
   * Drop on a dimension's "root" zone → detach the moving tag (set
   * its parent to null). Validation covers a no-op detach (parent is
   * already null) as a success and the action short-circuits.
   */
  async function onDropOnRoot(dimension: Dimension, payload: DragPayload) {
    setHoverKey(null);
    if (payload.dimension !== dimension) {
      // Cross-dim drop is meaningless — silently ignore.
      return;
    }
    const result = validateTagMove(payload, null, tags);
    if (!result.ok) {
      setError(result.error);
      setDropFlash("reject");
      window.setTimeout(() => setDropFlash(null), 600);
      return;
    }
    const moveKey = `${payload.dimension}:${payload.slug}`;
    setMovePendingKey(moveKey);
    setError(null);
    try {
      // IF-15-01 步 4: drop-on-root detaches by setting newParent: null.
      // Server renames the slug to its leaf segment.
      const updated = await moveTagAction({
        dimension: payload.dimension,
        slug: payload.slug,
        newParent: null,
      });
      setTags([
        ...tags.filter(
          (t) => !(t.dimension === payload.dimension && t.slug === payload.slug),
        ),
        updated,
      ]);
      setDropFlash("ok");
      window.setTimeout(() => setDropFlash(null), 400);
      onAfterChange();
    } catch (e) {
      setError(friendlyActionError(e));
      setDropFlash("reject");
      window.setTimeout(() => setDropFlash(null), 600);
    } finally {
      setMovePendingKey(null);
    }
  }

  // Helper to classify a hover target as a valid drop, an invalid
  // drop (cycle / depth), or "can't be determined" (different dim).
  // The dragover handler reads this to set dropEffect / cursor.
  function hoverState(target: Tag, payload: DragPayload | null) {
    if (!payload) return "idle" as const;
    if (payload.dimension !== target.dimension) return "cross" as const;
    if (payload.slug === target.slug) return "self" as const;
    const result = validateTagMove(
      payload,
      { dimension: target.dimension, slug: target.slug },
      tags,
    );
    return result.ok ? ("valid" as const) : ("invalid" as const);
  }

  return (
    <div
      className={cn(
        "mt-3 space-y-4 transition-colors",
        dropFlash === "ok" && "ring-1 ring-emerald-400/60",
        dropFlash === "reject" && "ring-1 ring-red-400/60",
      )}
    >
      {ALL_DIMS.map((dim) => {
        const list = grouped[dim];
        if (list.length === 0) return null;
        return (
          <section key={dim}>
            <div className="mb-1.5 flex items-center gap-2">
              <span
                className="rounded-md px-2 py-0.5 text-xs font-medium"
                style={{
                  background: `hsl(var(--tag-${dim}) / 0.15)`,
                  color: `hsl(var(--tag-${dim}-fg))`,
                }}
              >
                {dimensionNames[dim]}
              </span>
              <span className="text-xs text-muted-foreground">{list.length} 个 tag</span>
            </div>
            {/* Root drop zone — dropping here detaches the dragged tag
                from its current parent (sets parent=null). Highlighted
                when the user is dragging within this dimension. */}
            <div
              role="region"
              aria-label={`${dimensionNames[dim]} 顶层 drop 区`}
              data-drop-root={dim}
              onDragOver={(e) => {
                if (!draggingKey) return;
                const payload = readDragPayload(e);
                if (!payload || payload.dimension !== dim) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setHoverKey(`__root__:${dim}`);
              }}
              onDragLeave={(e) => {
                // Only clear if the pointer truly left the drop zone
                // (relatedTarget is null when leaving the document).
                if (e.currentTarget === e.target) {
                  if (hoverKey === `__root__:${dim}`) setHoverKey(null);
                }
              }}
              onDrop={(e) => {
                const payload = readDragPayload(e);
                if (!payload) return;
                e.preventDefault();
                onDropOnRoot(dim, payload);
                setDraggingKey(null);
              }}
              className={cn(
                "mb-1 rounded-md border border-dashed px-3 py-1.5 text-xs transition-colors",
                hoverKey === `__root__:${dim}`
                  ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "border-transparent text-muted-foreground",
              )}
            >
              拖到此处可置为顶层（清除父 tag）
            </div>
            <ul className="divide-y rounded-md border bg-card">
              {list.map((t) => {
                const key = `${t.dimension}:${t.slug}`;
                const isPending = pending === key;
                const isMovePending = movePendingKey === key;
                const isDragging = draggingKey === key;
                const isHover = hoverKey === key;
                return (
                  <li
                    key={key}
                    data-tag-row={key}
                    draggable={!isPending && !isMovePending}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData(
                        DRAG_MIME,
                        JSON.stringify({
                          dimension: t.dimension,
                          slug: t.slug,
                        } satisfies DragPayload),
                      );
                      // Some browsers (Safari) only honor setData on the
                      // FIRST dragstart; this is the canonical place to
                      // also flip React state so the row visually fades.
                      setDraggingKey(key);
                      setError(null);
                    }}
                    onDragEnd={() => {
                      setDraggingKey(null);
                      setHoverKey(null);
                    }}
                    onDragOver={(e) => {
                      if (!draggingKey) return;
                      e.preventDefault();
                      const payload = readDragPayload(e);
                      const state = hoverState(t, payload);
                      if (state === "valid") {
                        e.dataTransfer.dropEffect = "move";
                        setHoverKey(key);
                      } else if (state === "invalid" || state === "self") {
                        e.dataTransfer.dropEffect = "none";
                        setHoverKey(key);
                      } else {
                        e.dataTransfer.dropEffect = "none";
                      }
                    }}
                    onDragLeave={() => {
                      if (hoverKey === key) setHoverKey(null);
                    }}
                    onDrop={(e) => {
                      const payload = readDragPayload(e);
                      if (!payload) return;
                      e.preventDefault();
                      onDropOnTag(t, payload);
                      setDraggingKey(null);
                    }}
                    aria-grabbed={isDragging}
                    className={cn(
                      "flex items-start gap-3 px-3 py-2 text-sm transition-colors",
                      isPending && "opacity-60",
                      isMovePending && "opacity-60",
                      isDragging && "opacity-40",
                      isHover && "bg-accent ring-1 ring-emerald-400/60 ring-inset",
                      // Cursor cue — pointer for grabbable rows.
                      !isPending && !isMovePending && "cursor-grab active:cursor-grabbing",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <code className="font-mono text-xs">{t.slug}</code>
                        <span className="font-medium">{displayTagName(t, "zh")}</span>
                        {t.name_i18n.en && t.name_i18n.en !== t.name_i18n.zh && (
                          <span className="text-xs text-muted-foreground">· {t.name_i18n.en}</span>
                        )}
                        {/* IF-15-01 polish 步 4: derive parent from slug first segment */}
                        {t.slug.includes("/") && (
                          <span className="text-xs text-muted-foreground">
                            ↳ {t.slug.split("/")[0]}
                          </span>
                        )}
                      </div>
                      {t.description && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                          {t.description}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDelete(t)}
                      disabled={isPending}
                      title={`删除 ${t.slug}`}
                      aria-label={`删除 ${t.dimension} 标签 ${t.slug}`}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-700 focus:outline-none disabled:opacity-50 dark:hover:bg-red-950 dark:hover:text-red-300"
                    >
                      {isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {tags.length === 0 && (
        <p className="text-sm text-muted-foreground">还没有 tag。用上面的表单新增第一个吧。</p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {error}
        </div>
      )}

      <p className="text-[11px] text-muted-foreground">
        提示：拖动 tag 到另一 tag 上可改为其子 tag；拖到维度顶部虚线框可置为顶层。最大深度{" "}
        {MAX_SLUG_DEPTH + 1} 级；拖到自己后代上会被拒绝。
      </p>
    </div>
  );
}

/**
 * Parse the drag payload off a `DragEvent`. Returns `null` when the
 * drag didn't originate from one of our rows (e.g. a text selection,
 * a future file drag). The defensive try/catch handles browsers that
 * strip the dataTransfer after `dragend`.
 */
function readDragPayload(e: React.DragEvent): DragPayload | null {
  const raw = e.dataTransfer.getData(DRAG_MIME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as DragPayload;
    if (typeof parsed.dimension !== "string" || typeof parsed.slug !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Tiny form-field wrapper                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-foreground">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  );
}
