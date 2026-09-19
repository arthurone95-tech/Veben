"use client";

/**
 * Lightweight WYSIWYG Markdown editor for the Blueprint (docs/14 §29, M4).
 *
 * A single contentEditable element renders the Markdown subset (bold, italic,
 * headings, lists, code, line breaks) with rich styling while the raw Markdown
 * text remains the source of truth held by the parent (`value`/`onChange`).
 *
 * Each source line becomes its own top-level DOM block (a `<div>` for plain
 * text, an `<h1>`-`<h6>` for a heading line, an `<li>` inside a `<ul>` for a
 * run of bullet lines) instead of grouping a whole paragraph's lines into one
 * `<p>` with internal `<br>`s. This matters for the toolbar: block-level
 * browser commands like `formatBlock` ("H1"/"H2") and `insertUnorderedList`
 * always apply to the *entire* nearest block ancestor of the selection, not
 * just the highlighted text. With one line per block, that "entire block" is
 * exactly the line the caret is in — so choosing H1 while a few words are
 * selected turns that one line into a heading instead of swallowing every
 * line in the surrounding paragraph. It also matches Chrome's native
 * behavior for a plain contentEditable (Enter creates a new sibling block),
 * so native undo/redo (Ctrl+Z/Y), copy/cut, and caret-follows-scroll while
 * typing at the bottom all keep working without extra plumbing.
 *
 * Because the visible DOM is only replaced when the *external* value changes
 * (see the sync effect below), toolbar formatting via `document.execCommand`
 * mutates the live DOM directly and participates in the native undo stack.
 *
 * Unknown Markdown (tables, fenced blocks, links, raw text) is rendered
 * verbatim (escaped) and serialized back unchanged, so editing never silently
 * rewrites content the editor does not understand.
 */

import * as React from "react";
import { Maximize2Icon } from "lucide-react";
import { cn } from "cn";
import {
  useAutoHideScrollbar,
  scrollbarThumbClass,
  scrollbarThumbStyle,
} from "@/hooks/use-auto-hide-scrollbar";

export type RichTextCommand = "bold" | "italic" | "heading1" | "heading2" | "list";

export interface MarkdownEditorHandle {
  format(command: RichTextCommand): void;
}

const BULLET_RE = /^\s*[-*+]\s+/;
const NUMBERED_RE = /^\s*\d+\.\s+/;
const HEADING_RE = /^(#{1,6})\s+(.*)$/;

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderInline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\b_(.+?)_\b/g, "<em>$1</em>")
    .replace(/(^|[^`])`([^`]+)`/g, "$1<code>$2</code>");
}

/**
 * Converts Markdown into one block element per line. Consecutive bullet /
 * numbered lines are grouped into a single `<ul>`; everything else (including
 * blank lines, which become an empty `<div><br></div>`) is one line = one
 * block. Empty input renders as literally nothing, so the surface's
 * `:empty` placeholder CSS still applies.
 */
export function markdownToRichHtml(markdown: string): string {
  if (!markdown.trim()) return "";
  const lines = markdown.split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length, 6);
      out.push(`<h${level}>${renderInline(heading[2]) || "<br>"}</h${level}>`);
      i++;
      continue;
    }
    if (BULLET_RE.test(line) || NUMBERED_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length && (BULLET_RE.test(lines[i]) || NUMBERED_RE.test(lines[i]))) {
        const text = lines[i].replace(BULLET_RE, "").replace(NUMBERED_RE, "");
        items.push(`<li>${renderInline(text) || "<br>"}</li>`);
        i++;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }
    out.push(`<div>${renderInline(line) || "<br>"}</div>`);
    i++;
  }
  return out.join("");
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
        // Line breaks are expressed at the block level (one line = one
        // element) now, so a <br> inside a line contributes nothing here.
        break;
      default:
        out += inlineText(n);
    }
  }
  return out;
}

/** Serializes one top-level block element into its single Markdown line. */
function serializeLine(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase();
  const heading = /^h([1-6])$/.exec(tag);
  if (heading) {
    const text = inlineText(el).trim();
    return `${"#".repeat(Number(heading[1]))}${text ? ` ${text}` : ""}`;
  }
  return inlineText(el);
}

/** Serializes the editor DOM back into the same Markdown subset. */
export function serializeRichToMarkdown(root: HTMLElement): string {
  const lines: string[] = [];
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      // Stray text directly under the root can appear mid-edit, before the
      // browser has wrapped it in a block element. Treat it as its own line
      // rather than dropping it.
      const text = (child.textContent ?? "").trim();
      if (text) lines.push(text);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "ul" || tag === "ol") {
      for (const li of Array.from(el.children)) {
        if (li.tagName.toLowerCase() === "li") lines.push(`- ${inlineText(li)}`);
      }
      continue;
    }
    if (tag === "br") {
      lines.push("");
      continue;
    }
    lines.push(serializeLine(el));
  }
  return lines.join("\n");
}

export interface MarkdownEditorProps {
  value: string;
  onChange: (next: string) => void;
  className?: string;
  placeholder?: string;
  /** Requested when the user clicks the expand affordance; the host routes to
   *  the dedicated full-screen editor page. */
  onExpand?: () => void;
  /** Increment to request the host re-sync its DOM from `value` (used when an
   *  external value must apply, e.g. a staged revision). The host is never
   *  re-rendered just because `value` changed while the user is editing: a
   *  mid-session re-render drops Chrome's redo entry (docs/14 §31). */
  syncRequest?: number;
}

type MarkdownEditorComponent = React.ForwardRefExoticComponent<
  MarkdownEditorProps & React.RefAttributes<MarkdownEditorHandle>
>;

interface EditableSurfaceHandle {
  getEl: () => HTMLDivElement | null;
  /** Lets an external mutation (toolbar formatting) tell this surface "the DOM
   *  already reflects this markdown", so the sync effect below doesn't turn
   *  right around and re-stamp innerHTML from it (which would drop the native
   *  undo entry the mutation just created — docs/14 §31). */
  markSynced: (next: string) => void;
}

/**
 * One contentEditable surface: renders `value` once on mount, then leaves the
 * DOM as the source of truth while the user types (only re-synced when an
 * *external* value shows up). Content is written to the DOM imperatively in a
 * layout effect rather than via React's `dangerouslySetInnerHTML` prop, so an
 * unrelated re-render of this component (e.g. the scrollbar's own `scrolling`
 * state toggling) can never cause React to re-stamp — and so discard —
 * in-progress edits; the effect only runs when `value`/`syncRequest` actually
 * change. Also owns the "only show a scrollbar while actively scrolling" behavior.
 */
const EditableSurface = React.forwardRef<
  EditableSurfaceHandle,
  {
    value: string;
    onChange: (next: string) => void;
    syncRequest?: number;
    placeholder: string;
    className?: string;
    testId: string;
  }
>(function EditableSurface(
  { value, onChange, syncRequest, placeholder, className, testId },
  forwardedRef,
) {
  const elRef = React.useRef<HTMLDivElement>(null);
  const lastSynced = React.useRef<string | null>(null);
  const pendingRef = React.useRef<number | null>(null);
  const { scrolling, onScroll } = useAutoHideScrollbar();

  React.useImperativeHandle(forwardedRef, () => ({
    getEl: () => elRef.current,
    markSynced: (next: string) => {
      lastSynced.current = next;
    },
  }));

  React.useLayoutEffect(() => {
    const el = elRef.current;
    if (!el || value === lastSynced.current) return;
    el.innerHTML = markdownToRichHtml(value);
    lastSynced.current = value;
  }, [value, syncRequest]);

  React.useEffect(
    () => () => {
      if (pendingRef.current != null) cancelAnimationFrame(pendingRef.current);
    },
    [],
  );

  return (
    <div
      ref={elRef}
      contentEditable
      role="textbox"
      aria-multiline="true"
      aria-label="Blueprint content"
      suppressContentEditableWarning
      data-testid={testId}
      data-placeholder={placeholder}
      // Force Chrome/Safari/Firefox to agree on one-line-per-block (<div>)
      // instead of some browsers defaulting to <p> or a bare <br>, so Enter
      // always creates a new sibling block matching how markdownToRichHtml /
      // serializeRichToMarkdown above model a line.
      onFocus={() => document.execCommand("defaultParagraphSeparator", false, "div")}
      onInput={() => {
        const el = elRef.current;
        if (!el) return;
        if (pendingRef.current != null) cancelAnimationFrame(pendingRef.current);
        pendingRef.current = requestAnimationFrame(() => {
          pendingRef.current = null;
          const md = serializeRichToMarkdown(el);
          lastSynced.current = md;
          onChange(md);
        });
      }}
      onScroll={onScroll}
      className={cn(
        "markdown-body overflow-y-auto rounded-lg border border-border bg-background/50 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "empty:before:text-muted-foreground empty:before:content-[attr(data-placeholder)]",
        scrollbarThumbClass(scrolling),
        className,
      )}
      style={scrollbarThumbStyle(scrolling)}
    />
  );
});

const MarkdownEditorBase: MarkdownEditorComponent = React.forwardRef<
  MarkdownEditorHandle,
  MarkdownEditorProps
>(function MarkdownEditor(
    { value, onChange, className, placeholder = "Write the True North as plain text or Markdown…", syncRequest, onExpand },
    ref,
  ) {
    const compactRef = React.useRef<EditableSurfaceHandle>(null);

    const format = React.useCallback(
      (command: RichTextCommand) => {
        const surface = compactRef.current;
        const el = surface?.getEl();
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
        surface?.markSynced(md);
        onChange(md);
      },
      [onChange],
    );

    React.useImperativeHandle(ref, () => ({ format }));

    return (
      <div className="relative">
        <EditableSurface
          ref={compactRef}
          value={value}
          onChange={onChange}
          syncRequest={syncRequest}
          placeholder={placeholder}
          testId="blueprint-editor"
          className={cn("h-72 pr-8", className)}
        />
        {onExpand ? (
          <button
            type="button"
            onClick={onExpand}
            title="Expand editor"
            aria-label="Expand editor"
            className="absolute bottom-2 right-2 inline-flex size-6 items-center justify-center rounded-md border border-border bg-background/80 text-muted-foreground shadow-sm backdrop-blur transition-colors hover:bg-background hover:text-foreground"
          >
            <Maximize2Icon className="size-3.5" />
          </button>
        ) : null}
      </div>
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