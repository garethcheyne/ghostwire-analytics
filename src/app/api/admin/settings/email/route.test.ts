import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = new Map<string, string>();
const client = {
  appSetting: {
    findUnique: vi.fn(async ({ where }: any) =>
      rows.has(where.key) ? { key: where.key, value: rows.get(where.key)! } : null,
    ),
    upsert: vi.fn(async ({ where, create, update }: any) => {
      rows.set(where.key, rows.has(where.key) ? update.value : create.value);
    }),
  },
};

vi.mock('@/lib/prisma', () => ({ default: { client } }));
vi.mock('@/lib/logger', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/audit', () => ({ audit: vi.fn() }));
vi.mock('@/lib/auth', () => ({ checkAuth: vi.fn() }));

const { checkAuth } = await import('@/lib/auth');
const { audit } = await import('@/lib/audit');
const { clearEmailSettingsCache } = await import('@/lib/email-settings');
const { GET, POST } = await import('./route');
const { POST: TEST } = await import('./test/route');

const KEY = 're_secret_ABCDEFGHIJ1234';
const admin = { user: { id: 'admin-1', email: 'admin@example.com', isAdmin: true } };
const member = { user: { id: 'user-1', email: 'user@example.com', isAdmin: false } };

const post = (body: unknown) =>
  new Request('http://localhost/api/admin/settings/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const fetchMock = vi.fn();

beforeEach(() => {
  rows.clear();
  vi.clearAllMocks();
  clearEmailSettingsCache();
  vi.stubEnv('APP_SECRET', 'route-test-secret');
  vi.stubEnv('SMTP_URL', '');
  vi.stubEnv('SMTP_FROM', '');
  vi.stubGlobal('fetch', fetchMock);
  vi.mocked(checkAuth).mockResolvedValue(admin as any);
});

describe('admin email settings API', () => {
  it('is for administrators only', async () => {
    vi.mocked(checkAuth).mockResolvedValue(member as any);

    expect((await GET(new Request('http://localhost/api/admin/settings/email'))).status).toBe(401);
    expect((await POST(post({ from: 'a@example.com', apiKey: KEY }))).status).toBe(401);
    expect((await TEST(post({}))).status).toBe(401);
    expect(client.appSetting.upsert).not.toHaveBeenCalled();
  });

  it('saves the key but never returns or audits it', async () => {
    const saved = await POST(post({ from: 'Reports <reports@example.com>', apiKey: KEY }));
    const savedText = await saved.text();
    expect(saved.status).toBe(200);
    expect(savedText).not.toContain(KEY);
    expect(JSON.parse(savedText)).toMatchObject({
      provider: 'resend',
      apiKeySet: true,
      apiKeyHint: 're_…1234',
    });

    const read = await (await GET(new Request('http://localhost/api/admin/settings/email'))).text();
    expect(read).not.toContain(KEY);
    expect(JSON.parse(read).from).toBe('Reports <reports@example.com>');

    expect(JSON.stringify(vi.mocked(audit).mock.calls)).not.toContain(KEY);
    expect(vi.mocked(audit).mock.calls[0][2]).toMatchObject({
      action: 'admin.email.update',
      details: { apiKeyChange: 'replaced' },
    });
    // Stored encrypted.
    expect([...rows.values()].join()).not.toContain(KEY);
  });

  it('rejects an invalid sender', async () => {
    expect((await POST(post({ from: 'not an address' }))).status).toBe(400);
  });

  it('sends a test email to the admin and reports Resend errors', async () => {
    await POST(post({ from: 'reports@example.com', apiKey: KEY }));

    fetchMock.mockResolvedValueOnce(Response.json({ id: 'e1' }));
    expect(await (await TEST(post({}))).json()).toEqual({ ok: true });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.to).toEqual(['admin@example.com']);

    fetchMock.mockResolvedValueOnce(
      Response.json({ statusCode: 401, message: 'API key is invalid' }, { status: 401 }),
    );
    expect(await (await TEST(post({}))).json()).toEqual({
      ok: false,
      error: 'Resend refused the email (401): API key is invalid',
    });
  });

  it('refuses a test when nothing is set up', async () => {
    expect((await TEST(post({}))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
