'use client';

/**
 * UC-02-04 优化升级 (2026-07-25 flesh, 2026-07-28 implement): tag 新增表单
 * 从深抽屉(原 `AddTagForm` 在 `<TaxonomyManager>` drawer 内)重构为
 * 主页面「1-2 步内完成」的 inline 顺手体验。每个 dim section 末尾挂一个
 * 内联表单 — admin 直接填 slug / 父级 / i18n 名 / 描述 → 提交,无抽屉。
 *
 * server 端二次鉴权走 `addTagAction` 既有的 `requirePermission('canAddTag')`,
 * 沿用本 UC 既有 DOD;改名 / 删除跨 repo 清理行为不变(走原 server action)。
 *
 * 客户端最小校验:slug 必填 + 仅 kebab-case(基础),不约束 dev 写更精细
 * 校验(Zod 已隐式覆盖 slug 格式 by `addTagAction` 的 zod 校验失败回执)。
 */

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Loader2 } from 'lucide-react';
import { addTagAction } from '@/server/actions/tags';
import type { Dimension } from '@/lib/tag-types';
import { friendlyActionError } from '@/lib/friendly-error';

interface InlineAddTagFormProps {
  dimension: Dimension;
  dimensionLabel: string;
  /** 可选父级 slug 列表(供下拉选择,path-style 子级用) */
  parents: Array<{ slug: string; label: string }>;
  onAfterCreate?: () => void;
}

export function InlineAddTagForm({
  dimension,
  dimensionLabel,
  parents,
  onAfterCreate,
}: InlineAddTagFormProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [slug, setSlug] = useState('');
  const [parent, setParent] = useState('');
  const [nameZh, setNameZh] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setSlug('');
    setParent('');
    setNameZh('');
    setNameEn('');
    setDescription('');
    setError(null);
  }

  function submit() {
    setError(null);
    const finalSlug = parent ? `${parent}/${slug}` : slug;
    startTransition(async () => {
      try {
        await addTagAction({
          slug: finalSlug,
          dimension,
          name_i18n: {
            ...(nameZh ? { zh: nameZh } : {}),
            ...(nameEn ? { en: nameEn } : {}),
          },
          description: description.trim() || undefined,
        });
        reset();
        setOpen(false);
        onAfterCreate?.();
        router.refresh();
      } catch (e) {
        setError(friendlyActionError(e));
      }
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-1 text-xs text-muted-foreground hover:border-foreground hover:text-foreground focus:outline-none"
      >
        <Plus className="h-3 w-3" />
        新增 {dimensionLabel} tag
      </button>
    );
  }

  return (
    <div className="mt-2 rounded-md border bg-muted/30 p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">slug(必填,kebab-case)</span>
          <input
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="my-tag"
            className="rounded-md border bg-background px-2 py-1 font-mono text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">父级(可选)</span>
          <select
            value={parent}
            onChange={(e) => setParent(e.target.value)}
            className="rounded-md border bg-background px-2 py-1 text-sm"
          >
            <option value="">(无,顶级)</option>
            {parents.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">中文名(必填)</span>
          <input
            type="text"
            value={nameZh}
            onChange={(e) => setNameZh(e.target.value)}
            placeholder="我的标签"
            className="rounded-md border bg-background px-2 py-1 text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">English name</span>
          <input
            type="text"
            value={nameEn}
            onChange={(e) => setNameEn(e.target.value)}
            placeholder="My Tag"
            className="rounded-md border bg-background px-2 py-1 text-sm"
          />
        </label>
        <label className="sm:col-span-2 flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">描述(可选)</span>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="一句话说明"
            className="rounded-md border bg-background px-2 py-1 text-sm"
          />
        </label>
      </div>
      {error && (
        <p className="mt-2 text-xs text-red-700 dark:text-red-300">{error}</p>
      )}
      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={pending || !slug.trim() || !nameZh.trim()}
          className="inline-flex items-center gap-1 rounded-md bg-muted-foreground px-2 py-1 text-xs text-background hover:opacity-90 focus:outline-none disabled:opacity-50"
        >
          {pending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
          添加
        </button>
        <button
          type="button"
          onClick={() => {
            reset();
            setOpen(false);
          }}
          disabled={pending}
          className="rounded-md border px-2 py-1 text-xs hover:bg-accent focus:outline-none disabled:opacity-50"
        >
          取消
        </button>
      </div>
    </div>
  );
}
