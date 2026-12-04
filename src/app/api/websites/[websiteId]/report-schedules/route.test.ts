import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = {
  id: 's1',
  websiteId: 'w1',
  frequency: 'weekly',
  hour: 7,
  timeZone: 'UTC',
  recipients: ['client@example.com'],
  enabled: true,
  lastPeriodStart: new Date('2026-11-23T00:00:00Z'),
  lastSentAt: null,
  lastError: null,
  createdAt: new Date('2026-11-01T00:00:00Z'),
};

const client = {
  website: {
    findUnique: vi.fn(async (..._args: any[]) => ({ id: 'w1', reportEmailHtml: '<p>Saved</p>' })),
    update: vi.fn(async ({ data }: any) => ({ id: 'w1', ...data })),
  },
  websiteReportSchedule: {
    findMany: vi.fn(async () => [stored]),
    findFirst: vi.fn(async () => stored),
    count: vi.fn(async () => 0),
    create: vi.fn(async ({ data }: any) => ({ ...stored, ...data })),
    update: vi.fn(async ({ data }: any) => ({ ...stored, ...data })),
    updateMany: vi.fn(async () => ({ count: 1 })),
    deleteMany: vi.fn(async () => ({ count: 1 })),
  },
};

vi.mock('@/lib/prisma', () => ({ default: { client } }));
vi.mock('@/lib/logger', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/audit', () => ({ audit: vi.fn() }));
vi.mock('@/lib/auth', () => ({ checkAuth: vi.fn() }));
vi.mock('@/permissions', () => ({ canUpdateWebsite: vi.fn() }));
vi.mock('@/queries/prisma', () => ({
  getWebsite: vi.fn(async () => ({ id: 'w1', name: 'Shop', reportEmailHtml: '<p>Saved message</p>' })),
}));
vi.mock('@/lib/notify', async importOriginal => ({
  escapeHtml: (await importOriginal<typeof import('@/lib/notify')>()).escapeHtml,
  appUrl: (path = '') => `https://gw.example.com${path}`,
  EMAIL_NOT_CONFIGURED: 'Email is not set up.',
  isEmailConfigured: vi.fn(async () => true),
}));
vi.mock('@/lib/reports/brand', () => ({ ghostwireEmailLogo: () => Buffer.from('png') }));
vi.mock('@/lib/report-schedules', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/report-schedules')>()),
  sendScheduledReport: vi.fn(async () => {}),
  loadScheduledReport: vi.fn(async () => ({
    data: {
      visitors: 10,
      views: 20,
      visits: 12,
      bounceRate: 0.5,
      visitTime: 30,
      previous: { visitors: 5, views: 20, visits: 12, bounceRate: 0.5 },
    },
    label: '23 November – 29 November 2026',
    filename: 'shop-traffic-2026-11-23.pdf',
  })),
  renderScheduledReport: vi.fn(async () => ({
    pdf: Buffer.from('%PDF'),
    label: 'x',
    filename: 'shop-traffic-2026-11-23.pdf',
  })),
}));

const { checkAuth } = await import('@/lib/auth');
const { canUpdateWebsite } = await import('@/permissions');
const { sendScheduledReport } = await import('@/lib/report-schedules');
const list = await import('./route');
const item = await import('./[scheduleId]/route');
const send = await import('./[scheduleId]/send/route');
const preview = await import('./preview/route');
const message = await import('./message/route');
const emailPreview = await import('./email-preview/route');
const { audit } = await import('@/lib/audit');

const params = Promise.resolve({ websiteId: 'w1' });
const itemParams = Promise.resolve({ websiteId: 'w1', scheduleId: 's1' });
const input = {
  frequency: 'weekly',
  hour: 7,
  timeZone: 'Pacific/Auckland',
  recipients: ['client@example.com', 'Boss@Example.com'],
};

const request = (method: string, body?: unknown, url = 'http://localhost/api/websites/w1/report-schedules') =>
  new Request(url, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(checkAuth).mockResolvedValue({ user: { id: 'u1', isAdmin: false } } as any);
  vi.mocked(canUpdateWebsite).mockResolvedValue(true);
});

describe('report schedule routes', () => {
  it('refuses everyone who cannot update the website', async () => {
    vi.mocked(canUpdateWebsite).mockResolvedValue(false);

    const responses = await Promise.all([
      list.GET(request('GET'), { params }),
      list.POST(request('POST', input), { params }),
      item.POST(request('POST', input), { params: itemParams }),
      item.DELETE(request('DELETE'), { params: itemParams }),
      send.POST(request('POST', {}), { params: itemParams }),
      preview.GET(
        request('GET', undefined, 'http://localhost/api/websites/w1/report-schedules/preview?frequency=weekly&timeZone=UTC'),
        { params },
      ),
      message.POST(request('POST', { html: '<p>x</p>' }), { params }),
      emailPreview.POST(request('POST', { frequency: 'weekly', timeZone: 'UTC' }), { params }),
    ]);

    expect(responses.map(r => r.status)).toEqual([401, 401, 401, 401, 401, 401, 401, 401]);
    expect(client.website.update).not.toHaveBeenCalled();
    expect(vi.mocked(canUpdateWebsite)).toHaveBeenCalledWith(expect.anything(), 'w1');
    expect(client.websiteReportSchedule.create).not.toHaveBeenCalled();
    expect(client.websiteReportSchedule.update).not.toHaveBeenCalled();
    expect(client.websiteReportSchedule.deleteMany).not.toHaveBeenCalled();
    expect(sendScheduledReport).not.toHaveBeenCalled();
  });

  it('refuses share-token requests (no user)', async () => {
    vi.mocked(checkAuth).mockResolvedValue({ user: null, shareToken: {} } as any);
    expect((await list.GET(request('GET'), { params })).status).toBe(401);
  });

  it('lists schedules with whether email is set up', async () => {
    const body = await (await list.GET(request('GET'), { params })).json();
    expect(body.emailConfigured).toBe(true);
    expect(body.data[0]).toMatchObject({ id: 's1', frequency: 'weekly', recipients: ['client@example.com'] });
    expect(body.data[0]).not.toHaveProperty('lastPeriodStart');
  });

  it('creates a schedule starting from the next period, with normalized recipients', async () => {
    const response = await list.POST(request('POST', input), { params });
    expect(response.status).toBe(200);

    const { data } = client.websiteReportSchedule.create.mock.calls[0][0] as any;
    expect(data).toMatchObject({
      websiteId: 'w1',
      frequency: 'weekly',
      timeZone: 'Pacific/Auckland',
      recipients: ['client@example.com', 'boss@example.com'],
      createdBy: 'u1',
    });
    expect(data.lastPeriodStart).toBeInstanceOf(Date);
  });

  it('validates recipients', async () => {
    const bad = await list.POST(request('POST', { ...input, recipients: ['nope'] }), { params });
    expect(bad.status).toBe(400);
    const none = await list.POST(request('POST', { ...input, recipients: [] }), { params });
    expect(none.status).toBe(400);
    expect(client.websiteReportSchedule.create).not.toHaveBeenCalled();
  });

  it('caps the number of schedules per website', async () => {
    client.websiteReportSchedule.count.mockResolvedValueOnce(10);
    expect((await list.POST(request('POST', input), { params })).status).toBe(400);
  });

  it('only finds schedules of the website in the URL', async () => {
    client.websiteReportSchedule.findFirst.mockResolvedValueOnce(null as any);
    expect((await item.POST(request('POST', input), { params: itemParams })).status).toBe(404);
    expect(client.websiteReportSchedule.findFirst).toHaveBeenCalledWith({
      where: { id: 's1', websiteId: 'w1' },
    });

    client.websiteReportSchedule.deleteMany.mockResolvedValueOnce({ count: 0 });
    expect((await item.DELETE(request('DELETE'), { params: itemParams })).status).toBe(404);
    expect(client.websiteReportSchedule.deleteMany).toHaveBeenCalledWith({
      where: { id: 's1', websiteId: 'w1' },
    });
  });

  it('moving to another zone or frequency rebases the period; an hour change does not', async () => {
    await item.POST(request('POST', { ...input, timeZone: 'UTC', hour: 9 }), { params: itemParams });
    expect((client.websiteReportSchedule.update.mock.calls[0][0] as any).data).not.toHaveProperty(
      'lastPeriodStart',
    );

    await item.POST(request('POST', input), { params: itemParams });
    expect((client.websiteReportSchedule.update.mock.calls[1][0] as any).data.lastPeriodStart).toBeInstanceOf(
      Date,
    );
  });

  it('sends now and reports the result', async () => {
    const ok = await send.POST(request('POST', {}), { params: itemParams });
    expect(await ok.json()).toEqual({ ok: true });
    expect(sendScheduledReport).toHaveBeenCalledTimes(1);

    vi.mocked(sendScheduledReport).mockRejectedValueOnce(new Error('Resend refused the email (422): bad to'));
    const failed = await send.POST(request('POST', {}), { params: itemParams });
    expect(await failed.json()).toEqual({ ok: false, error: 'Resend refused the email (422): bad to' });
  });

  it('downloads a preview PDF', async () => {
    const response = await preview.GET(
      request('GET', undefined, 'http://localhost/api/websites/w1/report-schedules/preview?frequency=monthly&timeZone=Pacific%2FAuckland'),
      { params },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-disposition')).toContain('shop-traffic-2026-11-23.pdf');
  });

  it('rejects a preview for an invalid time zone', async () => {
    const response = await preview.GET(
      request('GET', undefined, 'http://localhost/api/websites/w1/report-schedules/preview?frequency=weekly&timeZone=Nowhere%2FLand'),
      { params },
    );
    expect(response.status).toBe(400);
  });

  it('lists the saved email message with the schedules', async () => {
    const body = await (await list.GET(request('GET'), { params })).json();
    expect(body.message).toBe('<p>Saved</p>');
  });

  it('saves the email message sanitized, and audits it', async () => {
    const response = await message.POST(
      request('POST', {
        html: '<h2>Hi</h2><p onclick="x()">Read <a href="javascript:alert(1)">this</a></p><script>alert(1)</script>',
      }),
      { params },
    );
    expect(response.status).toBe(200);
    const saved = '<h2>Hi</h2><p>Read <a target="_blank" rel="noopener noreferrer">this</a></p>';
    expect(await response.json()).toEqual({ message: saved });
    expect(client.website.update).toHaveBeenCalledWith({
      where: { id: 'w1' },
      data: { reportEmailHtml: saved },
    });
    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ action: 'report_schedule.message', websiteId: 'w1' }),
    );
  });

  it('stores an empty message as null', async () => {
    const response = await message.POST(request('POST', { html: '<p></p>' }), { params });
    expect(await response.json()).toEqual({ message: null });
    expect((client.website.update.mock.calls[0][0] as any).data).toEqual({ reportEmailHtml: null });

    await message.POST(request('POST', { html: null }), { params });
    expect((client.website.update.mock.calls[1][0] as any).data).toEqual({ reportEmailHtml: null });
  });

  it('validates the message', async () => {
    const tooLong = await message.POST(request('POST', { html: 'x'.repeat(20_001) }), { params });
    expect(tooLong.status).toBe(400);
    const wrongType = await message.POST(request('POST', { html: 42 }), { params });
    expect(wrongType.status).toBe(400);
    const missing = await message.POST(request('POST', {}), { params });
    expect(missing.status).toBe(400);
    expect(client.website.update).not.toHaveBeenCalled();
  });

  it('404s the message for a website that does not exist', async () => {
    client.website.findUnique.mockResolvedValueOnce(null as any);
    expect((await message.POST(request('POST', { html: '<p>x</p>' }), { params })).status).toBe(404);
  });

  it('previews the email with the saved message, or a draft', async () => {
    const saved = await emailPreview.POST(
      request('POST', { frequency: 'weekly', timeZone: 'Pacific/Auckland' }),
      { params },
    );
    expect(saved.status).toBe(200);
    const body = await saved.json();
    expect(body.subject).toBe('Shop traffic report: 23 November – 29 November 2026');
    expect(body.html).toContain('Saved message');
    expect(body.html).toContain('src="data:image/png;base64,');
    expect(body.html).toContain('+100%');
    expect(body.text).toContain('Saved message');

    const draft = await (
      await emailPreview.POST(
        request('POST', { frequency: 'monthly', timeZone: 'UTC', html: '<p>Draft</p><script>x()</script>' }),
        { params },
      )
    ).json();
    expect(draft.html).toContain('Draft');
    expect(draft.html).not.toContain('Saved message');
    expect(draft.html).not.toContain('<script');
    expect(draft.html).toContain('MONTHLY TRAFFIC REPORT');
  });
});
