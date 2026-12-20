import { describe, expect, it } from "vitest";
import { renderJournalContent } from "./journalContent";

describe("renderJournalContent", () => {
  it("returns empty string for blank input", () => {
    expect(renderJournalContent("")).toBe("");
    expect(renderJournalContent("   \n  ")).toBe("");
  });

  it("renders headings, bold, italic, lists and quotes from lightweight markdown", () => {
    const md = [
      "# Título",
      "Texto con **negrita** y *cursiva*.",
      "> Una cita",
      "- Uno",
      "- Dos",
    ].join("\n");
    const html = renderJournalContent(md);
    expect(html).toContain("<h1");
    expect(html).toContain("<strong>negrita</strong>");
    expect(html).toContain("<em>cursiva</em>");
    expect(html).toContain("<blockquote");
    expect(html).toContain("<ul");
    expect(html).toContain("<li>Uno</li>");
    expect(html).toContain("<li>Dos</li>");
  });

  it("preserves single line breaks inside paragraphs", () => {
    const html = renderJournalContent("Línea 1\nLínea 2");
    expect(html).toContain("Línea 1<br>Línea 2");
  });

  it("sanitizes dangerous HTML and scripts", () => {
    const dirty = '<p>Hola</p><script>alert(1)</script><img src="x" onerror="alert(2)">';
    const clean = renderJournalContent(dirty);
    expect(clean).toContain("<p>Hola</p>");
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("onerror");
  });

  it("renders safe markdown links", () => {
    const html = renderJournalContent("Visita [Rollforge](https://example.com)");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain("Rollforge");
  });
});
