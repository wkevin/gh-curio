import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { Github, Library, Rss, Settings as SettingsIcon, Tags } from 'lucide-react';
import { FsEventListener } from '@/components/fs-event-listener';
import { ThemeToggle, THEME_STORAGE_KEY } from '@/components/theme-toggle';
import { ThemePresetPicker } from '@/components/theme-preset-picker';
import { KeyboardShortcuts } from '@/components/keyboard-shortcuts';
import { LocaleProvider } from '@/lib/i18n/locale-client';
import { LocaleToggle } from '@/components/locale-toggle';
import { loadConfig } from '@/lib/config';
import { loadUserConfig } from '@/lib/user-config';
import { PRESET_PALETTES, type ThemePreset } from '@/lib/theme-presets';
import { ShieldButton } from '@/components/shield-button';
import { AdminNavTabs } from '@/components/admin-nav-tabs';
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
  const [config, cookieStore, userConfig] = await Promise.all([
    loadConfig(),
    cookies(),
    loadUserConfigSafely(),
  ]);
  // IF-21-01 / UC-18-01: admin nav state — single source of truth
  // for the shield + admin-only top tabs (审计日志 / Settings). The
  // cookie peek is purely cosmetic (avoid the flash of "default
  // shield" before client hydration); middleware re-verifies on
  // every protected request.
  const adminCookie = cookieStore.get(ADMIN_COOKIE_NAME)?.value ?? null;
  const adminSecret = getAdminToken();
  const isAdminAuthenticated = adminSecret
    ? verifyCookieValue(adminCookie, adminSecret)
    : false;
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
        {/*
          IF-26-01 / UC-21-01 — RSS feed auto-discovery. Hidden when
          rss.enabled is false. The route handler at /feed.xml is the
          source of truth for the body; this <link> is purely declarative.
        */}
        {config.rss.enabled && (
          <link
            rel="alternate"
            type="application/rss+xml"
            href="/feed.xml"
            title="gh-curio activity"
          />
        )}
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
                IF-21-01 / UC-18-01: admin-only top tabs (审计日志 /
                Settings) render AT the same chrome level as the
                regular nav, but only when the cookie is valid.
                Tag-domain admin entry points (e.g. reconcile) live
                in `components/tags-admin-actions.tsx` rendered on
                `/tags`, NOT here — see add.md §6.4.
              */}
              <AdminNavTabs isAdminAuthed={isAdminAuthenticated} />
            </nav>

            <div className="ml-auto flex items-center gap-2">
              {/*
                IF-21-01 / UC-18-01: shield is the SINGLE entry / exit
                point for admin mode. Logged-out → link to
                `/admin/login`. Logged-in → form-posting button that
                triggers `shieldLogoutAction` (server action that
                clears the cookie and redirects to `/`). The full
                implementation lives in `components/shield-button.tsx`.
              */}
              <ShieldButton isAdminAuthed={isAdminAuthenticated} />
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
              {/*
                IF-26-01 / UC-21-01 — RSS feed link. Renders only when
                `rss.enabled` is true. Opens in a new tab so the in-app
                navigation isn't interrupted by a feed reader pulling the
                document; `rel="alternate"` signals the semantic role to
                crawlers and screen readers.
              */}
              {config.rss.enabled && (
                <Link
                  href="/feed.xml"
                  target="_blank"
                  rel="alternate"
                  type="application/rss+xml"
                  className="rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
                  aria-label="RSS feed"
                  title="RSS feed"
                >
                  <Rss className="h-4 w-4" />
                </Link>
              )}
              <Link
                href="https://github.com/wkevin/gh-curio"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
                aria-label="GitHub"
              >
                <Github className="h-4 w-4" />
              </Link>
              {/*
                "添加 repo" lives only on the list page's top-right toolbar
                (app/page.tsx) — the header no longer duplicates it.
              */}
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
