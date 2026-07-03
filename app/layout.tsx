import type { Metadata } from 'next';
import Link from 'next/link';
import { Github, Library, Plus, Settings as SettingsIcon, Tags, Trash2 } from 'lucide-react';
import { FsEventListener } from '@/components/fs-event-listener';
import { loadConfig } from '@/lib/config';
import './globals.css';

export const metadata: Metadata = {
  title: 'gh-curio',
  description:
    'Personal GitHub repo knowledge base — multi-dimensional tags + private Markdown notes.',
};

// Inline script that runs before paint to align <html class="dark"> with
// the user's `theme` setting. The `system` value defers to OS preference via
// `prefers-color-scheme`. Kept tiny on purpose — the full FOUC-safe story
// (localStorage persistence, toggle UI) lives in M8-T2.
const themeBootstrap = `(function(){try{var t=__THEME__;var d=t==='dark'||(t==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d){document.documentElement.classList.add('dark');}}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const config = await loadConfig();
  const htmlClass = config.theme === 'dark' ? 'dark' : undefined;
  const bootstrap = themeBootstrap.replace('__THEME__', JSON.stringify(config.theme));
  return (
    <html lang="en" suppressHydrationWarning className={htmlClass}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootstrap }} />
      </head>
      <body className="min-h-screen flex flex-col">
        {/* Subscribes to /api/events (SSE); router.refresh()es on file changes
            so external edits (vim, etc.) flow back into the server-rendered
            tree without a manual reload. Renders nothing. */}
        <FsEventListener />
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
                Repos
              </Link>
              <Link
                href="/tags"
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
              >
                <Tags className="h-3.5 w-3.5" />
                Tags
              </Link>
              <Link
                href="/settings"
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
              >
                <SettingsIcon className="h-3.5 w-3.5" />
                Settings
              </Link>
              <Link
                href="/trash"
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Trash
              </Link>
            </nav>

            <div className="ml-auto flex items-center gap-2">
              <Link
                href="https://github.com"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-accent-foreground focus:outline-none transition-colors"
                aria-label="GitHub"
              >
                <Github className="h-4 w-4" />
              </Link>
              <Link
                href="/repos/new"
                className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 focus:outline-none transition-opacity"
              >
                <Plus className="h-4 w-4" />
                Add Repo
              </Link>
            </div>
          </div>
        </header>

        <main className="flex-1">{children}</main>

        <footer className="border-t py-4 text-center text-xs text-muted-foreground">
          <p>gh-curio · a personal cabinet of GitHub curiosities</p>
        </footer>
      </body>
    </html>
  );
}
