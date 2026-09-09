"use client";

/**
 * Lightweight WYSIWYG Markdown editor for the Blueprint (docs/14 §29, M4).
 *
 * A single contentEditable element renders the Markdown subset (bold, italic,
 * headings, lists, code, line breaks) with rich styling while the raw Markdown
 * text remains the source of truth held by the parent (`value`/`onChange`).
 * Because the visible DOM is only replaced when the *external* value changes,
 * native undo/redo (Ctrl+Z/Y) and copy/cut (Ctrl+C/X) keep working inside the
 * editor; toolbar formatting goes through `document.execCommand`, which also
 * participates in the native undo stack.
 *
 * Unknown Markdown (tables, fenced blocks, links, raw text) is rendered
 * verbatim (escaped) and serialized back unchanged, so editing never silently
 * rewrites content the editor does not understand.
 */

import * as React from "react";
import { cn } from "cn";

export type RichTextCommand = "bold" | "italic" | "heading1" | "heading2" | "list";

export interface MarkdownEditorHandle {
  format(command: RichTextCommand): void;
}

/** Escapes HTML then renders the supported Markdown subset into safe HTML. */
export function markdownToRichHtml(markdown: string): string {
  const escaped = markdown.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return escaped
    .split(/\n{2,}/)
    .map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return "";
      const lines = trimmed.split("\n");
      const isBullets = lines.length > 1 && lines.every((l) => /^(\s*[-*+]\s+|\d+\.\s+)/.test(l));
      if (isBullets) {
        const items = lines
          .map((l) => l.replace(/^\s*[-*+]\s+/, "").replace(/^\d+\.\s+/, ""))
          .map((l) => `<li>${renderInline(l)}</li>`)
          .join("");
        return `<ul>${items}</ul>`;
      }
      if (lines.length === 1) {
        const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
        if (heading) {
          const level = Math.min(heading[1].length, 6);
          return `<h${level}>${renderInline(heading[2])}</h${level}>`;
        }
      }
      return `<p>${lines.map(renderInline).join("<br>")}</p>`;
    })
    .join("");
}

function renderInline(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\b_(.+?)_\b/g, "<em>$1</em>")
    .replace(/(^|[^`])`([^`]+)`/g, "$1<code>$2</code>");
}

function inlineText(el: Element): string {
  let out = "";
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent ?? "";
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const n = node as HTMLElement;
    switch (n.tagName.toLowerCase()) {
      case "strong":
      case "b":
        out += `**${inlineText(n)}**`;
        break;
      case "em":
      case "i":
        out += `_${inlineText(n)}_`;
        break;
      case "code":
        out += `\`${inlineText(n)}\``;
        break;
      case "br":
        out += "\n";
        break;
      default:
        out += inlineText(n);
    }
  }
  return out;
}

/** Serializes one block-level element into its Markdown lines. */
function serializeBlock(el: HTMLElement): string[] {
  const tag = el.tagName.toLowerCase();
  const heading = /^h([1-6])$/.exec(tag);
  if (heading) {
    return [`${"#".repeat(Number(heading[1]))} ${inlineText(el)}`];
  }
  if (tag === "ul" || tag === "ol") {
    const items: string[] = [];
    for (const li of Array.from(el.children)) {
      if (li.tagName.toLowerCase() === "li") items.push(`- ${inlineText(li)}`);
    }
    return items;
  }
  return inlineText(el)
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .filter((l) => l.trim().length > 0);
}

/** Serializes the editor DOM back into the same Markdown subset. */
export function serializeRichToMarkdown(root: HTMLElement): string {
  const out: string[] = [];
  let prevWasBlock = false;
  const pushBlock = (lines: string[]) => {
    if (lines.length === 0) return;
    if (prevWasBlock) out.push("");
    out.push(...lines);
    prevWasBlock = true;
  };
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      for (const line of (child.textContent ?? "").split("\n")) {
        const text = line.replace(/^ +| +$/g, "");
        if (text) {
          if (prevWasBlock) out.push("");
          prevWasBlock = false;
          out.push(text);
        }
      }
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as HTMLElement;
    if (el.tagName.toLowerCase() === "br") continue;
    pushBlock(serializeBlock(el));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

export interface MarkdownEditorProps {
  value: string;
  onChange: (next: string) => void;
  className?: string;
  placeholder?: string;
  /** Increment to request the host re-sync its DOM from `value` (used when an
   *  external value must apply, e.g. a staged revision). The host is never
   *  re-rendered just because `value` changed while the user is editing: a
   *  mid-session re-render drops Chrome's redo entry (docs/14 §31). */
  syncRequest?: number;
}

type MarkdownEditorComponent = React.ForwardRefExoticComponent<
  MarkdownEditorProps & React.RefAttributes<MarkdownEditorHandle>
>;

const MarkdownEditorBase: MarkdownEditorComponent = React.forwardRef<
  MarkdownEditorHandle,
  MarkdownEditorProps
>(function MarkdownEditor(
    { value, onChange, className, placeholder = "Write the True North as plain text or Markdown…", syncRequest },
    ref,
  ) {
    const editorRef = React.useRef<HTMLDivElement>(null);
    const lastSynced = React.useRef<string | null>(null);
    // The visible HTML is rendered once on mount only; afterwards the DOM itself
    // is the editor state. Later external value changes are applied imperatively
    // so user typing never triggers a re-render that clobbers the native undo
    // stack or the caret.
    const initialHtml = React.useRef(markdownToRichHtml(value)).current;
    const pendingRef = React.useRef<number | null>(null);

    React.useEffect(() => {
      const el = editorRef.current;
      if (!el || value === lastSynced.current) return;
      el.innerHTML = markdownToRichHtml(value);
      lastSynced.current = value;
    }, [value, syncRequest]);

    // Propagating onChange synchronously during an input (including historyUndo/
    // redo inputs) makes React flush mid-edit. Deferring the flush to the next
    // animation frame lets the browser settle the editing stack first; the memo
    // comparison above then prevents the host from re-rendering mid-session, so
    // Ctrl+Z/Y keep working (docs/14 §31).
    React.useEffect(
      () => () => {
        if (pendingRef.current != null) cancelAnimationFrame(pendingRef.current);
      },
      [],
    );

    const format = React.useCallback(
      (command: RichTextCommand) => {
        const el = editorRef.current;
        if (!el) return;
        el.focus();
        switch (command) {
          case "bold":
            document.execCommand("bold", false);
            break;
          case "italic":
            document.execCommand("italic", false);
            break;
          case "heading1":
            document.execCommand("formatBlock", false, "h1");
            break;
          case "heading2":
            document.execCommand("formatBlock", false, "h2");
            break;
          case "list":
            document.execCommand("insertUnorderedList", false);
            break;
        }
        const md = serializeRichToMarkdown(el);
        lastSynced.current = md;
        onChange(md);
      },
      [onChange],
    );

    React.useImperativeHandle(ref, () => ({ format }));

    return (
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        data-testid="blueprint-editor"
        data-placeholder={placeholder}
        onInput={() => {
          const el = editorRef.current;
          if (!el) return;
          if (pendingRef.current != null) cancelAnimationFrame(pendingRef.current);
          pendingRef.current = requestAnimationFrame(() => {
            pendingRef.current = null;
            const md = serializeRichToMarkdown(el);
            lastSynced.current = md;
            onChange(md);
          });
        }}
        className={cn(
          "markdown-body min-h-72 overflow-y-auto rounded-lg border border-border bg-background/50 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "empty:before:text-muted-foreground empty:before:content-[attr(data-placeholder)]",
          className,
        )}
        dangerouslySetInnerHTML={{ __html: initialHtml }}
      />
    );
  });

export const MarkdownEditor: MarkdownEditorComponent = React.memo(
  MarkdownEditorBase,
  // Re-render only when the DOM needs re-syncing from the external value
  // (a syncRequest bump). Editing inputs change `value` but never re-render the
  // host: a mid-session re-render — even a commit that changes nothing in the
  // DOM — drops Chrome's redo entry, so native Ctrl+Z/Y stop working. The
  // parent still re-renders around the editor (Lock button, segments) because
  // this element is skipped here (docs/14 §31).
  (prev, next) => (prev.syncRequest ?? 0) === (next.syncRequest ?? 0),
) as MarkdownEditorComponent;