/*
 * Scheduled PDF reports: per website, the traffic report (lib/reports) for the last week
 * (Monday to Sunday, sent on Mondays) or the last calendar month (sent on the 1st), emailed as an
 * attachment to any addresses, at a chosen hour in a chosen time zone.
 *
 * Checked every 10 minutes from instrumentation. Each schedule remembers the start of the last
 * period it sent (`last_period_start`) and is claimed with one conditional UPDATE before sending,
 * so several app containers, or a restart mid-run, never send a period twice. After downtime only
 * the latest finished period is sent (once), never one email per missed period. A new schedule,
 * or one switched back on, starts with the next period rather than sending the last one at once.
 */
import { z } from 'zod';
import { log } from '@/lib/logger';
import { appUrl, isEmailConfigured, sendEmail } from '@/lib/notify';
import type { ReportEmailInput } from '@/lib/reports/email';
import { MAX_REPORT_HTML } from '@/lib/reports/rich-text';
import type { TrafficReportData } from '@/lib/reports/traffic-data';
import prisma from '@/lib/prisma';
import { sqlTimezone } from '@/lib/sql-safe';

export const SCHEDULE_FREQUENCIES = ['weekly', 'monthly'] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

export const MAX_RECIPIENTS = 20;
export const MAX_SCHEDULES_PER_WEBSITE = 10;

const CHECK_EVERY_MS = 10 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 90 * 1000;

export interface ScheduleTiming {
  frequency: string;
  /** Local hour, 0–23. */
  hour: number;
  timeZone: string;
}

export interface ReportPeriod {
  /** When this period's report is due: the Monday or the 1st at the send hour, local time. */
  dueAt: Date;
  /** Local midnight at the start of the period. */
  start: Date;
  /** Local midnight at the end of the period (exclusive). */
  end: Date;
}

/** An IANA zone that Intl and the SQL layer both accept. */
export function isValidTimeZone(timeZone: string) {
  try {
    if (sqlTimezone(timeZone) !== timeZone && timeZone.toLowerCase() !== 'utc') return false;
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0);
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** The wall-clock date and time at an instant in a zone. */
export function zonedParts(instant: number, timeZone: string) {
  const parts = Object.fromEntries(
    formatter(timeZone)
      .formatToParts(new Date(instant))
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, Number(part.value)]),
  );
  return {
    year: parts.year,
    month: parts.month - 1,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

/** The zone's offset from UTC at an instant, in ms (positive east of Greenwich). */
function offsetAt(instant: number, timeZone: string) {
  const p = zonedParts(instant, timeZone);
  const wall = Date.UTC(p.year, p.month, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(instant / 1000) * 1000;
}

/**
 * The instant a wall-clock time happens in a zone. Day and month may overflow (day 0 is the last
 * day of the month before). A time skipped by a daylight-saving change resolves to just after it.
 */
export function zonedTime(year: number, month: number, day: number, hour: number, timeZone: string) {
  const wall = Date.UTC(year, month, day, hour);
  const first = wall - offsetAt(wall, timeZone);
  const second = wall - offsetAt(first, timeZone);
  return new Date(Math.max(first, second));
}

/** The latest period whose send time has passed, with that send time. */
export function latestDuePeriod(timing: ScheduleTiming, now = new Date()): ReportPeriod {
  const { hour, timeZone } = timing;
  const local = zonedParts(now.getTime(), timeZone);

  if (timing.frequency === 'monthly') {
    let month = local.month;
    let dueAt = zonedTime(local.year, month, 1, hour, timeZone);
    if (dueAt > now) {
      month -= 1;
      dueAt = zonedTime(local.year, month, 1, hour, timeZone);
    }
    return {
      dueAt,
      start: zonedTime(local.year, month - 1, 1, 0, timeZone),
      end: zonedTime(local.year, month, 1, 0, timeZone),
    };
  }

  // Weekly: this week's Monday (local), or last week's when its send time hasn't come yet.
  const weekday = new Date(Date.UTC(local.year, local.month, local.day)).getUTCDay();
  let monday = local.day - ((weekday + 6) % 7);
  let dueAt = zonedTime(local.year, local.month, monday, hour, timeZone);
  if (dueAt > now) {
    monday -= 7;
    dueAt = zonedTime(local.year, local.month, monday, hour, timeZone);
  }
  return {
    dueAt,
    start: zonedTime(local.year, local.month, monday - 7, 0, timeZone),
    end: zonedTime(local.year, local.month, monday, 0, timeZone),
  };
}

export interface DueCheck extends ScheduleTiming {
  enabled: boolean;
  lastPeriodStart: Date | null;
  createdAt?: Date | null;
}

/** The period to send now, or null when nothing is due. */
export function duePeriod(schedule: DueCheck, now = new Date()): ReportPeriod | null {
  if (!schedule.enabled) return null;
  const period = latestDuePeriod(schedule, now);

  if (schedule.lastPeriodStart) {
    return schedule.lastPeriodStart < period.start ? period : null;
  }
  // Not normally reached (the period is set on creation); never send for a time before it existed.
  return !schedule.createdAt || schedule.createdAt <= period.dueAt ? period : null;
}

/**
 * The `last_period_start` to store when a schedule is created, switched on, or moved to another
 * frequency or zone: the period already due counts as done, so the first email is the next one.
 * It never moves backwards, so an edit can't cause a period to be sent again.
 */
export function baselinePeriodStart(timing: ScheduleTiming, current: Date | null, now = new Date()) {
  const start = latestDuePeriod(timing, now).start;
  return current && current > start ? current : start;
}

/** Trimmed, lower-cased, de-duplicated recipient addresses. */
export function normalizeRecipients(emails: string[]) {
  return [...new Set(emails.map(email => email.trim().toLowerCase()).filter(Boolean))];
}

/** What the settings page sends when creating or changing a schedule. */
export const scheduleInputSchema = z.object({
  frequency: z.enum(SCHEDULE_FREQUENCIES),
  hour: z.number().int().min(0).max(23),
  timeZone: z.string().max(64).refine(isValidTimeZone, { message: 'Choose a valid time zone.' }),
  recipients: z
    .array(z.string().trim().toLowerCase().pipe(z.email({ message: 'Enter valid email addresses.' })))
    .min(1, { message: 'Add at least one email address.' })
    .max(MAX_RECIPIENTS, { message: `At most ${MAX_RECIPIENTS} email addresses.` })
    .transform(normalizeRecipients),
  enabled: z.boolean().default(true),
});

export type ScheduleInput = z.infer<typeof scheduleInputSchema>;

/** A schedule as the API returns it. */
export function serializeSchedule(schedule: {
  id: string;
  frequency: string;
  hour: number;
  timeZone: string;
  recipients: string[];
  enabled: boolean;
  lastSentAt: Date | null;
  lastError: string | null;
  lastPeriodStart: Date | null;
  createdAt?: Date | null;
}, now = new Date()) {
  let nextSendAt: Date | null = null;
  let due = false;
  if (schedule.enabled) {
    try {
      // The latest due period if it hasn't gone yet (the next check sends it), else the one after.
      const period = duePeriod(schedule, now);
      due = !!period;
      nextSendAt = period ? period.dueAt : nextDueAt(schedule, now);
    } catch {
      nextSendAt = null;
    }
  }
  return {
    id: schedule.id,
    frequency: schedule.frequency,
    hour: schedule.hour,
    timeZone: schedule.timeZone,
    recipients: schedule.recipients,
    enabled: schedule.enabled,
    lastSentAt: schedule.lastSentAt,
    lastError: schedule.lastError,
    nextSendAt,
    due,
  };
}

/** When the next period after the latest due one will be sent. */
export function nextDueAt(timing: ScheduleTiming, now = new Date()) {
  const { dueAt } = latestDuePeriod(timing, now);
  const local = zonedParts(dueAt.getTime(), timing.timeZone);
  return timing.frequency === 'monthly'
    ? zonedTime(local.year, local.month + 1, 1, timing.hour, timing.timeZone)
    : zonedTime(local.year, local.month, local.day + 7, timing.hour, timing.timeZone);
}

const dayFormat = (date: Date, timeZone: string, withYear: boolean) =>
  date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(withYear && { year: 'numeric' }),
    timeZone,
  });

/** e.g. "1 September – 30 September 2026", in the schedule's zone. */
export function periodLabel(start: Date, endInclusive: Date, timeZone = 'UTC') {
  const sameYear =
    zonedParts(start.getTime(), timeZone).year === zonedParts(endInclusive.getTime(), timeZone).year;
  return `${dayFormat(start, timeZone, !sameYear)} – ${dayFormat(endInclusive, timeZone, true)}`;
}

/** The local date at the start of the period, for file names. */
function localDate(date: Date, timeZone: string) {
  const p = zonedParts(date.getTime(), timeZone);
  return `${p.year}-${String(p.month + 1).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * The figures for a website and period (local midnights in the zone), loaded once and shared by
 * the PDF and the email.
 */
export async function loadScheduledReport(
  website: { id: string; name: string },
  period: Pick<ReportPeriod, 'start' | 'end'>,
  timeZone: string,
) {
  const [{ getQueryFilters }, { loadTrafficReportData, reportFilename }] = await Promise.all([
    import('@/lib/request'),
    import('@/lib/reports/render'),
  ]);
  const endInclusive = new Date(period.end.getTime() - 1);
  const filters = await getQueryFilters(
    {
      startAt: String(period.start.getTime()),
      endAt: String(endInclusive.getTime()),
      timezone: timeZone,
      unit: 'day',
    },
    website.id,
  );

  return {
    data: await loadTrafficReportData(website.id, filters),
    label: periodLabel(period.start, endInclusive, timeZone),
    filename: reportFilename(website.name, localDate(period.start, timeZone)),
  };
}

/** Renders the traffic report PDF for a website and period, with the figures behind it. */
export async function renderScheduledReport(
  website: { id: string; name: string },
  period: Pick<ReportPeriod, 'start' | 'end'>,
  timeZone: string,
) {
  const report = await loadScheduledReport(website, period, timeZone);
  const { renderTrafficReportPdfFromData } = await import('@/lib/reports/render');
  const pdf = await renderTrafficReportPdfFromData(website, report.data, report.label);
  return { ...report, pdf };
}

/** What every report email is built from, apart from the logo. */
export async function reportEmailInput(
  website: { id: string; name: string; reportEmailHtml?: string | null },
  report: { data: TrafficReportData; label: string; filename: string },
  frequency: string,
): Promise<ReportEmailInput> {
  const { headlineFigures } = await import('@/lib/reports/headline');
  return {
    siteName: website.name,
    frequency,
    period: report.label,
    figures: headlineFigures(report.data),
    html: website.reportEmailHtml ?? null,
    dashboardUrl: appUrl(`/websites/${website.id}`),
    attachmentName: report.filename,
  };
}

export interface ScheduleRow extends DueCheck {
  id: string;
  websiteId: string;
  recipients: string[];
}

/** Builds and emails one schedule's report for a period. */
export async function sendScheduledReport(
  schedule: Pick<ScheduleRow, 'websiteId' | 'recipients' | 'frequency' | 'timeZone'>,
  period: Pick<ReportPeriod, 'start' | 'end'>,
) {
  const website = await prisma.client.website.findUnique({
    where: { id: schedule.websiteId },
    select: { id: true, name: true, deletedAt: true, reportEmailHtml: true },
  });
  if (!website || website.deletedAt) throw new Error('The website no longer exists.');
  if (!schedule.recipients.length) throw new Error('The schedule has no recipients.');

  const report = await renderScheduledReport(website, period, schedule.timeZone);
  const [{ buildReportEmail, EMAIL_LOGO_CID, EMAIL_LOGO_FILE }, { ghostwireEmailLogo }] =
    await Promise.all([import('@/lib/reports/email'), import('@/lib/reports/brand')]);

  // The logo travels inline with the email (Resend and SMTP both support cid: images), so it
  // shows without the client fetching anything; failing that, the wordmark stands alone.
  const logo = ghostwireEmailLogo();
  const input = await reportEmailInput(website, report, schedule.frequency);
  const email = buildReportEmail({ ...input, ...(logo && { logoSrc: `cid:${EMAIL_LOGO_CID}` }) });

  await sendEmail(schedule.recipients, email.subject, {
    text: email.text,
    html: email.html,
    attachments: [
      { filename: report.filename, content: report.pdf },
      ...(logo
        ? [{ filename: EMAIL_LOGO_FILE, content: logo, contentId: EMAIL_LOGO_CID, contentType: 'image/png' }]
        : []),
    ],
  });
}

/** What the settings page sends to save a site's email message. */
export const reportMessageSchema = z.object({
  html: z.string().max(MAX_REPORT_HTML, { message: 'The message is too long.' }).nullable(),
});

/**
 * Claims a period for a schedule: a single conditional UPDATE, so of several containers (or a
 * second run) exactly one gets `true` and sends it.
 */
export async function claimSchedule(id: string, periodStart: Date) {
  const { count } = await prisma.client.websiteReportSchedule.updateMany({
    where: {
      id,
      enabled: true,
      OR: [{ lastPeriodStart: null }, { lastPeriodStart: { lt: periodStart } }],
    },
    data: { lastPeriodStart: periodStart },
  });
  return count === 1;
}

/** Records how a send went, for the settings page. */
export async function recordSendResult(id: string, error: unknown, now = new Date()) {
  const message = error ? (error instanceof Error ? error.message : String(error)).slice(0, 500) : null;
  await prisma.client.websiteReportSchedule.updateMany({
    where: { id },
    data: message ? { lastError: message } : { lastSentAt: now, lastError: null },
  });
}

/** Sends every report that's due. */
export async function runReportSchedules(now = new Date()) {
  if (!(await isEmailConfigured())) return { sent: 0, failed: 0 };

  const schedules = await prisma.client.websiteReportSchedule.findMany({
    where: { enabled: true, website: { deletedAt: null } },
  });
  let sent = 0;
  let failed = 0;

  for (const schedule of schedules) {
    let period: ReportPeriod | null;
    try {
      period = duePeriod(schedule, now);
    } catch (error) {
      // A zone the runtime no longer knows: report it rather than stopping the others.
      log.error('report_schedule.invalid', { scheduleId: schedule.id, error });
      continue;
    }
    if (!period || !(await claimSchedule(schedule.id, period.start))) continue;

    try {
      await sendScheduledReport(schedule, period);
      await recordSendResult(schedule.id, null, now);
      sent++;
      log.info('report_schedule.sent', {
        scheduleId: schedule.id,
        websiteId: schedule.websiteId,
        frequency: schedule.frequency,
        recipients: schedule.recipients.length,
        periodStart: period.start.toISOString(),
      });
    } catch (error) {
      failed++;
      // Not retried: the period stays claimed so a slow or ambiguous failure can't send twice.
      log.error('report_schedule.failed', {
        scheduleId: schedule.id,
        websiteId: schedule.websiteId,
        error,
      });
      await recordSendResult(schedule.id, error, now).catch(() => {});
    }
  }

  return { sent, failed };
}

const STARTED = Symbol.for('ghostwire.reportSchedules.started');

export function startReportScheduleRunner() {
  const store = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (store[STARTED]) return;
  store[STARTED] = true;

  const run = async () => {
    try {
      await runReportSchedules();
    } catch (error) {
      log.error('report_schedule.run_failed', { error });
    }
  };

  setTimeout(() => {
    void run();
    setInterval(run, CHECK_EVERY_MS).unref?.();
  }, FIRST_RUN_DELAY_MS).unref?.();
}
