import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MarkdownEditor,
  markdownToRichHtml,
  serializeRichToMarkdown,
} from "@/components/blueprint/markdown-editor";

describe("markdownToRichHtml", () => {
  it("renders headings, bold, italic, code and lists as rich HTML", () => {
    const html = markdownToRichHtml(
      "# Title\n\n**bold** and _italic_ and `code`\n\n- one\n- two\n\n## Sub",
    );
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<h2>Sub</h2>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<ul><li>one</li><li>two</li></ul>");
  });

  it("escapes raw HTML so nothing can be injected", () => {
    const html = markdownToRichHtml("x <script>alert(1)</script> & <b>y</b>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("serializeRichToMarkdown", () => {
  function fromHtml(html: string): HTMLElement {
    const el = document.createElement("div");
    el.innerHTML = html;
    return el;
  }

  it("round-trips the supported Markdown subset", () => {
    const cases = [
      "# Title",
      "## Sub",
      "plain text",
      "**bold** and _italic_",
      "- a\n- b",
      "# Title\n\n**bold** and _italic_\n\n- one\n- two\n\n## Sub",
      "First paragraph.\n\nSecond paragraph.",
    ];
    for (const md of cases) {
      expect(serializeRichToMarkdown(fromHtml(markdownToRichHtml(md)))).toBe(md);
    }
  });

  it("keeps unknown Markdown (tables, fences) verbatim", () => {
    const md = "| a | b |\n|---|---|";
    expect(serializeRichToMarkdown(fromHtml(markdownToRichHtml(md)))).toBe(md);
  });
});

describe("MarkdownEditor", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the value as formatted rich text", () => {
    const onChange = vi.fn();
    const v = "# H\n\n**bold**";
    const { getByTestId } = render(<MarkdownEditor value={v} onChange={onChange} />);
    const el = getByTestId("blueprint-editor");
    expect(el.getAttribute("contenteditable")).toBe("true");
    expect(el.querySelector("h1")?.textContent).toBe("H");
    expect(el.querySelector("strong")?.textContent).toBe("bold");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("propagates edits to onChange on the next animation frame", () => {
    const onChange = vi.fn();
    let rafCb: FrameRequestCallback | undefined;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCb = cb;
      return 7;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const { getByTestId } = render(<MarkdownEditor value="original" onChange={onChange} />);
    const el = getByTestId("blueprint-editor");
    el.textContent = "edited content";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    expect(onChange).not.toHaveBeenCalled();
    rafCb?.(0);
    expect(onChange).toHaveBeenCalledWith("edited content");
  });
});