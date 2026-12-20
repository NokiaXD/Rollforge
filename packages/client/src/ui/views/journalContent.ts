import DOMPurify from "dompurify";

const JOURNAL_ALLOWED_TAGS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "p",
  "br",
  "div",
  "span",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "code",
  "pre",
  "ul",
  "ol",
  "li",
  "blockquote",
  "a",
  "hr",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "img",
];

const JOURNAL_ALLOWED_ATTR = ["class", "href", "title", "target", "rel", "src", "alt"];

/**
 * Sanitizes journal HTML against XSS while preserving rich handout formatting
 * (headings, lists, quotes, tables, safe links and images).
 */
export function sanitizeJournalHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: JOURNAL_ALLOWED_TAGS,
    ALLOWED_ATTR: JOURNAL_ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|\/|#|data:image\/)/i,
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatInline(text: string): string {
  let out = escapeHtml(text);
  // Inline code first so markers inside backticks aren't transformed.
  out = out.replace(/`([^`]+)`/g, '<code class="rounded bg-black/40 px-1 py-0.5 font-mono text-[0.9em] text-sky-300">$1</code>');
  // Links [label](url)
  out = out.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer" class="text-accent underline hover:opacity-80">$1</a>',
  );
  // Bold **text**
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // Strikethrough ~~text~~
  out = out.replace(/~~([^~]+)~~/g, "<s>$1</s>");
  // Italic *text*
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return out;
}

const HAS_HTML_TAG = /<\/?(?:h[1-6]|p|br|div|span|b|strong|i|em|u|s|code|pre|ul|ol|li|blockquote|a|hr|table|thead|tbody|tr|th|td|img)\b[^>]*>/i;

/**
 * Converts lightweight Markdown to sanitized HTML. If the input already
 * contains HTML tags, it is passed straight through DOMPurify.
 */
export function renderJournalContent(raw: string): string {
  if (!raw || !raw.trim()) return "";
  if (HAS_HTML_TAG.test(raw)) {
    return sanitizeJournalHtml(raw);
  }

  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(?:---|\*\*\*|___)$/.test(trimmed)) {
      blocks.push('<hr class="my-3 border-white/10" />');
      i++;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const body = formatInline(headingMatch[2]!);
      const cls =
        level === 1
          ? "text-lg font-bold text-white mt-3 mb-1.5"
          : level === 2
            ? "text-base font-semibold text-white mt-3 mb-1"
            : level === 3
              ? "text-sm font-semibold text-white/95 mt-2 mb-1"
              : "text-xs font-semibold uppercase tracking-wide text-muted mt-2 mb-1";
      blocks.push(`<h${level} class="${cls}">${body}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith(">")) {
        quoteLines.push(formatInline(lines[i]!.trim().replace(/^>\s?/, "")));
        i++;
      }
      blocks.push(
        `<blockquote class="border-l-2 border-accent/60 pl-3 py-0.5 my-2 italic text-[#c9d1df]">${quoteLines.join("<br />")}</blockquote>`,
      );
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i]!.trim())) {
        items.push(`<li>${formatInline(lines[i]!.trim().replace(/^[-*]\s+/, ""))}</li>`);
        i++;
      }
      blocks.push(`<ul class="list-disc pl-5 my-2 space-y-0.5">${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
        items.push(`<li>${formatInline(lines[i]!.trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i++;
      }
      blocks.push(`<ol class="list-decimal pl-5 my-2 space-y-0.5">${items.join("")}</ol>`);
      continue;
    }

    // Paragraph (joins consecutive non-blank plain lines with <br />)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== "" &&
      !/^(#{1,4}\s+|>\s?|[-*]\s+|\d+\.\s+|---|\*\*\*|___)/.test(lines[i]!.trim())
    ) {
      paraLines.push(formatInline(lines[i]!));
      i++;
    }
    blocks.push(`<p class="my-1.5 leading-relaxed">${paraLines.join("<br />")}</p>`);
  }

  return sanitizeJournalHtml(blocks.join("\n"));
}
