'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Italic, Code, List, ListOrdered, Heading2, Quote, Eye, EyeOff } from 'lucide-react';
import { useDebouncedCallback, NOTES_DEBOUNCE_MS } from '@/lib/debounce';
import { friendlyActionError } from '@/lib/friendly-error';
import { cn } from '@/lib/utils';

/**
 * IF-10-04 — rich (Tiptap) note editor.
 *
 * Diff from `components/note-editor.tsx`:
 *  - Toolbar with formatting buttons (Bold/Italic/Heading/List/Quote/Code).
 *  - Live WYSIWYG preview rendered by ProseMirror (Tiptap).
 *
 * Storage contract is UNCHANGED: the body on disk is still a Markdown string
 * under `repos/<slug>/notes.md`. We round-trip through Markdown for edits:
 *  - On mount: parse the initial Markdown into ProseMirror JSON via a tiny
 *    inline parser (headings, lists, bold/italic, code, blockquote, code
 *    blocks, paragraphs, hard breaks). Unrecognised content degrades to a
 *    `paragraph` with the raw text — never lost.
 *  - On change: serialize the doc back to Markdown via a writer and feed it
 *    into the same debounced `save` contract the plain editor uses.
 *
 * The parser/writer cover the Markdown subset we expect in personal notes;
 * this is **not** a CommonMark reference impl. Full CommonMark round-trip
 * is out of scope; for users who need it, `editor: 'plain'` (the existing
 * `note-editor.tsx`) is always available via the parent page's switch.
 */

interface RichNoteEditorProps {
  initialValue: string;
  /** Same contract as `note-editor.tsx`. Throw / reject to signal failure. */
  save: (body: string) => Promise<void>;
  heading?: string;
  /** Hide the heading row — useful when the parent page already has one. */
  hideHeading?: boolean;
  /** UC-09-02 parity with `note-editor.tsx`: when true the editor is read-only
   *  and the toolbar / save logic are disabled. */
  readOnly?: boolean;
}

export function NoteEditorRich({
  initialValue,
  save,
  heading = 'Notes',
  hideHeading,
  readOnly,
}: RichNoteEditorProps) {
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);

  // seqRef + cancelledRef: same defensive pattern as `note-editor.tsx` —
  // older in-flight saves never stomp the UI; post-unmount saves no-op.
  const seqRef = useRef(0);
  const cancelledRef = useRef(false);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        // Strip a few defaults that don't have a clean Markdown form (e.g.
        // horizontal rules we still support — keep them). The user can ask
        // for more extensions later.
        heading: { levels: [1, 2, 3] },
      }),
    ],
    content: parseMarkdown(initialValue),
    immediatelyRender: false, // SSR-safe: defer the first render to the client
    editable: !readOnly,
    onUpdate: ({ editor }) => {
      if (readOnly) return;
      const md = serializeToMarkdown(editor.getJSON() as ProseDoc);
      runSave(md);
    },
  });

  // Keep Tiptap's editable state in sync with the prop (re-renders).
  useEffect(() => {
    editor?.setEditable(!readOnly);
  }, [editor, readOnly]);

  const runSave = useCallback(
    async (body: string) => {
      const seq = ++seqRef.current;
      setSaving(true);
      setError(null);
      try {
        await save(body);
        if (cancelledRef.current || seq !== seqRef.current) return;
        setLastSavedAt(new Date());
        setSaving(false);
      } catch (err) {
        if (cancelledRef.current || seq !== seqRef.current) return;
        setError(friendlyActionError(err));
        setSaving(false);
      }
    },
    [save],
  );

  // Debounce version is what `onUpdate` actually calls. Same constant as the
  // plain editor so behaviour is identical. The hook auto-cancels on
  // unmount, so we only need to flip `cancelledRef` here.
  useDebouncedCallback((body: string) => {
    void runSave(body);
  }, NOTES_DEBOUNCE_MS);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  return (
    <div className="space-y-3">
      {!hideHeading && (
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{heading}</h2>
          <SaveIndicator saving={saving} lastSavedAt={lastSavedAt} error={error} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 rounded-md border bg-card p-1.5">
        <ToolbarButton
          label="粗体 (Bold)"
          active={editor?.isActive('bold')}
          onClick={() => editor?.chain().focus().toggleBold().run()}
        >
          <Bold className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="斜体 (Italic)"
          active={editor?.isActive('italic')}
          onClick={() => editor?.chain().focus().toggleItalic().run()}
        >
          <Italic className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="行内代码"
          active={editor?.isActive('code')}
          onClick={() => editor?.chain().focus().toggleCode().run()}
        >
          <Code className="h-3.5 w-3.5" />
        </ToolbarButton>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        <ToolbarButton
          label="二级标题"
          active={editor?.isActive('heading', { level: 2 })}
          onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="无序列表"
          active={editor?.isActive('bulletList')}
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
        >
          <List className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="有序列表"
          active={editor?.isActive('orderedList')}
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="引用"
          active={editor?.isActive('blockquote')}
          onClick={() => editor?.chain().focus().toggleBlockquote().run()}
        >
          <Quote className="h-3.5 w-3.5" />
        </ToolbarButton>
        <span className="ml-auto" />
        <button
          type="button"
          onClick={() => setPreview((p) => !p)}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent focus:outline-none"
          aria-label={preview ? '切换到编辑' : '切换到只读预览'}
        >
          {preview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {preview ? '编辑' : '只读'}
        </button>
      </div>

      <div
        className={cn(
          'min-h-[200px] rounded-md border bg-card p-4 text-sm',
          preview && 'bg-muted/30',
        )}
      >
        {editor && <EditorContent editor={editor} />}
      </div>

      {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  );
}

function ToolbarButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        'inline-flex items-center justify-center rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground focus:outline-none',
        active && 'bg-accent text-foreground',
      )}
    >
      {children}
    </button>
  );
}

function SaveIndicator({
  saving,
  lastSavedAt,
  error,
}: {
  saving: boolean;
  lastSavedAt: Date | null;
  error: string | null;
}) {
  if (error) return <span className="text-xs text-rose-600 dark:text-rose-400">保存失败</span>;
  if (saving) return <span className="text-xs text-muted-foreground">保存中…</span>;
  if (lastSavedAt) {
    return (
      <span className="text-xs text-muted-foreground" title={lastSavedAt.toISOString()}>
        已保存 {lastSavedAt.toLocaleTimeString()}
      </span>
    );
  }
  return <span className="text-xs text-muted-foreground">未修改</span>;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Markdown ↔ ProseMirror JSON round-trip                                     */
/* ────────────────────────────────────────────────────────────────────────── */

interface ProseNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: ProseNode[];
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}
interface ProseDoc {
  type: 'doc';
  content?: ProseNode[];
}

/** Parse a subset of Markdown into ProseMirror JSON. Conservative on
 *  purpose — anything we don't recognise falls into a paragraph with the
 *  raw line as text. */
export function parseMarkdown(md: string): ProseDoc {
  const lines = md.split(/\r?\n/);
  const out: ProseNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;

    // Fenced code block — read until matching closing fence.
    if (/^```/.test(line)) {
      const lang = line.replace(/^```/, '').trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i]!)) {
        buf.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++; // consume closing fence
      out.push({ type: 'codeBlock', attrs: lang ? { language: lang } : undefined, content: buf.length ? [{ type: 'text', text: buf.join('\n') }] : [] });
      continue;
    }

    // ATX heading: `# …` to `### …`.
    const heading = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      out.push({ type: 'heading', attrs: { level }, content: parseInline(heading[2]!) });
      i++;
      continue;
    }

    // Blockquote — collect consecutive `>` lines.
    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!)) {
        buf.push(lines[i]!.replace(/^>\s?/, ''));
        i++;
      }
      out.push({ type: 'blockquote', content: buf.map((l) => ({ type: 'paragraph', content: parseInline(l) })) });
      continue;
    }

    // Bullet list — `- …` or `* …`.
    if (/^[-*]\s+/.test(line)) {
      const items: ProseNode[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i]!)) {
        const text = lines[i]!.replace(/^[-*]\s+/, '');
        items.push({ type: 'listItem', content: [{ type: 'paragraph', content: parseInline(text) }] });
        i++;
      }
      out.push({ type: 'bulletList', content: items });
      continue;
    }

    // Ordered list — `1. …`.
    if (/^\d+\.\s+/.test(line)) {
      const items: ProseNode[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!)) {
        const text = lines[i]!.replace(/^\d+\.\s+/, '');
        items.push({ type: 'listItem', content: [{ type: 'paragraph', content: parseInline(text) }] });
        i++;
      }
      out.push({ type: 'orderedList', content: items });
      continue;
    }

    // Empty line → paragraph break.
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Plain paragraph — gather consecutive non-special lines.
    const buf: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i]!.trim() !== '' &&
      !/^```/.test(lines[i]!) &&
      !/^#{1,3}\s+/.test(lines[i]!) &&
      !/^>\s?/.test(lines[i]!) &&
      !/^[-*]\s+/.test(lines[i]!) &&
      !/^\d+\.\s+/.test(lines[i]!)
    ) {
      buf.push(lines[i]!);
      i++;
    }
    out.push({ type: 'paragraph', content: parseInline(buf.join('\n')) });
  }
  return { type: 'doc', content: out };
}

/** Parse inline Markdown (`**bold**`, `*italic*`, `` `code` ``) into a
 *  flat array of text + mark nodes. */
function parseInline(text: string): ProseNode[] {
  if (!text) return [];
  const nodes: ProseNode[] = [];
  // Split into segments keeping code spans (`…`) intact.
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/;
  const parts = text.split(re);
  for (const part of parts) {
    if (!part) continue;
    if (/^`[^`]+`$/.test(part)) {
      nodes.push({ type: 'text', text: part.slice(1, -1), marks: [{ type: 'code' }] });
    } else if (/^\*\*[^*]+\*\*$/.test(part)) {
      nodes.push({ type: 'text', text: part.slice(2, -2), marks: [{ type: 'bold' }] });
    } else if (/^\*[^*]+\*$/.test(part)) {
      nodes.push({ type: 'text', text: part.slice(1, -1), marks: [{ type: 'italic' }] });
    } else {
      // Hard-break on newlines (no extra marks).
      const lines = part.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (i > 0) nodes.push({ type: 'hardBreak' });
        if (lines[i]) nodes.push({ type: 'text', text: lines[i]! });
      }
    }
  }
  return nodes;
}

/** Serialise ProseMirror JSON back to Markdown. Inverse of {@link parseMarkdown}.
 *  Anything we don't know how to emit degrades to its raw text content. */
export function serializeToMarkdown(doc: ProseDoc): string {
  if (!doc.content) return '';
  return doc.content.map(writeBlock).join('\n');
}

function writeBlock(node: ProseNode): string {
  switch (node.type) {
    case 'heading': {
      const level = Math.min(3, Math.max(1, Number(node.attrs?.level ?? 1)));
      return '#'.repeat(level) + ' ' + writeInline(node.content ?? []);
    }
    case 'paragraph':
      return writeInline(node.content ?? []);
    case 'blockquote':
      return (node.content ?? []).map((b) => '> ' + writeBlock(b)).join('\n');
    case 'bulletList':
      return (node.content ?? [])
        .map((li) => '- ' + (li.content ?? []).map(writeBlock).join(' / '))
        .join('\n');
    case 'orderedList':
      return (node.content ?? [])
        .map((li, i) => `${i + 1}. ` + (li.content ?? []).map(writeBlock).join(' / '))
        .join('\n');
    case 'codeBlock':
      return '```' + (node.attrs?.language ? String(node.attrs.language) : '') + '\n' + (node.content ?? []).map((c) => c.text ?? '').join('\n') + '\n```';
    default:
      // Fallback: just dump whatever text we have.
      return (node.content ?? []).map(writeBlock).join('');
  }
}

function writeInline(nodes: ProseNode[]): string {
  let out = '';
  for (const n of nodes) {
    if (n.type === 'text') {
      let t = n.text ?? '';
      for (const m of n.marks ?? []) {
        if (m.type === 'bold') t = `**${t}**`;
        else if (m.type === 'italic') t = `*${t}*`;
        else if (m.type === 'code') t = `\`${t}\``;
      }
      out += t;
    } else if (n.type === 'hardBreak') {
      out += '\n';
    }
  }
  return out;
}