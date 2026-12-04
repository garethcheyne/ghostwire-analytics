import { audit } from '@/lib/audit';
import { log } from '@/lib/logger';
import { appUrl, escapeHtml, isEmailConfigured, sendEmail } from '@/lib/notify';
import { parseRequest } from '@/lib/request';
import { badRequest, json, unauthorized } from '@/lib/response';

/** Sends a test email to the signed-in administrator; a refusal comes back as `{ ok: false, error }`. */
export async function POST(request: Request) {
  const { auth, error } = await parseRequest(request);
  if (error) return error();
  if (!auth.user?.isAdmin) return unauthorized();

  const to = auth.user.email;
  if (!to) return badRequest({ message: 'Your account has no email address to send the test to.' });
  if (!(await isEmailConfigured())) {
    return badRequest({ message: 'Save a Resend API key and sender first.' });
  }

  const link = appUrl();
  let result: { ok: boolean; error?: string };

  try {
    await sendEmail([to], 'Ghostwire Analytics test email', {
      text: `Email from Ghostwire Analytics works: alerts and reports will reach you.${link ? `\n\n${link}` : ''}`,
      html: `<div style="font-family:system-ui,sans-serif;font-size:14px;color:#0f172a"><p>Email from Ghostwire Analytics works: alerts and reports will reach you.</p>${link ? `<p><a href="${escapeHtml(link)}" style="color:#0ea5e9">${escapeHtml(link)}</a></p>` : ''}</div>`,
    });
    result = { ok: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log.warn('email.test_failed', { error: e });
    result = { ok: false, error: message };
  }

  await audit(request, auth, {
    action: 'admin.email.test',
    details: { to, ok: result.ok, ...(result.error && { error: result.error.slice(0, 300) }) },
  });

  return json(result);
}
