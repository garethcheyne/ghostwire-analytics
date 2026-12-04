/*
 * The email that carries a scheduled traffic report: branded like the PDF (the terminal-black
 * header, the cyan→purple rule, the Ghostwire mark), with the site owner's own message as the
 * body and the headline figures under it.
 *
 * Email-safe on purpose: nested tables 600px wide, inline styles only, system fonts, no script,
 * no external CSS or web fonts. The light card is the baseline, because Gmail on the web and
 * Outlook for Windows never apply a dark stylesheet, and the apps that recolour emails in dark mode
 * (Gmail, Outlook) handle a light design predictably. Clients that honour `color-scheme` and
 * `prefers-color-scheme` (Apple Mail, iOS Mail, Outlook.com and Outlook for Mac) get a proper dark
 * card in the app's own dark tokens (theme.ts). The header is dark in both, with plain
 * `bgcolor` (no background-image tricks), so a client that inverts colours inverts the text with it.
 *
 * Pure functions: everything they need comes in as arguments, so tests can check them directly.
 */
import { escapeHtml } from '@/lib/notify';
import type { HeadlineFigure } from './headline';
import { emailifyReportHtml, reportHtmlToText } from './rich-text';
import { COLOR, TERMINAL } from './theme';

/** The `cid:` of the inline logo attachment. */
export const EMAIL_LOGO_CID = 'ghostwire-logo';

/** The small logo sent inline with each email (public/logo-email.png, 96×96, ~3 KB). */
export const EMAIL_LOGO_FILE = 'logo-email.png';

export type ReportFrequency = 'weekly' | 'monthly';

export interface ReportEmailInput {
  siteName: string;
  frequency: ReportFrequency | string;
  /** e.g. "23 November – 29 November 2026". */
  period: string;
  figures: HeadlineFigure[];
  /** The site owner's rich-text message (stored HTML); sanitized again here. */
  html?: string | null;
  /** The website's dashboard, when the app knows its public address. */
  dashboardUrl?: string;
  /** `cid:…`, an https URL or a data: URI. Without one the header shows a text wordmark only. */
  logoSrc?: string;
  /** The attached PDF's file name. */
  attachmentName?: string;
}

/** Light palette (inline) and dark palette (prefers-color-scheme), from theme.ts. */
const LIGHT = {
  page: '#eef2f6',
  card: '#ffffff',
  border: '#e2e8f0',
  tile: '#f8fafc',
  text: '#0f172a',
  muted: '#64748b',
  // State colours darkened from theme.ts's positive/negative to read on white.
  up: '#15803d',
  down: '#be123c',
  button: '#0369a1',
};

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Courier New',monospace";

/** "… for Shop." without doubling a full stop the name already ends with ("Shop Co."). */
const sentenceEnd = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

const kindLabel = (frequency: string) => (frequency === 'monthly' ? 'Monthly' : 'Weekly');

/** The subject line: site and period, so a list of them in an inbox reads as a series. */
export function reportEmailSubject(siteName: string, period: string) {
  return `${siteName} traffic report: ${period}`;
}

/** The figures the email shows: the four with a change (average visit time has none). */
export function emailFigures(figures: HeadlineFigure[]) {
  return figures.filter(figure => figure.key !== 'visitTime').slice(0, 4);
}

/** "+12%", "−8%", "level" or "new", and whether that's good news. */
export function changeLabel(figure: HeadlineFigure) {
  if (figure.change === null || figure.change === undefined) {
    return figure.direction === 'flat' ? { text: 'no comparison', tone: 'flat' as const } : null;
  }
  if (figure.change === 0) return { text: 'level', tone: 'flat' as const };
  const sign = figure.change > 0 ? '+' : '−';
  return {
    text: `${sign}${Math.abs(figure.change)}%`,
    arrow: figure.change > 0 ? '▲' : '▼',
    tone: figure.direction === 'up' ? ('up' as const) : ('down' as const),
  };
}

const DARK_CSS = `
:root { color-scheme: light dark; supported-color-schemes: light dark; }
@media (prefers-color-scheme: dark) {
  .gw-bg { background-color: ${COLOR.page} !important; }
  .gw-card { background-color: ${COLOR.card} !important; border-color: ${COLOR.border} !important; }
  .gw-tile { background-color: ${COLOR.page} !important; border-color: ${COLOR.border} !important; }
  .gw-text, .gw-text li { color: #e2e8f0 !important; }
  .gw-heading, .gw-value { color: ${COLOR.text} !important; }
  .gw-muted { color: ${COLOR.textSecondary} !important; }
  .gw-link { color: #38bdf8 !important; }
  .gw-rule { border-top-color: ${COLOR.borderStrong} !important; }
  .gw-up { color: ${COLOR.positive} !important; }
  .gw-down { color: ${COLOR.negative} !important; }
}
@media only screen and (max-width: 620px) {
  .gw-container { width: 100% !important; }
  .gw-pad { padding-left: 20px !important; padding-right: 20px !important; }
  .gw-tile-cell { display: inline-block !important; width: 50% !important; box-sizing: border-box; }
  .gw-site { font-size: 24px !important; }
}`;

function header(input: ReportEmailInput) {
  const logo = input.logoSrc
    ? `<td width="44" valign="middle" style="padding:0 12px 0 0"><img src="${escapeHtml(input.logoSrc)}" width="40" height="40" alt="Ghostwire" style="display:block;width:40px;height:40px;border:0;outline:none"></td>`
    : '';

  return `<tr><td bgcolor="${TERMINAL.page}" class="gw-pad" style="background-color:${TERMINAL.page};border-radius:12px 12px 0 0;padding:28px 32px 26px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${logo}<td valign="middle">
<div style="font-family:${FONT};font-size:15px;font-weight:700;letter-spacing:3px;color:#ffffff">GHOSTWIRE</div>
<div style="font-family:${MONO};font-size:10px;letter-spacing:2px;color:${TERMINAL.ok};padding-top:2px">ANALYTICS</div>
</td></tr></table>
<div style="font-family:${MONO};font-size:11px;letter-spacing:2.5px;color:${TERMINAL.prompt};padding-top:28px">${kindLabel(input.frequency).toUpperCase()} TRAFFIC REPORT</div>
<h1 class="gw-site" style="margin:8px 0 0;font-family:${FONT};font-size:28px;line-height:1.2;font-weight:700;color:#ffffff">${escapeHtml(input.siteName)}</h1>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0 12px"><tr><td width="120" height="3" bgcolor="${COLOR.gradientFrom}" style="width:120px;height:3px;font-size:0;line-height:0;background-color:${COLOR.gradientFrom};background-image:linear-gradient(90deg,${COLOR.gradientFrom},${COLOR.gradientTo});border-radius:2px">&nbsp;</td></tr></table>
<div style="font-family:${MONO};font-size:13px;color:${COLOR.textSecondary}">${escapeHtml(input.period)}</div>
</td></tr>`;
}

function figureCell(figure: HeadlineFigure, width: string) {
  const change = changeLabel(figure);
  const toneColor = !change || change.tone === 'flat' ? LIGHT.muted : change.tone === 'up' ? LIGHT.up : LIGHT.down;
  const toneClass = !change || change.tone === 'flat' ? 'gw-muted' : `gw-${change.tone}`;
  const changeHtml = change
    ? `<div class="${toneClass}" style="font-family:${FONT};font-size:12px;font-weight:600;color:${toneColor};padding-top:4px">${'arrow' in change ? `${change.arrow}&nbsp;` : ''}${escapeHtml(change.text)}</div>`
    : '';

  return `<td class="gw-tile-cell" width="${width}" valign="top" style="padding:4px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="gw-tile" bgcolor="${LIGHT.tile}" style="background-color:${LIGHT.tile};border:1px solid ${LIGHT.border};border-radius:8px;padding:12px 14px">
<div class="gw-muted" style="font-family:${FONT};font-size:11px;letter-spacing:0.5px;text-transform:uppercase;color:${LIGHT.muted}">${escapeHtml(figure.label)}</div>
<div class="gw-value" style="font-family:${FONT};font-size:22px;font-weight:700;line-height:1.25;color:${LIGHT.text};padding-top:4px">${escapeHtml(figure.value)}</div>
${changeHtml}
</td></tr></table></td>`;
}

function figuresBlock(figures: HeadlineFigure[]) {
  const shown = emailFigures(figures);
  if (!shown.length) return '';
  const width = `${Math.floor(100 / shown.length)}%`;
  return `<div class="gw-muted" style="font-family:${MONO};font-size:11px;letter-spacing:2px;color:${LIGHT.muted};padding:0 0 6px 4px">AT A GLANCE</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${shown.map(f => figureCell(f, width)).join('')}</tr></table>
<div class="gw-muted" style="font-family:${FONT};font-size:12px;color:${LIGHT.muted};padding:8px 4px 0">Changes are on the previous period of the same length.</div>`;
}

function button(url: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0"><tr><td bgcolor="${LIGHT.button}" style="background-color:${LIGHT.button};border-radius:6px">
<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:6px">Open dashboard</a>
</td></tr></table>`;
}

/** The hidden line inbox lists show after the subject. */
export function reportEmailPreheader(input: Pick<ReportEmailInput, 'figures' | 'siteName' | 'period'>) {
  const figures = emailFigures(input.figures)
    .slice(0, 2)
    .map(f => {
      const change = changeLabel(f);
      return `${f.label} ${f.value}${change && 'arrow' in change ? ` (${change.text})` : ''}`;
    });
  return [...figures, `${input.siteName}, ${input.period}`].join(' · ');
}

/** The email's HTML part. */
export function renderReportEmailHtml(input: ReportEmailInput) {
  const message = input.html ? emailifyReportHtml(input.html) : '';
  const subject = reportEmailSubject(input.siteName, input.period);

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<meta name="x-apple-disable-message-reformatting">
<title>${escapeHtml(subject)}</title>
<style>${DARK_CSS}</style>
</head>
<body class="gw-bg" style="margin:0;padding:0;background-color:${LIGHT.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(reportEmailPreheader(input))}</div>
<table role="presentation" class="gw-bg" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${LIGHT.page}" style="background-color:${LIGHT.page}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" class="gw-container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px">
${header(input)}
<tr><td class="gw-card gw-pad" bgcolor="${LIGHT.card}" style="background-color:${LIGHT.card};border-left:1px solid ${LIGHT.border};border-right:1px solid ${LIGHT.border};padding:28px 32px;font-family:${FONT};font-size:15px;line-height:1.6;color:#1e293b">
${message ? `<div class="gw-text" style="padding:0 0 16px">${message}</div>` : ''}
${figuresBlock(input.figures)}
${input.dashboardUrl ? button(input.dashboardUrl) : ''}
</td></tr>
<tr><td class="gw-card gw-pad" bgcolor="${LIGHT.tile}" style="background-color:${LIGHT.tile};border:1px solid ${LIGHT.border};border-radius:0 0 12px 12px;padding:18px 32px">
<p class="gw-muted" style="margin:0 0 6px;font-family:${FONT};font-size:12px;line-height:1.5;color:${LIGHT.muted}">The full report is attached as a PDF${input.attachmentName ? ` (${escapeHtml(input.attachmentName)})` : ''}.</p>
<p class="gw-muted" style="margin:0 0 6px;font-family:${FONT};font-size:12px;line-height:1.5;color:${LIGHT.muted}">You're receiving this because you're on the scheduled report list for ${escapeHtml(sentenceEnd(input.siteName))}</p>
<p class="gw-muted" style="margin:0;font-family:${MONO};font-size:11px;letter-spacing:1px;color:${LIGHT.muted}">Generated by Ghostwire Analytics</p>
</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}

/** The plain-text part: the same facts, for clients that don't show HTML. */
export function renderReportEmailText(input: ReportEmailInput) {
  const message = input.html ? reportHtmlToText(input.html) : '';
  const figures = emailFigures(input.figures).map(figure => {
    const change = changeLabel(figure);
    return `${`${figure.label}:`.padEnd(14)}${figure.value}${change ? ` (${change.text.replace('−', '-')})` : ''}`;
  });

  return [
    `${kindLabel(input.frequency)} traffic report`,
    input.siteName,
    input.period,
    '',
    ...(message ? [message, ''] : []),
    ...(figures.length
      ? [...figures, 'Changes are on the previous period of the same length.', '']
      : []),
    ...(input.dashboardUrl ? [`Open dashboard: ${input.dashboardUrl}`, ''] : []),
    `The full report is attached as a PDF${input.attachmentName ? ` (${input.attachmentName})` : ''}.`,
    `You're receiving this because you're on the scheduled report list for ${sentenceEnd(input.siteName)}`,
    'Generated by Ghostwire Analytics',
  ].join('\n');
}

/** Subject, HTML and text together. */
export function buildReportEmail(input: ReportEmailInput) {
  return {
    subject: reportEmailSubject(input.siteName, input.period),
    html: renderReportEmailHtml(input),
    text: renderReportEmailText(input),
  };
}
