'use client';

/**
 * First-visit onboarding banner (M8-T5).
 *
 * A 3-step intro card shown above the empty repo list. Walks a brand-new
 * user through:
 *
 *   1. 配置 GitHub token (link to README / .env docs — the token is
 *      `process.env.GITHUB_TOKEN`, there's no in-app UI for it).
 *   2. 添加第一个 repo (CTA → /repos/new).
 *   3. 试试 tag 筛选 (CTA → /tags).
 *
 * Dismissal model:
 *   - `localStorage[STORAGE_KEY]` records dismissal. Once set, the banner
 *     stays hidden until the key is cleared (devtools, or a future
 *     "reset onboarding" affordance).
 *   - Reading localStorage is wrapped in try/catch — Safari private mode
 *     and quota-exceeded edge cases shouldn't break the page.
 *   - The component renders nothing on the server (we don't know
 *     localStorage state at SSR time). The first client paint is a blank
 *     space, then we hydrate. That keeps SSR output deterministic and
 *     avoids a hydration mismatch warning, at the cost of a tiny flash
 *     on the very first visit.
 *
 * A11y:
 *   - `role="region"` + labelled heading so screen readers announce it
 *     as a discrete unit ("Onboarding").
 *   - The dismiss button is the only focusable control on each step card;
 *     the step description includes a clear action ("Set it in .env →
 *     see README").
 *   - The card is purely presentational — no focus trap, no Escape-to-close.
 *     Escape here would steal focus from typing surfaces (note editor,
 *     tag filter) for negligible gain.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BookOpen, GitBranch, Tags, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** localStorage key. Kept in sync with `docs/tasks.md` M8-T5 sub-items. */
export const ONBOARDING_STORAGE_KEY = 'gh-curio-onboarding-dismissed';

interface Step {
  /** Lucide icon component for the step's heading. */
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  title: string;
  body: React.ReactNode;
  cta?: { label: string; href: string };
}

const STEPS: readonly Step[] = [
  {
    icon: BookOpen,
    title: '1. 配置 GitHub token',
    body: (
      <>
        在仓库根目录的 <code className="rounded bg-muted px-1 font-mono text-xs">.env</code>{' '}
        里设置 <code className="rounded bg-muted px-1 font-mono text-xs">GITHUB_TOKEN</code>
        ，可以把 GitHub API 限额从 60/小时提升到 5000/小时。token 不走 UI（详细见{' '}
        <code className="rounded bg-muted px-1 font-mono text-xs">.env.example</code>）。
      </>
    ),
  },
  {
    icon: GitBranch,
    title: '2. 添加第一个 repo',
    body: (
      <>粘贴一个 GitHub URL（或 <code className="rounded bg-muted px-1 font-mono text-xs">owner/name</code>
      ），我们会抓取元数据并让 Claude 推荐 tag，确认后才落盘。
    </>
    ),
    cta: { label: '添加 repo', href: '/repos/new' },
  },
  {
    icon: Tags,
    title: '3. 试试 tag 筛选',
    body: (
      <>
        每个 repo 有 4 个 tag 维度（形态 / 模态 / 任务 / 应用领域）。进 tag
        页面浏览全词表，回到首页左侧勾选即可多维筛选。
      </>
    ),
    cta: { label: '打开 tag 词表', href: '/tags' },
  },
];

export function OnboardingBanner() {
  // Three states: `loading` (SSR / first paint before effect runs),
  // `visible` (show the banner), `dismissed` (return null). The
  // `loading → visible` transition is what produces the small flash on
  // first visit — acceptable given the banner's transient nature.
  const [status, setStatus] = useState<'loading' | 'visible' | 'dismissed'>('loading');

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
    } catch {
      // localStorage can throw in private mode; if we can't read it,
      // treat the user as fresh and show the banner. Better to over-onboard
      // a power user than to silently hide guidance from someone who needs it.
    }
    setStatus(dismissed ? 'dismissed' : 'visible');
  }, []);

  function dismiss() {
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    } catch {
      // Same posture as the read — losing persistence across reloads is
      // preferable to blocking the dismiss click on a storage failure.
    }
    setStatus('dismissed');
  }

  if (status !== 'visible') return null;

  return (
    <section
      id="onboarding"
      role="region"
      aria-label="Onboarding 引导"
      className="relative mb-8 overflow-hidden rounded-xl border bg-card p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">欢迎来到 gh-curio</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            3 步带你跑通一个 repo：从 token 到 tag 筛选。
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="关闭引导"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground focus:outline-none"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <ol className="mt-5 grid gap-4 md:grid-cols-3">
        {STEPS.map((step) => {
          const Icon = step.icon;
          return (
            <li
              key={step.title}
              className={cn(
                'flex flex-col rounded-lg border bg-background p-4',
                'transition-colors hover:border-foreground/20',
              )}
            >
              <div className="flex items-center gap-2">
                <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
                <h3 className="text-sm font-semibold">{step.title}</h3>
              </div>
              <p className="mt-2 flex-1 text-sm text-muted-foreground">{step.body}</p>
              {step.cta && (
                <Link
                  href={step.cta.href}
                  className="mt-3 inline-flex w-fit items-center gap-1 text-sm font-medium text-foreground underline-offset-2 hover:underline focus:outline-none"
                >
                  {step.cta.label} →
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}