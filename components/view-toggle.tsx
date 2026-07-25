'use client';

import Link from 'next/link';
import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LayoutGrid, List } from 'lucide-react';
import { cn } from '@/lib/utils';
import { setViewPreference } from '@/server/actions/preferences';
import { useLocale } from '@/lib/i18n/locale-client';

type ViewMode = 'card' | 'list';

/**
 * UC-01-02 — view toggle. Click persists the choice via `setViewPreference`
 * (server action sets the `gh-curio-view` cookie) AND navigates to the
 * URL that re-renders the page with the matching `?view=` search param.
 *
 * Both halves are necessary:
 *   - the cookie carries the preference when the user later lands on `/`
 *     without a query param (cross-page navigation, cold reload)
 *   - the search param keeps the URL bookmarkable / shareable
 *
 * We `e.preventDefault()` and navigate via `router.push()` rather than
 * letting the `<Link>` do the navigation natively so the cookie write
 * completes before the new RSC payload is requested — otherwise the
 * server reads a stale cookie value and the page flashes the wrong view
 * for one frame.
 */
export function ViewToggle({
  current,
  cardHref,
  listHref,
}: {
  current: ViewMode;
  cardHref: string;
  listHref: string;
}) {
  const router = useRouter();
  const { t } = useLocale();
  const [isPending, startTransition] = useTransition();

  const handleClick =
    (view: ViewMode, href: string) =>
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (current === view) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      startTransition(async () => {
        await setViewPreference(view);
        router.push(href);
        router.refresh();
      });
    };

  return (
    <div
      role="group"
      aria-label={t('view.toggle.label')}
      className="inline-flex rounded-md border bg-card p-0.5"
      data-pending={isPending || undefined}
    >
      <Link
        href={cardHref}
        onClick={handleClick('card', cardHref)}
        aria-current={current === 'card' ? 'page' : undefined}
        aria-pressed={current === 'card'}
        className={cn(
          'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors focus:outline-none',
          current === 'card'
            ? 'bg-muted-foreground text-background'
            : 'text-muted-foreground hover:text-foreground',
        )}
        title={t('view.toggle.cardTitle')}
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        {t('view.toggle.card')}
      </Link>
      <Link
        href={listHref}
        onClick={handleClick('list', listHref)}
        aria-current={current === 'list' ? 'page' : undefined}
        aria-pressed={current === 'list'}
        className={cn(
          'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors focus:outline-none',
          current === 'list'
            ? 'bg-muted-foreground text-background'
            : 'text-muted-foreground hover:text-foreground',
        )}
        title={t('view.toggle.listTitle')}
      >
        <List className="h-3.5 w-3.5" />
        {t('view.toggle.list')}
      </Link>
    </div>
  );
}