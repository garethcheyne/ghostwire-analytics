import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const emailSettings = { resendApiKey: null as string | null, from: null as string | null };

vi.mock('@/lib/email-settings', () => ({
  getEmailSettings: vi.fn(async () => emailSettings),
  emailProvider: (settings: typeof emailSettings) =>
    settings.resendApiKey && settings.from
      ? 'resend'
      : process.env.SMTP_URL && process.env.SMTP_FROM
        ? 'smtp'
        : null,
}));

const { isEmailConfigured, resendPayload, sendEmail, sendNotification, sendWithResend } =
  await import('./notify');

const fetchMock = vi.fn();

beforeEach(() => {
  emailSettings.resendApiKey = null;
  emailSettings.from = null;
  vi.stubEnv('SMTP_URL', '');
  vi.stubEnv('SMTP_FROM', '');
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response('ok'));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const notification = {
  event: 'error.new',
  title: 'New error on Shop: TypeError',
  text: 'x is undefined',
  url: 'https://gw.example.com/websites/1/errors/2',
  fields: [{ name: 'Release', value: '2.4.1' }],
  level: 'danger' as const,
};

const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body);

describe('sendNotification', () => {
  it('posts Slack text with the fields and a link', async () => {
    await sendNotification(
      { id: '1', name: 's', type: 'slack', config: { url: 'https://hooks.slack.com/x' } },
      notification,
    );

    expect(fetchMock.mock.calls[0][0]).toBe('https://hooks.slack.com/x');
    expect(sent().text).toContain('*New error on Shop: TypeError*');
    expect(sent().text).toContain('*Release:* 2.4.1');
    expect(sent().text).toContain('|Open in Ghostwire Analytics>');
  });

  it('posts a Discord embed coloured by level', async () => {
    await sendNotification(
      {
        id: '1',
        name: 'd',
        type: 'discord',
        config: { url: 'https://discord.com/api/webhooks/x' },
      },
      notification,
    );

    const [embed] = sent().embeds;
    expect(embed).toMatchObject({
      title: notification.title,
      url: notification.url,
      color: 0xef4444,
    });
    expect(embed.fields).toEqual([{ name: 'Release', value: '2.4.1', inline: true }]);
  });

  it('signs webhook bodies when a secret is set', async () => {
    await sendNotification(
      {
        id: '1',
        name: 'w',
        type: 'webhook',
        config: { url: 'https://example.com/hook', secret: 's3' },
      },
      notification,
    );

    const [, init] = fetchMock.mock.calls[0];
    const expected = createHmac('sha256', 's3').update(init.body).digest('hex');
    expect(init.headers['x-ghostwire-signature']).toBe(`sha256=${expected}`);
    expect(sent()).toMatchObject({ event: 'error.new', title: notification.title });
  });

  it('throws on a failed delivery so it can be logged', async () => {
    fetchMock.mockImplementation(
      async () => new Response('nope', { status: 404, statusText: 'Not Found' }),
    );

    await expect(
      sendNotification(
        { id: '1', name: 's', type: 'slack', config: { url: 'https://hooks.slack.com/x' } },
        notification,
      ),
    ).rejects.toThrow('404');
  });

  it('posts to Telegram with the bot token, chat ID and escaped HTML', async () => {
    await sendNotification(
      {
        id: '1',
        name: 't',
        type: 'telegram',
        config: { secret: '123456:ABCdefGHIjklMNOpqrSTUvwxYZ0123456789', chatId: '-1001234567890' },
      },
      { ...notification, text: 'x < y && "quoted"' },
    );

    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://api.telegram.org/bot123456:ABCdefGHIjklMNOpqrSTUvwxYZ0123456789/sendMessage',
    );
    expect(sent()).toMatchObject({
      chat_id: '-1001234567890',
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
    expect(sent().text).toBe(
      [
        '<b>New error on Shop: TypeError</b>',
        'x &lt; y &amp;&amp; &quot;quoted&quot;',
        '<b>Release:</b> 2.4.1',
        '<a href="https://gw.example.com/websites/1/errors/2">Open in Ghostwire Analytics</a>',
      ].join('\n'),
    );
  });

  it("includes the service's reason when it refuses a message", async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ ok: false, description: 'Bad Request: chat not found' }), {
          status: 400,
          statusText: 'Bad Request',
        }),
    );

    await expect(
      sendNotification(
        { id: '1', name: 't', type: 'telegram', config: { secret: 'x', chatId: '1' } },
        notification,
      ),
    ).rejects.toThrow('400 Bad Request: Bad Request: chat not found');
  });

  it('refuses email when neither Resend nor SMTP is set up', async () => {
    expect(await isEmailConfigured()).toBe(false);
    await expect(
      sendNotification(
        { id: '1', name: 'e', type: 'email', config: { emails: ['a@example.com'] } },
        notification,
      ),
    ).rejects.toThrow('Administration → Settings');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends email alerts through Resend when a key is saved', async () => {
    emailSettings.resendApiKey = 're_test_key';
    emailSettings.from = 'Ghostwire <alerts@example.com>';
    fetchMock.mockImplementation(async () => Response.json({ id: 'email-1' }));

    expect(await isEmailConfigured()).toBe(true);
    await sendNotification(
      { id: '1', name: 'e', type: 'email', config: { emails: ['a@example.com'] } },
      notification,
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.headers.authorization).toBe('Bearer re_test_key');
    expect(sent()).toMatchObject({
      from: 'Ghostwire <alerts@example.com>',
      to: ['a@example.com'],
      subject: notification.title,
    });
    expect(sent().html).toContain('Open in Ghostwire Analytics');
    expect(sent()).not.toHaveProperty('attachments');
  });
});

describe('Resend', () => {
  it('builds the payload with base64 attachments', () => {
    const pdf = Buffer.from('%PDF-1.7 fake report');
    const payload = resendPayload('a@example.com', ['b@example.com', 'c@example.com'], 'Report', {
      text: 'plain',
      html: '<p>html</p>',
      attachments: [{ filename: 'report.pdf', content: pdf }],
    });

    expect(payload).toEqual({
      from: 'a@example.com',
      to: ['b@example.com', 'c@example.com'],
      subject: 'Report',
      html: '<p>html</p>',
      text: 'plain',
      attachments: [{ filename: 'report.pdf', content: pdf.toString('base64') }],
    });
    expect(Buffer.from(payload.attachments![0].content, 'base64').toString()).toBe(
      '%PDF-1.7 fake report',
    );
  });

  it('accepts Uint8Array attachments (react-pdf buffers)', () => {
    const payload = resendPayload('a@example.com', ['b@example.com'], 'R', {
      text: '',
      html: '',
      attachments: [{ filename: 'r.pdf', content: new Uint8Array([1, 2, 3]) }],
    });
    expect(payload.attachments![0].content).toBe('AQID');
  });

  it('sends inline images with their content ID', () => {
    const payload = resendPayload('a@example.com', ['b@example.com'], 'R', {
      text: '',
      html: '<img src="cid:logo">',
      attachments: [
        { filename: 'logo.png', content: Buffer.from('png'), contentId: 'logo', contentType: 'image/png' },
      ],
    });
    expect(payload.attachments![0]).toEqual({
      filename: 'logo.png',
      content: Buffer.from('png').toString('base64'),
      content_id: 'logo',
      content_type: 'image/png',
    });
  });

  it("surfaces Resend's own error message", async () => {
    fetchMock.mockImplementation(async () =>
      Response.json(
        {
          statusCode: 403,
          name: 'validation_error',
          message: 'The example.com domain is not verified.',
        },
        { status: 403 },
      ),
    );

    await expect(
      sendWithResend('re_x', resendPayload('a@example.com', ['b@example.com'], 's', { text: '', html: '' })),
    ).rejects.toThrow('Resend refused the email (403): The example.com domain is not verified.');
  });

  it('reports a status without a body, and network failures', async () => {
    fetchMock.mockImplementationOnce(async () => new Response('', { status: 500 }));
    const payload = resendPayload('a@example.com', ['b@example.com'], 's', { text: '', html: '' });
    await expect(sendWithResend('re_x', payload)).rejects.toThrow('Resend refused the email (500)');

    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(sendWithResend('re_x', payload)).rejects.toThrow('Could not reach Resend: fetch failed');
  });

  it('sendEmail passes attachments to Resend', async () => {
    emailSettings.resendApiKey = 're_test_key';
    emailSettings.from = 'reports@example.com';
    fetchMock.mockImplementation(async () => Response.json({ id: 'email-2' }));

    await sendEmail(['client@example.com'], 'Weekly report', {
      text: 't',
      html: 'h',
      attachments: [{ filename: 'shop-traffic-2026-11-23.pdf', content: Buffer.from('pdf') }],
    });

    expect(sent().attachments).toEqual([
      { filename: 'shop-traffic-2026-11-23.pdf', content: Buffer.from('pdf').toString('base64') },
    ]);
  });
});
