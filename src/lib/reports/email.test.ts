import { describe, expect, it } from 'vitest';
import { buildReportEmail, changeLabel, emailFigures, type ReportEmailInput } from './email';
import { headlineFigures } from './headline';
import type { TrafficReportData } from './traffic-data';

const data = {
  visitors: 1234,
  views: 5678,
  visits: 1500,
  bounceRate: 0.42,
  visitTime: 83,
  previous: { visitors: 1100, views: 6000, visits: 1500, bounceRate: 0.5 },
} as TrafficReportData;

const base: ReportEmailInput = {
  siteName: 'Shop',
  frequency: 'weekly',
  period: '23 November – 29 November 2026',
  figures: headlineFigures(data),
  attachmentName: 'shop-traffic-2026-11-23.pdf',
};

describe('report email', () => {
  it('shows the figures with their changes, coloured by whether they are good news', () => {
    const { html, text, subject } = buildReportEmail(base);
    expect(subject).toBe('Shop traffic report: 23 November – 29 November 2026');

    expect(html).toContain('1,234');
    expect(html).toContain('5,678');
    expect(html).toContain('42%');
    // Visitors up 12% (good), views down 5% (bad), visits level, bounce down 16% (good).
    expect(html).toMatch(/class="gw-up"[^>]*>▲&nbsp;\+12%/);
    expect(html).toMatch(/class="gw-down"[^>]*>▼&nbsp;−5%/);
    expect(html).toMatch(/class="gw-up"[^>]*>▼&nbsp;−16%/);
    expect(html).toContain('>level</div>');

    expect(text).toContain('Weekly traffic report\nShop\n23 November – 29 November 2026');
    expect(text).toContain('Visitors:     1,234 (+12%)');
    expect(text).toContain('Page views:   5,678 (-5%)');
    expect(text).toContain('Visits:       1,500 (level)');
    expect(text).toContain('The full report is attached as a PDF (shop-traffic-2026-11-23.pdf).');
    expect(text).toContain("You're receiving this because you're on the scheduled report list for Shop.");
  });

  it('escapes the site name, period and attachment name', () => {
    const { html, subject } = buildReportEmail({
      ...base,
      siteName: '<img src=x onerror=alert(1)> & "Co"',
      period: '<b>p</b>',
      attachmentName: '<x>.pdf',
    });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;Co&quot;');
    expect(html).toContain('&lt;b&gt;p&lt;/b&gt;');
    expect(html).toContain('(&lt;x&gt;.pdf)');
    // The subject is a header, not HTML: left as typed.
    expect(subject).toContain('<img src=x');
  });

  it('includes the site message, sanitized, before the figures', () => {
    const { html, text } = buildReportEmail({
      ...base,
      html: '<h2>Highlights</h2><p>We launched <strong>the sale</strong>.</p><ul><li>One</li></ul>' +
        '<p><a href="https://example.com/sale">Read more</a></p><script>alert(1)</script><img src="x" onerror="alert(2)">',
    });
    expect(html).not.toMatch(/<script|onerror|alert\(/);
    expect(html.indexOf('Highlights')).toBeLessThan(html.indexOf('AT A GLANCE'));
    expect(html).toContain('<strong style="font-weight:700">the sale</strong>');
    expect(html).toContain('href="https://example.com/sale"');
    expect(text.indexOf('Highlights')).toBeLessThan(text.indexOf('Visitors:'));
    expect(text).toContain('We launched the sale.');
    expect(text).toContain('Read more <https://example.com/sale>');
  });

  it('leaves the message out when there is none', () => {
    const { html, text } = buildReportEmail({ ...base, html: '<p></p>' });
    expect(html).not.toContain('padding:0 0 16px');
    expect(text).toContain('23 November – 29 November 2026\n\nVisitors:');
  });

  it('has an Open dashboard button only when there is a link', () => {
    const withLink = buildReportEmail({ ...base, dashboardUrl: 'https://gw.example.com/websites/w1?a=1&b=2' });
    expect(withLink.html).toContain('href="https://gw.example.com/websites/w1?a=1&amp;b=2"');
    expect(withLink.html).toContain('Open dashboard');
    expect(withLink.text).toContain('Open dashboard: https://gw.example.com/websites/w1?a=1&b=2');

    const without = buildReportEmail(base);
    expect(without.html).not.toContain('Open dashboard');
    expect(without.text).not.toContain('Open dashboard');
  });

  it('shows the logo when given one, else the wordmark alone', () => {
    expect(buildReportEmail({ ...base, logoSrc: 'cid:ghostwire-logo' }).html).toContain(
      '<img src="cid:ghostwire-logo" width="40" height="40" alt="Ghostwire"',
    );
    const plain = buildReportEmail(base).html;
    expect(plain).not.toContain('<img');
    expect(plain).toContain('GHOSTWIRE');
  });

  it('says monthly for monthly schedules', () => {
    expect(buildReportEmail({ ...base, frequency: 'monthly' }).html).toContain('MONTHLY TRAFFIC REPORT');
  });

  it('is self-contained: no scripts, external stylesheets or web fonts', () => {
    const { html } = buildReportEmail({ ...base, dashboardUrl: 'https://gw.example.com' });
    expect(html).not.toMatch(/<script|<link|@import|@font-face/i);
    expect(html).toContain('width="600"');
  });
});

describe('figures', () => {
  it('shows four figures with changes and leaves out average visit time', () => {
    expect(emailFigures(headlineFigures(data)).map(f => f.label)).toEqual([
      'Visitors',
      'Page views',
      'Visits',
      'Bounce rate',
    ]);
  });

  it('labels a period with nothing before it', () => {
    const figures = headlineFigures({
      ...data,
      previous: { visitors: 0, views: 0, visits: 0, bounceRate: 0 },
    });
    expect(changeLabel(figures[0])).toEqual({ text: 'no comparison', tone: 'flat' });
    const empty = headlineFigures({
      ...data,
      visitors: 0,
      previous: { visitors: 0, views: 0, visits: 0, bounceRate: 0 },
    });
    expect(changeLabel(empty[0])).toBeNull();
  });
});
