'use client';

import { useEffect, useRef, useState } from 'react';
import { Transformer } from 'markmap-lib';
import { Markmap, loadCSS, loadJS } from 'markmap-view';

/**
 * IF-10-05 — note-mindmap component.
 *
 * Renders a markdown string as a collapsible mind-map (markmap).
 * The transformer parses the markdown into a hierarchical tree where
 * each heading becomes a node, and inline content (paragraphs, lists)
 * hangs off its parent heading as child nodes.
 *
 * Why markmap-view / markmap-lib:
 *   - Pure browser implementation; no extra server-side rendering cost.
 *   - Renders to SVG so it scales crisply and is themeable via CSS vars.
 *   - The transformer is the recommended entry point for both libraries
 *     and handles asset bootstrapping for the d3 / view runtime.
 *
 * Lifecycle:
 *   1. First mount: create the Markmap instance on the SVG ref.
 *   2. On `content` change: feed the new tree via `setData()` instead
 *      of recreating the instance (preserves zoom + pan state).
 *   3. Unmount: call `destroy()` to release the SVG + listeners.
 *
 * The component intentionally re-creates the Markmap instance only on
 * mount; subsequent updates use `setData` so the user's current zoom
 * level and pan offset survive re-renders triggered by upstream
 * state changes (e.g. auto-save, locale toggle).
 */
export function NoteMindmap({ markdown }: { markdown: string }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const mmRef = useRef<Markmap | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Build / re-build the Markmap instance on mount and on markdown
  // change. We re-use `setData` when an instance already exists so the
  // user's pan / zoom state isn't reset.
  useEffect(() => {
    let cancelled = false;
    const svg = svgRef.current;
    if (!svg) return;

    async function render() {
      try {
        const transformer = new Transformer();
        const { root, features } = transformer.transform(markdown);
        // `features` is a `{ [pluginName]: boolean }` map of which
        // plugins the content actually used. Resolve them to the
        // concrete CSSItem[] / JSItem[] assets the view layer needs.
        const assets = transformer.getUsedAssets(features);
        if (assets.styles?.length) {
          await loadCSS(assets.styles);
        }
        if (assets.scripts?.length) {
          await loadJS(assets.scripts);
        }
        if (cancelled) return;
        if (!mmRef.current) {
          mmRef.current = Markmap.create(svg as SVGSVGElement, undefined, root);
        } else {
          mmRef.current.setData(root);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message || '脑图渲染失败');
      }
    }

    void render();
    return () => {
      cancelled = true;
    };
  }, [markdown]);

  // Tear down on unmount so a hot-reload doesn't leak the previous
  // SVG listeners.
  useEffect(() => {
    return () => {
      mmRef.current?.destroy();
      mmRef.current = null;
    };
  }, []);

  if (error) {
    return (
      <p
        role="alert"
        className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
      >
        脑图渲染失败：{error}
      </p>
    );
  }

  return (
    <div
      className="min-h-[12rem] rounded-md border bg-muted/30 p-2"
      data-testid="note-mindmap"
    >
      <svg
        ref={svgRef}
        className="h-full w-full"
        style={{ minHeight: '12rem' }}
      />
    </div>
  );
}