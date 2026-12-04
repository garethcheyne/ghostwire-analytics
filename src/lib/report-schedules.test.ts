import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows: any[] = [];
const client = {
  websiteReportSchedule: {
    findMany: vi.fn(async () => rows.map(row => ({ ...row }))),
    // Mirrors the conditional UPDATE: only rows still matching the WHERE are changed.
    updateMany: vi.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const row of rows) {
        if (row.id !== where.id) continue;
        if (where.enabled !== undefined && row.enabled !== where.enabled) continue;
        if (
          where.OR &&
          !(row.lastPeriodStart === null || row.lastPeriodStart < where.OR[1].lastPeriodStart.lt)
        )
          continue;
        Object.assign(row, data);
        count++;
      }
      return { count };
    }),
  },
  website: {
    findUnique: vi.fn(async () => ({
      id: 'w1',
      name: 'Shop',
      deletedAt: null,
      reportEmailHtml: '<h2>Big week</h2><p>Sales <strong>up</strong>.</p><script>alert(1)</script>',
    })),
  },
};

const sendEmail = vi.fn(async (..._args: any[]) => {});
const isEmailConfigured = vi.fn(async () => true);

vi.mock('@/lib/prisma', () => ({ default: { client } }));
vi.mock('@/lib/logger', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/notify', () => ({
  appUrl: (path = '') => `https://gw.example.com${path}`,
  escapeHtml: (value: string) =>
    value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!),
  isEmailConfigured,
  sendEmail,
}));
vi.mock('@/lib/request', () => ({
  getQueryFilters: vi.fn(async (params: any) => ({
    startDate: new Date(+params.startAt),
    endDate: new Date(+params.endAt),
    timezone: params.timezone,
    unit: 'day',
  })),
}));
const reportData = {
  visitors: 1200,
  views: 3400,
  visits: 1500,
  bounceRate: 0.4,
  visitTime: 95,
  previous: { visitors: 1000, views: 3400, visits: 1600, bounceRate: 0.5 },
};
const loadTrafficReportData = vi.fn(async (..._args: any[]) => reportData);
const renderTrafficReportPdfFromData = vi.fn(async (..._args: any[]) => Buffer.from('%PDF'));
vi.mock('@/lib/reports/brand', () => ({ ghostwireEmailLogo: () => Buffer.from('png') }));
vi.mock('@/lib/reports/render', () => ({
  loadTrafficReportData,
  renderTrafficReportPdfFromData,
  reportFilename: (name: string, day: string) => `${name.toLowerCase()}-traffic-${day}.pdf`,
}));

const {
  baselinePeriodStart,
  claimSchedule,
  duePeriod,
  isValidTimeZone,
  latestDuePeriod,
  nextDueAt,
  periodLabel,
  runReportSchedules,
  scheduleInputSchema,
  zonedTime,
} = await import('./report-schedules');

const iso = (period: { dueAt: Date; start: Date; end: Date }) => ({
  dueAt: period.dueAt.toISOString(),
  start: period.start.toISOString(),
  end: period.end.toISOString(),
});

const at = (value: string) => new Date(value);

beforeEach(() => {
  rows.length = 0;
  vi.clearAllMocks();
});

describe('report periods', () => {
  it('weekly in UTC: the previous Monday to Sunday, due Monday at the hour', () => {
    expect(
      iso(latestDuePeriod({ frequency: 'weekly', hour: 7, timeZone: 'UTC' }, at('2026-11-30T08:00:00Z'))),
    ).toEqual({
      dueAt: '2026-11-30T07:00:00.000Z',
      start: '2026-11-23T00:00:00.000Z',
      end: '2026-11-30T00:00:00.000Z',
    });
  });

  it('before the send hour on Monday, the week before is still the latest due', () => {
    expect(
      iso(latestDuePeriod({ frequency: 'weekly', hour: 7, timeZone: 'UTC' }, at('2026-11-30T06:59:00Z'))),
    ).toEqual({
      dueAt: '2026-11-23T07:00:00.000Z',
      start: '2026-11-16T00:00:00.000Z',
      end: '2026-11-23T00:00:00.000Z',
    });
  });

  it('weekly in Pacific/Auckland uses local midnights and the local Monday', () => {
    // Monday 30 Nov 07:00 NZDT is Sunday 18:00 UTC.
    expect(
      iso(
        latestDuePeriod(
          { frequency: 'weekly', hour: 7, timeZone: 'Pacific/Auckland' },
          at('2026-11-29T18:30:00Z'),
        ),
      ),
    ).toEqual({
      dueAt: '2026-11-29T18:00:00.000Z',
      start: '2026-11-22T11:00:00.000Z',
      end: '2026-11-29T11:00:00.000Z',
    });
  });

  it('a week spanning the end of daylight saving is 169 hours (America/New_York)', () => {
    const period = latestDuePeriod(
      { frequency: 'weekly', hour: 7, timeZone: 'America/New_York' },
      at('2026-11-02T13:00:00Z'),
    );
    expect(iso(period)).toEqual({
      dueAt: '2026-11-02T12:00:00.000Z',
      start: '2026-10-26T04:00:00.000Z',
      end: '2026-11-02T05:00:00.000Z',
    });
    expect((period.end.getTime() - period.start.getTime()) / 3_600_000).toBe(169);
  });

  it('a week spanning the start of summer time is 167 hours (Europe/London)', () => {
    const period = latestDuePeriod(
      { frequency: 'weekly', hour: 7, timeZone: 'Europe/London' },
      at('2027-03-29T06:00:00Z'),
    );
    expect(iso(period)).toEqual({
      dueAt: '2027-03-29T06:00:00.000Z',
      start: '2027-03-22T00:00:00.000Z',
      end: '2027-03-28T23:00:00.000Z',
    });
  });

  it('monthly: the previous calendar month, due on the 1st (across a year end)', () => {
    expect(
      iso(latestDuePeriod({ frequency: 'monthly', hour: 7, timeZone: 'UTC' }, at('2027-01-01T07:00:00Z'))),
    ).toEqual({
      dueAt: '2027-01-01T07:00:00.000Z',
      start: '2026-12-01T00:00:00.000Z',
      end: '2027-01-01T00:00:00.000Z',
    });
    // Mid-month: still last month's report (due on the 1st).
    expect(
      iso(latestDuePeriod({ frequency: 'monthly', hour: 7, timeZone: 'UTC' }, at('2027-01-15T12:00:00Z'))).start,
    ).toBe('2026-12-01T00:00:00.000Z');
  });

  it('monthly in Pacific/Auckland', () => {
    expect(
      iso(
        latestDuePeriod(
          { frequency: 'monthly', hour: 9, timeZone: 'Pacific/Auckland' },
          at('2026-11-30T21:00:00Z'),
        ),
      ),
    ).toEqual({
      dueAt: '2026-11-30T20:00:00.000Z',
      start: '2026-10-31T11:00:00.000Z',
      end: '2026-11-30T11:00:00.000Z',
    });
  });

  it('resolves wall-clock times in a zone', () => {
    expect(zonedTime(2026, 10, 30, 7, 'Pacific/Auckland').toISOString()).toBe('2026-11-29T18:00:00.000Z');
    // Day 0 is the last day of the month before.
    expect(zonedTime(2026, 11, 0, 0, 'UTC').toISOString()).toBe('2026-11-30T00:00:00.000Z');
  });

  it('labels the period in the zone', () => {
    expect(periodLabel(at('2026-11-22T11:00:00Z'), at('2026-11-29T10:59:59.999Z'), 'Pacific/Auckland')).toBe(
      '23 November – 29 November 2026',
    );
    expect(periodLabel(at('2026-12-28T00:00:00Z'), at('2027-01-03T23:59:59Z'), 'UTC')).toBe(
      '28 December 2026 – 3 January 2027',
    );
  });

  it('gives the next send time', () => {
    const timing = { frequency: 'weekly', hour: 7, timeZone: 'UTC' };
    expect(nextDueAt(timing, at('2026-12-02T10:00:00Z')).toISOString()).toBe('2026-12-07T07:00:00.000Z');
    expect(
      nextDueAt({ ...timing, frequency: 'monthly' }, at('2026-12-02T10:00:00Z')).toISOString(),
    ).toBe('2027-01-01T07:00:00.000Z');
  });
});

describe('due schedules', () => {
  const weekly = { frequency: 'weekly', hour: 7, timeZone: 'UTC', enabled: true };

  it('is due once a new period has started and not been sent', () => {
    const lastPeriodStart = at('2026-11-16T00:00:00Z');
    expect(duePeriod({ ...weekly, lastPeriodStart }, at('2026-11-30T06:00:00Z'))).toBeNull();
    expect(duePeriod({ ...weekly, lastPeriodStart }, at('2026-11-30T07:05:00Z'))?.start.toISOString()).toBe(
      '2026-11-23T00:00:00.000Z',
    );
    expect(
      duePeriod({ ...weekly, lastPeriodStart: at('2026-11-23T00:00:00Z') }, at('2026-11-30T09:00:00Z')),
    ).toBeNull();
  });

  it('catches up a missed send once, with the latest period only', () => {
    // Last sent for 2–8 November; the app was down until Thursday 3 December.
    const lastPeriodStart = at('2026-11-02T00:00:00Z');
    const due = duePeriod({ ...weekly, lastPeriodStart }, at('2026-12-03T10:00:00Z'));
    expect(due?.start.toISOString()).toBe('2026-11-23T00:00:00.000Z');
    // Once claimed, nothing more until next Monday.
    expect(duePeriod({ ...weekly, lastPeriodStart: due!.start }, at('2026-12-03T10:10:00Z'))).toBeNull();
  });

  it('is never due while paused', () => {
    expect(duePeriod({ ...weekly, enabled: false, lastPeriodStart: null }, at('2026-11-30T08:00:00Z'))).toBeNull();
  });

  it('a new schedule starts with the next period, not the one already due', () => {
    const now = at('2026-12-02T10:00:00Z'); // Wednesday
    const lastPeriodStart = baselinePeriodStart(weekly, null, now);
    expect(lastPeriodStart.toISOString()).toBe('2026-11-23T00:00:00.000Z');
    expect(duePeriod({ ...weekly, lastPeriodStart }, now)).toBeNull();
    expect(duePeriod({ ...weekly, lastPeriodStart }, at('2026-12-07T07:00:00Z'))?.start.toISOString()).toBe(
      '2026-11-30T00:00:00.000Z',
    );
  });

  it('a schedule created on Monday before the send hour still sends that day', () => {
    const lastPeriodStart = baselinePeriodStart(weekly, null, at('2026-11-30T05:00:00Z'));
    expect(duePeriod({ ...weekly, lastPeriodStart }, at('2026-11-30T07:00:00Z'))).not.toBeNull();
  });

  it('the baseline never moves backwards', () => {
    const later = at('2026-11-30T00:00:00Z');
    expect(baselinePeriodStart(weekly, later, at('2026-11-30T06:00:00Z'))).toBe(later);
  });
});

describe('sending', () => {
  const schedule = (overrides: Record<string, unknown> = {}) => ({
    id: 's1',
    websiteId: 'w1',
    frequency: 'weekly',
    hour: 7,
    timeZone: 'UTC',
    recipients: ['client@example.com', 'boss@example.com'],
    enabled: true,
    lastPeriodStart: at('2026-11-16T00:00:00Z'),
    lastSentAt: null,
    lastError: null,
    createdAt: at('2026-11-01T00:00:00Z'),
    ...overrides,
  });

  it('claims a period only once', async () => {
    rows.push(schedule());
    const start = at('2026-11-23T00:00:00Z');
    expect(await claimSchedule('s1', start)).toBe(true);
    expect(await claimSchedule('s1', start)).toBe(false);
    expect(rows[0].lastPeriodStart).toEqual(start);
  });

  it('sends the due report with the PDF attached and records it', async () => {
    rows.push(schedule());
    const now = at('2026-11-30T07:10:00Z');

    expect(await runReportSchedules(now)).toEqual({ sent: 1, failed: 0 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [to, subject, content] = sendEmail.mock.calls[0] as any[];
    expect(to).toEqual(['client@example.com', 'boss@example.com']);
    expect(subject).toBe('Shop traffic report: 23 November – 29 November 2026');
    expect(content.attachments).toEqual([
      { filename: 'shop-traffic-2026-11-23.pdf', content: Buffer.from('%PDF') },
      {
        filename: 'logo-email.png',
        content: Buffer.from('png'),
        contentId: 'ghostwire-logo',
        contentType: 'image/png',
      },
    ]);
    expect(rows[0]).toMatchObject({
      lastPeriodStart: at('2026-11-23T00:00:00Z'),
      lastSentAt: now,
      lastError: null,
    });
  });

  it('builds the branded email from the same figures as the PDF, with the site message', async () => {
    rows.push(schedule());
    await runReportSchedules(at('2026-11-30T07:10:00Z'));

    // Loaded once, and the PDF rendered from those same figures.
    expect(loadTrafficReportData).toHaveBeenCalledTimes(1);
    expect(renderTrafficReportPdfFromData.mock.calls[0][1]).toBe(reportData);

    const [, , content] = sendEmail.mock.calls[0] as any[];
    expect(content.html).toContain('src="cid:ghostwire-logo"');
    expect(content.html).toContain('WEEKLY TRAFFIC REPORT');
    expect(content.html).toContain('Big week</h2>');
    expect(content.html).not.toContain('<script');
    expect(content.html).toContain('1,200');
    expect(content.html).toContain('+20%');
    expect(content.html).toContain('href="https://gw.example.com/websites/w1"');
    expect(content.html).toContain('scheduled report list for Shop');
    expect(content.text).toContain('Big week');
    expect(content.text).toContain('Visitors:     1,200 (+20%)');
    expect(content.text).toContain('Bounce rate:  40% (-20%)');
    expect(content.text).toContain('Open dashboard: https://gw.example.com/websites/w1');
  });

  it('several containers running at once send it once, and a restart sends nothing more', async () => {
    rows.push(schedule());
    const now = at('2026-11-30T07:10:00Z');

    const results = await Promise.all([runReportSchedules(now), runReportSchedules(now)]);
    expect(results.reduce((sum, r) => sum + r.sent, 0)).toBe(1);

    // After a restart, later in the day.
    await runReportSchedules(at('2026-11-30T09:00:00Z'));
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('records a failure without retrying the period', async () => {
    rows.push(schedule());
    sendEmail.mockRejectedValueOnce(new Error('Resend refused the email (403): domain not verified'));

    expect(await runReportSchedules(at('2026-11-30T07:10:00Z'))).toEqual({ sent: 0, failed: 1 });
    expect(rows[0].lastError).toBe('Resend refused the email (403): domain not verified');

    await runReportSchedules(at('2026-11-30T07:20:00Z'));
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('does nothing while email is not set up', async () => {
    rows.push(schedule());
    isEmailConfigured.mockResolvedValueOnce(false);

    expect(await runReportSchedules(at('2026-11-30T07:10:00Z'))).toEqual({ sent: 0, failed: 0 });
    expect(client.websiteReportSchedule.findMany).not.toHaveBeenCalled();
    expect(rows[0].lastPeriodStart).toEqual(at('2026-11-16T00:00:00Z'));
  });
});

describe('schedule input', () => {
  const valid = {
    frequency: 'weekly',
    hour: 7,
    timeZone: 'Pacific/Auckland',
    recipients: ['Client@Example.com ', 'client@example.com', 'boss@example.com'],
  };

  it('normalizes and de-duplicates recipients', () => {
    const parsed = scheduleInputSchema.parse(valid);
    expect(parsed.recipients).toEqual(['client@example.com', 'boss@example.com']);
    expect(parsed.enabled).toBe(true);
  });

  it('rejects bad recipients, too many, or none', () => {
    expect(scheduleInputSchema.safeParse({ ...valid, recipients: ['not-an-email'] }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ ...valid, recipients: [] }).success).toBe(false);
    const many = Array.from({ length: 21 }, (_, i) => `user${i}@example.com`);
    expect(scheduleInputSchema.safeParse({ ...valid, recipients: many }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ ...valid, recipients: many.slice(0, 20) }).success).toBe(true);
  });

  it('rejects unknown frequencies, hours and time zones', () => {
    expect(scheduleInputSchema.safeParse({ ...valid, frequency: 'daily' }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ ...valid, hour: 24 }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ ...valid, timeZone: 'Mars/Olympus' }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ ...valid, timeZone: "UTC'; drop table x;--" }).success).toBe(false);
  });

  it('knows valid zones', () => {
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('Nowhere/Land')).toBe(false);
  });
});
