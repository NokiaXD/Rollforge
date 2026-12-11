import { describe, expect, it } from "vitest";
import { sanitizeChatHtml } from "./sanitizeChatHtml";

describe("sanitizeChatHtml", () => {
  it("strips script tags and inline event handlers", () => {
    expect(sanitizeChatHtml('<script>alert("xss")</script>hello')).toBe("hello");
    expect(sanitizeChatHtml('<img src="x" onerror="alert(1)">')).toBe("");
    expect(sanitizeChatHtml('<div onclick="alert(1)">hi</div>')).toBe("<div>hi</div>");
  });

  it("strips javascript: URIs from links", () => {
    const out = sanitizeChatHtml('<a href="javascript:alert(1)">click</a>');
    expect(out).not.toContain("javascript:");
    expect(out).toBe("<a>click</a>");
  });

  it("preserves safe formatting tags and https links", () => {
    const safe =
      '<div class="card"><strong>Attack</strong>: <span>18</span> <a href="https://example.com">ref</a></div>';
    expect(sanitizeChatHtml(safe)).toBe(safe);
  });
});
