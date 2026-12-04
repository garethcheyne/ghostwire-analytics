import { describe, expect, it } from 'vitest';
import {
  emailifyReportHtml,
  normalizeReportHtml,
  reportHtmlToText,
  sanitizeReportHtml,
} from './rich-text';

describe('sanitizeReportHtml', () => {
  it('removes scripts, event handlers, frames and forms', () => {
    const html = sanitizeReportHtml(
      '<p onclick="x()">Hi<script>alert(1)</script></p><img src="https://x.test/a.png" onerror="alert(1)">' +
        '<iframe src="https://evil.test"></iframe><form><input></form><style>p{color:red}</style><object></object>',
    );
    expect(html).toBe('<p>Hi</p><img src="https://x.test/a.png" />');
  });

  it('refuses javascript:, data: and protocol-relative URLs', () => {
    const html = sanitizeReportHtml(
      '<a href="javascript:alert(1)">a</a><a href="JaVaScRiPt:alert(1)">b</a><a href="//evil.test">c</a>' +
        '<a href="data:text/html,x">d</a><img src="data:image/png;base64,AAA"><img src="http://x.test/a.png">',
    );
    expect(html).not.toMatch(/javascript|data:|evil|http:\/\/x/i);
    expect(html).not.toContain('<img');
  });

  it('keeps only colour, alignment and weight in styles', () => {
    const html = sanitizeReportHtml(
      '<p style="color:#e11d48;text-align:center;background:url(javascript:alert(1));position:fixed">x</p>' +
        '<span style="color: expression(alert(1)); font-weight: bold">y</span>',
    );
    expect(html).toBe(
      '<p style="color:#e11d48;text-align:center">x</p><span style="font-weight:bold">y</span>',
    );
  });

  it('keeps the formatting the editor makes, with safe links', () => {
    const html = sanitizeReportHtml(
      '<h2>Title</h2><h3>Sub</h3><p><strong>b</strong> <em>i</em> <u>u</u> <s>s</s></p>' +
        '<ul><li>one</li></ul><ol><li>two</li></ol><blockquote><p>q</p></blockquote><hr>' +
        '<p><a href="https://example.com" target="_self" rel="opener">link</a> <a href="mailto:a@b.co">mail</a></p>' +
        '<img src="https://example.com/i.png" alt="chart" width="900">',
    );
    expect(html).toContain('<h2>Title</h2><h3>Sub</h3>');
    expect(html).toContain('<strong>b</strong> <em>i</em> <u>u</u> <s>s</s>');
    expect(html).toContain('<ul><li>one</li></ul><ol><li>two</li></ol><blockquote><p>q</p></blockquote><hr />');
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">link</a>');
    expect(html).toContain('<a href="mailto:a@b.co" target="_blank" rel="noopener noreferrer">mail</a>');
    // Clamped to the email's content width.
    expect(html).toContain('<img src="https://example.com/i.png" alt="chart" width="536" />');
  });

  it('drops headings the editor does not offer but keeps their text', () => {
    expect(sanitizeReportHtml('<h1>Big</h1><div>Text</div>')).toBe('BigText');
  });
});

describe('normalizeReportHtml', () => {
  it('stores nothing for an empty editor', () => {
    expect(normalizeReportHtml('<p></p>')).toBeNull();
    expect(normalizeReportHtml('  ')).toBeNull();
    expect(normalizeReportHtml(null)).toBeNull();
    expect(normalizeReportHtml('<script>x</script>')).toBeNull();
  });

  it('keeps an image on its own', () => {
    expect(normalizeReportHtml('<p><img src="https://x.test/a.png"></p>')).toContain('<img');
  });
});

describe('reportHtmlToText', () => {
  it('derives readable text with links and list items', () => {
    const text = reportHtmlToText(
      '<h2>Highlights</h2><p>Visits are <strong>up</strong>.</p><ul><li>One</li><li>Two</li></ul>' +
        '<p><a href="https://example.com/x">the post</a></p><script>bad()</script>',
    );
    expect(text).toContain('Highlights');
    expect(text).toContain('Visits are up.');
    expect(text).toMatch(/\* One\n \* Two/);
    expect(text).toContain('the post <https://example.com/x>');
    expect(text).not.toContain('bad()');
  });
});

describe('emailifyReportHtml', () => {
  it('gives each element inline email styles, the owner styles last', () => {
    const html = emailifyReportHtml(
      '<p style="text-align:center">Hi <a href="https://example.com">there</a></p><h2>Head</h2><ul><li>x</li></ul>',
    );
    expect(html).toMatch(/<p style="margin:0 0 12px;[^"]*;text-align:center" class="gw-text">/);
    expect(html).toMatch(/<a href="https:\/\/example.com" target="_blank" rel="noopener noreferrer" style="color:#0369a1;text-decoration:underline" class="gw-link">/);
    expect(html).toMatch(/<h2 style="margin:20px 0 8px;/);
    expect(html).toMatch(/<li style="[^"]+" class="gw-text">x<\/li>/);
  });

  it('sanitizes again at render time', () => {
    const html = emailifyReportHtml('<p>ok</p><img src="x" onerror="alert(1)"><a href="javascript:x">y</a>');
    expect(html).not.toMatch(/onerror|javascript/);
    expect(html).toContain('>ok</p>');
  });

  it('is empty for an empty message', () => {
    expect(emailifyReportHtml('<p></p>')).toBe('');
  });
});
