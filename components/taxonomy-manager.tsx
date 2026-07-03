'use client';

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
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { addTagAction, deleteTagAction } from '@/server/actions/tags';
import { ALL_DIMS, type Dimension } from '@/lib/tag-types';
import { cn } from '@/lib/utils';
import { friendlyActionError } from '@/lib/friendly-error';
import type { Tag } from '@/lib/taxonomy';

export interface TaxonomyManagerProps {
  /** The current taxonomy snapshot, server-fetched. */
  taxonomy: Tag[];
  /** Human-friendly dimension labels keyed by dimension id, for the form
   *  and the list group headings. Server-fetched alongside the taxonomy. */
  dimensionNames: Record<Dimension, string>;
}

const EMPTY_FORM = {
  slug: '',
  dimension: 'shape' as Dimension,
  name: '',
  description: '',
  parent: '',
};

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

export function TaxonomyManager({ taxonomy, dimensionNames }: TaxonomyManagerProps) {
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
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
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
        Manage tags
      </button>

      {open && (
        <TaxonomyDrawer
          tags={tags}
          setTags={setTags}
          dimensionNames={dimensionNames}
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
}

function TaxonomyDrawer({ tags, setTags, dimensionNames, onClose, onAfterChange }: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  // Move focus to the close button on mount so keyboard users can dismiss
  // the drawer immediately. The backdrop is a `<button>` too so Tab cycles
  // through every interactive element predictably.
  useEffect(() => {
    closeBtnRef.current?.focus();
  }, []);

  return (
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label="Manage tags"
    >
      {/* Backdrop — clicking it closes the drawer. Using a real <button> so
          the click target is keyboard-focusable; aria-hidden is wrong here
          because the backdrop IS part of the dialog. */}
      <button
        type="button"
        aria-label="Close manage tags"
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
          <h2 className="text-base font-semibold">Manage tags</h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus:outline-none"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <AddTagForm
            tags={tags}
            setTags={setTags}
            dimensionNames={dimensionNames}
            onAfterChange={onAfterChange}
          />

          <div className="mt-6 border-t pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Existing tags ({tags.length})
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
    () => tags.filter((t) => t.dimension === form.dimension).sort((a, b) => a.slug.localeCompare(b.slug)),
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
    if (!SLUG_RE.test(slug)) {
      setError('Slug 格式无效，应为 kebab-case（小写字母 / 数字 / 连字符，开头必须为字母或数字）');
      return;
    }
    if (form.name.trim().length === 0) {
      setError('请填写 tag 显示名（name）');
      return;
    }

    setPending(true);
    try {
      const created = await addTagAction({
        slug,
        dimension: form.dimension,
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        parent: form.parent || null,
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
        Add a new tag
      </h3>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Slug" hint="kebab-case, e.g. audio-classification">
          <input
            type="text"
            value={form.slug}
            onChange={(e) => update('slug', e.target.value)}
            placeholder="my-new-tag"
            spellCheck={false}
            className="block w-full rounded-md border border-input bg-background px-3 py-1.5 font-mono text-sm focus:outline-none"
            aria-invalid={form.slug.length > 0 && !SLUG_RE.test(form.slug)}
          />
        </Field>

        <Field label="Dimension">
          <select
            value={form.dimension}
            onChange={(e) => update('dimension', e.target.value as Dimension)}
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

      <Field label="Name" hint="显示名（中文 / 英文均可）">
        <input
          type="text"
          value={form.name}
          onChange={(e) => update('name', e.target.value)}
          placeholder="My new tag"
          className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none"
        />
      </Field>

      <Field label="Description" hint="可选，会显示在 tag 详情页">
        <textarea
          value={form.description}
          onChange={(e) => update('description', e.target.value)}
          rows={2}
          placeholder="What does this tag mean? When should it be applied?"
          className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none"
        />
      </Field>

      <Field label="Parent" hint="可选 — 同 dimension 的父 tag">
        <select
          value={form.parent}
          onChange={(e) => update('parent', e.target.value)}
          className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none"
        >
          <option value="">— None (top-level) —</option>
          {parentOptions.map((p) => (
            <option key={`${p.dimension}:${p.slug}`} value={p.slug}>
              {p.slug} {p.name !== p.slug ? `· ${p.name}` : ''}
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
          className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none disabled:opacity-50"
        >
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Add tag
        </button>
        <button
          type="button"
          onClick={reset}
          disabled={pending}
          className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent focus:outline-none disabled:opacity-50"
        >
          Reset
        </button>
        {pending && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" role="status">
            <Loader2 className="h-3 w-3 animate-spin" />
            Saving…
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

function TagList({ tags, setTags, dimensionNames, onAfterChange }: ListProps) {
  const [pending, setPending] = useState<Dimension | string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const out: Record<Dimension, Tag[]> = {
      shape: [],
      modality: [],
      task: [],
      'domain-app': [],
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
        `Delete tag "${tag.name}" (${tag.dimension}:${tag.slug}) and remove it from all repos? This cannot be undone.`,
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

  return (
    <div className="mt-3 space-y-4">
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
                  color: `hsl(var(--tag-${dim}))`,
                }}
              >
                {dimensionNames[dim]}
              </span>
              <span className="text-xs text-muted-foreground">{list.length} tags</span>
            </div>
            <ul className="divide-y rounded-md border bg-card">
              {list.map((t) => {
                const key = `${t.dimension}:${t.slug}`;
                const isPending = pending === key;
                return (
                  <li
                    key={key}
                    className={cn(
                      'flex items-start gap-3 px-3 py-2 text-sm',
                      isPending && 'opacity-60',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <code className="font-mono text-xs">{t.slug}</code>
                        <span className="font-medium">{t.name}</span>
                        {t.parent && (
                          <span className="text-xs text-muted-foreground">↳ {t.parent}</span>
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
                      title={`Delete ${t.slug}`}
                      aria-label={`Delete ${t.dimension} tag ${t.slug}`}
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
        <p className="text-sm text-muted-foreground">
          No tags yet. Use the form above to add the first one.
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {error}
        </div>
      )}
    </div>
  );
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
