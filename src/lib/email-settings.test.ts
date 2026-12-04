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
vi.mock('@/lib/logger', () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const {
  EMAIL_SETTINGS_KEY,
  clearEmailSettingsCache,
  describeEmailSettings,
  emailProvider,
  getEmailSettings,
  isValidFrom,
  maskApiKey,
  saveEmailSettings,
} = await import('./email-settings');

const KEY = 're_live_1234567890abcdWXYZ';

beforeEach(() => {
  rows.clear();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('APP_SECRET', 'test-app-secret');
  vi.stubEnv('SMTP_URL', '');
  vi.stubEnv('SMTP_FROM', '');
  clearEmailSettingsCache();
});

describe('email settings', () => {
  it('stores the Resend key encrypted and reads it back', async () => {
    await saveEmailSettings({ from: 'Ghostwire <reports@example.com>', resendApiKey: KEY });

    const stored = rows.get(EMAIL_SETTINGS_KEY)!;
    expect(stored).not.toContain(KEY);
    expect(stored).not.toContain('WXYZ');
    expect(JSON.parse(stored).resendApiKey).toEqual(expect.any(String));

    clearEmailSettingsCache();
    expect(await getEmailSettings()).toEqual({
      resendApiKey: KEY,
      from: 'Ghostwire <reports@example.com>',
    });
  });

  it('keeps the stored key when none is given, and removes it with null', async () => {
    await saveEmailSettings({ from: 'a@example.com', resendApiKey: KEY });
    await saveEmailSettings({ from: 'b@example.com' });
    expect(await getEmailSettings()).toEqual({ resendApiKey: KEY, from: 'b@example.com' });

    await saveEmailSettings({ resendApiKey: null });
    expect(await getEmailSettings()).toEqual({ resendApiKey: null, from: 'b@example.com' });
  });

  it('caches reads and clears the cache on save', async () => {
    await saveEmailSettings({ from: 'a@example.com', resendApiKey: KEY });
    await getEmailSettings();
    await getEmailSettings();
    expect(client.appSetting.findUnique).toHaveBeenCalledTimes(2); // save's read + one cached read

    await saveEmailSettings({ from: 'c@example.com' });
    expect((await getEmailSettings()).from).toBe('c@example.com');
  });

  it('treats a key it cannot decrypt (secret changed) as not set', async () => {
    await saveEmailSettings({ from: 'a@example.com', resendApiKey: KEY });
    vi.stubEnv('APP_SECRET', 'another-secret');
    clearEmailSettingsCache();

    expect((await getEmailSettings()).resendApiKey).toBeNull();
  });

  it('masks the key so only its last characters show', () => {
    expect(maskApiKey(KEY)).toBe('re_…WXYZ');
    expect(maskApiKey('short')).toBe('…');
  });

  it('describes the settings without ever including the key', async () => {
    await saveEmailSettings({ from: 'reports@example.com', resendApiKey: KEY });
    const summary = await describeEmailSettings();

    expect(summary).toEqual({
      provider: 'resend',
      from: 'reports@example.com',
      apiKeySet: true,
      apiKeyHint: 're_…WXYZ',
      smtpFallback: false,
    });
    expect(JSON.stringify(summary)).not.toContain(KEY);
  });

  it('prefers Resend and falls back to SMTP from the environment', () => {
    expect(emailProvider({ resendApiKey: null, from: null })).toBeNull();
    // A key without a sender can't send.
    expect(emailProvider({ resendApiKey: KEY, from: null })).toBeNull();

    vi.stubEnv('SMTP_URL', 'smtp://mail.example.com');
    vi.stubEnv('SMTP_FROM', 'alerts@example.com');
    expect(emailProvider({ resendApiKey: null, from: null })).toBe('smtp');
    expect(emailProvider({ resendApiKey: KEY, from: 'a@example.com' })).toBe('resend');
  });

  it('accepts an address or a name and address as the sender', () => {
    expect(isValidFrom('reports@example.com')).toBe(true);
    expect(isValidFrom('Ghostwire Analytics <reports@example.com>')).toBe(true);
    expect(isValidFrom('not an address')).toBe(false);
    expect(isValidFrom('a@b.co\r\nBcc: x@y.z')).toBe(false);
  });
});
