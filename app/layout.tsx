import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { Github, Library, Plus, Settings as SettingsIcon, Shield, Tags } from 'lucide-react';
import { FsEventListener } from '@/components/fs-event-listener';
import { ThemeToggle, THEME_STORAGE_KEY } from '@/components/theme-toggle';
import { ThemePresetPicker } from '@/components/theme-preset-picker';
import { KeyboardShortcuts } from '@/components/keyboard-shortcuts';
import { LocaleProvider } from '@/lib/i18n/locale-client';
import { LocaleToggle } from '@/components/locale-toggle';
import { loadConfig } from '@/lib/config';
import { loadUserConfig } from '@/lib/user-config';
import { PRESET_PALETTES, type ThemePreset } from '@/lib/theme-presets';
import { getUiVisibility } from '@/lib/ui-visibility';
import {
  ADMIN_COOKIE_NAME,
  getAdminToken,
  verifyCookieValue,
} from '@/lib/admin-token';
import './globals.css';

export const metadata: Metadata = {
  title: 'gh-curio',
  description:
    'Personal GitHub repo knowledge base — multi-dimensional tags + private Markdown notes.',
};

/**
 * Inline script that runs before paint to align `<html class="dark">` with
 * the effective theme. Kept tiny on purpose; the full FOUC-safe contract is:
 *
 *   1. `localStorage[STORAGE_KEY]` wins — an explicit user choice via
 *      `components/theme-toggle.tsx` always overrides the server-rendered
 *      class. Both branches (add AND remove) are handled so a user who
 *      chose light over a dark-config default sees the right colour from
 *      frame 0.
 *   2. Otherwise fall back to `config.theme` baked into the page (the
 *      `__THEME__` placeholder is replaced at render time).
 *   3. `system` defers to `prefers-color-scheme`.
 *
 * The whole script is wrapped in `try/catch` — `localStorage` can throw
 * in private-browsing mode and `matchMedia` may be missing on very old
 * browsers, and we'd rather fall through to the server-rendered class
 * than block paint with an error.
 */
const themeBootstrap = `(function(){try{var s=null;try{s=localStorage.getItem('${THEME_STORAGE_KEY}');}catch(e){}var t=s||__THEME__;var m=t==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;var d=t==='dark'||(t==='system'&&m);var c=document.documentElement.classList;if(d){c.add('dark');}else{c.remove('dark');}}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // IF-10-07 — load the user's config on every server render so the
  // active locale is in the FIRST PAINT. Failures here are
  // recoverable (default `zh` is applied) but we surface the error
  // through the provider so the LocaleToggle can display it.
  const loadUserConfigSafely = async () => {
    try {
      return { config: await loadUserConfig(), error: null as string | null };
    } catch (e) {
      return {
        config: { locale: 'zh' as const, themePreset: 'default' as const },
        error: `加载用户配置失败：${(e as Error).message}`,
      };
    }
  };
  const [config, ui, cookieStore, userConfig] = await Promise.all([
    loadConfig(),
    getUiVisibility(),
    cookies(),
    loadUserConfigSafely(),
  ]);
  // M13-T2: the admin icon button always shows (per spec — single-user
  // project, admin is always reachable). We peek at the cookie here so
  // the destination flips between `/admin/login` and `/admin` without
  // waiting for the user to click. The middleware still re-verifies
  // the HMAC on every request, so this is just a cosmetic hint.
  const adminCookie = cookieStore.get(ADMIN_COOKIE_NAME)?.value ?? null;
  const adminSecret = getAdminToken();
  const isAdminAuthenticated = adminSecret
    ? verifyCookieValue(adminCookie, adminSecret)
    : false;
  const adminHref = isAdminAuthenticated ? '/admin' : '/admin/login';
  const htmlClass = config.theme === 'dark' ? 'dark' : undefined;
  const bootstrap = themeBootstrap.replace('__THEME__', JSON.stringify(config.theme));
  // Map locale to the `<html lang>` attribute the browser uses for
  // hyphenation / screen-reader pronunciation / search-engine hints.
  // 'zh' → 'zh-CN' (the existing default), 'en' → 'en'.
  const htmlLang = userConfig.config.locale === 'en' ? 'en' : 'zh-CN';
  // UC-07-05 — theme preset. The active palette is applied via inline
  // `<style>` so the FIRST PAINT already shows the right colors (no
  // flash from default → chosen). `data-theme-preset` on `<html>` lets
  // CSS rules scope overrides to the chosen palette only (rather than
  // leaking into other browsers / contexts that didn't ask for it).
  const themePreset: ThemePreset = userConfig.config.themePreset ?? 'default';
  const paletteCss = `:root[data-theme-preset="${themePreset}"] {
  --tag-shape: ${PRESET_PALETTES[themePreset].shape};
  --tag-modality: ${PRESET_PALETTES[themePreset].modality};
  --tag-task: ${PRESET_PALETTES[themePreset].task};
  --tag-domain: ${PRESET_PALETTES[themePreset].domain};
  --accent: ${PRESET_PALETTES[themePreset].accent};
}`;
  return (
    <html
      lang={htmlLang}
      suppressHydrationWarning
      className={htmlClass}
      data-theme-preset={themePreset}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootstrap }} />
        <style dangerouslySetInnerHTML={{ __html: paletteCss }} />
      </head>
      <body className="min-h-screen flex flex-col">
        {/* Skip-to-content link (M8-T3). First focusable element on the page
            so a Tab key from a cold load drops the user straight past the
            header nav. Hidden by default via clip-path, revealed on focus. */}
        <a href="#main" className="skip-link">
          跳到主内容
        </a>

        {/* Subscribes to /api/events (SSE); router.refresh()es on file changes
            so external edits (vim, etc.) flow back into the server-rendered
            tree without a manual reload. Renders nothing. */}
        <FsEventListener />
        {/* Global keyboard shortcuts (g+a, g+t, ?). Renders the cheat sheet
            dialog when `?` is pressed; otherwise mounts a single keydown
            listener and stays invisible. */}
        <KeyboardShortcuts />
        {/* IF-10-06 / UC-07-07 / UC-07-08 — locale provider wraps the
            entire UI so every component below can call useLocale().
            The initial locale is resolved on the server (RSC reads
            $USER_ROOT/config.json), so the first paint already has the
            correct language. After the user toggles, router.refresh()
            re-renders all server components under this layout with the
            new locale — no full page reload. */}
        <LocaleProvider initialLocale={userConfig.config.locale} initialError={userConfig.error}>
        <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="mx-auto flex h-14 max-w-screen-2xl items-center gap-6 px-6">
            <Link href="/" className="flex items-center gap-2 rounded-md font-semibold focus:outline-none">
              <Library className="h-5 w-5" />
              <span>gh-curio</span>
            </Link>

            <nav className="flex items-center gap-1 text-sm text-muted-foreground">
              <Link
                href="/"
                className="rounded-md px-3 py-1.5 hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
              >
                仓库
              </Link>
              <Link
                href="/tags"
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
              >
                <Tags className="h-3.5 w-3.5" />
                标签
              </Link>
              <Link
                href="/settings"
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
              >
                <SettingsIcon className="h-3.5 w-3.5" />
                看板
              </Link>
              {/*
                Trash moved OFF the top-level nav into the dashboard
                (`/settings`) — it's an infrequent action and rare for
                web apps to surface "trash" at the global chrome. Still
                accessible via the dashboard quick-link. Gate
                `canViewTrash` is checked there, not here.
              */}
            </nav>

            <div className="ml-auto flex items-center gap-2">
              {/*
                M13-T2: admin entry point — always shown (single-user
                app). Destination swaps between /admin (already authed)
                and /admin/login (not yet). The button itself does NOT
                enforce any visibility; the route handlers do.
              */}
              <Link
                href={adminHref}
                className={
                  isAdminAuthenticated
                    ? 'rounded-md p-2 bg-primary/10 text-primary hover:bg-primary/20 focus:outline-none transition-colors'
                    : 'rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors'
                }
                aria-label={isAdminAuthenticated ? '管理（已登录）' : '管理（登录）'}
                title={isAdminAuthenticated ? '管理（已登录）' : '管理'}
              >
                <Shield className={isAdminAuthenticated ? 'h-4 w-4 fill-primary/20' : 'h-4 w-4'} />
              </Link>
              <ThemeToggle />
              {/* UC-07-05 — theme preset picker. Independent from
                  dark/light (composes with the system/light/dark
                  toggle above). Inline <style> in <head> already
                  applied the chosen palette to first paint. */}
              <ThemePresetPicker initial={themePreset} />
              {/* UC-07-07 — language dropdown. Client component; reads
                  locale from context so the label re-renders on toggle
                  without a server round-trip. */}
              <LocaleToggle />
              <Link
                href="https://github.com"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
                aria-label="GitHub"
              >
                <Github className="h-4 w-4" />
              </Link>
              {/*
                M13-T1: header "添加 repo" button is hidden when
                `canAddRepo=false`. The matching server action
                `addRepoAction` ALSO rejects the call server-side, so a
                client that POSTs directly still gets a 403-style error.
              */}
              {ui.canAddRepo && (
                <Link
                  href="/repos/new"
                  className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none transition-opacity"
                >
                  <Plus className="h-4 w-4" />
                  添加 repo
                </Link>
              )}
            </div>
          </div>
        </header>

        {/* id="main" is the skip-link target from the .skip-link above.
            tabIndex=-1 lets it receive programmatic focus without putting
            it in the natural Tab order — combined with the global
            :focus-visible outline suppression below, the skip link can
            move focus here without painting a ring on the entire content
            area. */}
        <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
          {children}
        </main>

        <footer className="border-t py-4 text-center text-xs text-muted-foreground">
          <p>gh-curio · 个人 GitHub 仓库知识库</p>
        </footer>
        </LocaleProvider>
      </body>
    </html>
  );
}
