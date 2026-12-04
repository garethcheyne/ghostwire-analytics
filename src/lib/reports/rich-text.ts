/*
 * The owner's rich-text message for a website's report emails (`website.report_email_html`).
 *
 * Written in a WYSIWYG editor, so it arrives as HTML that anyone who can manage the site can
 * shape however they like (the editor's "Source" view included). It is sanitized with a strict
 * allowlist when saved AND again whenever it is rendered, so a row written some other way (an old
 * version, a direct database edit) can't put script, frames or tracking into an email or the
 * preview. Then `emailifyReportHtml` gives every element explicit inline styles, because mail
 * clients ignore or strip most CSS and each has its own defaults for margins and sizes.
 */
import { convert } from 'html-to-text';
import sanitizeHtml from 'sanitize-html';

/** Most characters of HTML kept for one site (the database column's size). */
export const MAX_REPORT_HTML = 20_000;

/** The widest an image may be inside the email's content column. */
const MAX_IMAGE_WIDTH = 536;

const ALLOWED_TAGS = [
  'p',
  'br',
  'h2',
  'h3',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'ul',
  'ol',
  'li',
  'blockquote',
  'a',
  'hr',
  'span',
  'img',
];

/** Elements whose `style` may carry the editor's colour, alignment and weight. */
const STYLED = ['p', 'h2', 'h3', 'li', 'blockquote', 'span', 'strong', 'b', 'em', 'i', 'u', 's'];

const COLOR_VALUE = [
  /^#[0-9a-f]{3,8}$/i,
  /^rgba?\(\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/i,
];

const SANITIZE: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: {
    ...Object.fromEntries(STYLED.map(tag => [tag, ['style']])),
    a: ['href', 'target', 'rel'],
    img: ['src', 'alt', 'width'],
  },
  allowedStyles: {
    '*': {
      color: COLOR_VALUE,
      'text-align': [/^(left|right|center|justify)$/],
      'font-weight': [/^(normal|bold|[1-9]00)$/],
    },
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['https'] },
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  allowProtocolRelative: false,
  // Unknown tags go but their text stays; script, style, textarea and the like go with their content.
  disallowedTagsMode: 'discard',
  transformTags: {
    // Links open in a new tab and pass nothing about the email to the site they open.
    a: (tagName, attribs) => ({
      tagName,
      attribs: {
        ...(attribs.href && { href: attribs.href }),
        target: '_blank',
        rel: 'noopener noreferrer',
      },
    }),
    img: (tagName, attribs) => {
      const width = Number.parseInt(attribs.width ?? '', 10);
      const { width: _width, ...rest } = attribs;
      return {
        tagName,
        attribs: {
          ...rest,
          ...(width > 0 && { width: String(Math.min(width, MAX_IMAGE_WIDTH)) }),
        },
      };
    },
  },
  // An image whose source was refused (not https) would only be a broken box.
  exclusiveFilter: frame => frame.tag === 'img' && !frame.attribs.src,
};

/** The owner's HTML with everything outside the allowlist removed. */
export function sanitizeReportHtml(html: string) {
  return sanitizeHtml(html, SANITIZE).trim();
}

/** Plain text from the HTML: for the email's text part and for checking it says anything. */
export function reportHtmlToText(html: string, { wordwrap = 78 }: { wordwrap?: number | false } = {}) {
  return convert(sanitizeReportHtml(html), {
    wordwrap,
    selectors: [
      { selector: 'a', options: { hideLinkHrefIfSameAsText: true, linkBrackets: ['<', '>'] } },
      { selector: 'h2', options: { uppercase: false } },
      { selector: 'h3', options: { uppercase: false } },
      { selector: 'img', format: 'skip' },
      { selector: 'hr', options: { length: 20 } },
    ],
  }).trim();
}

/**
 * The HTML to store: sanitized, or null when it says nothing (an editor left empty still sends
 * `<p></p>`).
 */
export function normalizeReportHtml(html: string | null | undefined) {
  if (!html) return null;
  const clean = sanitizeReportHtml(html);
  if (!clean) return null;
  if (!reportHtmlToText(clean) && !/<img\b/i.test(clean)) return null;
  return clean;
}

/** Inline styles per element, in the email's light palette (the dark variant is in email.ts). */
const EMAIL_STYLES: Record<string, { style: string; className?: string }> = {
  p: { style: 'margin:0 0 12px;font-size:15px;line-height:1.6;color:#1e293b', className: 'gw-text' },
  h2: {
    style: 'margin:20px 0 8px;font-size:20px;line-height:1.3;font-weight:700;color:#0f172a',
    className: 'gw-heading',
  },
  h3: {
    style: 'margin:16px 0 6px;font-size:17px;line-height:1.35;font-weight:700;color:#0f172a',
    className: 'gw-heading',
  },
  ul: { style: 'margin:0 0 12px;padding:0 0 0 24px', className: 'gw-text' },
  ol: { style: 'margin:0 0 12px;padding:0 0 0 24px', className: 'gw-text' },
  li: { style: 'margin:0 0 4px;font-size:15px;line-height:1.6;color:#1e293b', className: 'gw-text' },
  blockquote: {
    style: 'margin:0 0 12px;padding:4px 0 4px 14px;border-left:3px solid #0ea5e9;color:#475569',
    className: 'gw-muted',
  },
  a: { style: 'color:#0369a1;text-decoration:underline', className: 'gw-link' },
  hr: { style: 'border:0;border-top:1px solid #e2e8f0;height:0;margin:20px 0', className: 'gw-rule' },
  img: { style: 'max-width:100%;height:auto;border:0;outline:none' },
  strong: { style: 'font-weight:700' },
  b: { style: 'font-weight:700' },
};

/**
 * The owner's HTML ready to drop into the email: sanitized again, then every element given
 * explicit inline styles. The owner's own styles (colour, alignment) come after ours so they win.
 */
export function emailifyReportHtml(html: string) {
  const clean = normalizeReportHtml(html);
  if (!clean) return '';

  return sanitizeHtml(clean, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      '*': ['style', 'class'],
      a: ['href', 'target', 'rel', 'style', 'class'],
      img: ['src', 'alt', 'width', 'style'],
    },
    // Already sanitized above: this pass only adds our fixed styles and classes.
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['https'] },
    allowProtocolRelative: false,
    parseStyleAttributes: false,
    transformTags: Object.fromEntries(
      Object.entries(EMAIL_STYLES).map(([tag, { style, className }]) => [
        tag,
        (tagName: string, attribs: sanitizeHtml.Attributes) => ({
          tagName,
          attribs: {
            ...attribs,
            style: attribs.style ? `${style};${attribs.style}` : style,
            ...(className && { class: className }),
          },
        }),
      ]),
    ),
  });
}
