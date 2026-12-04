import { z } from 'zod';
import { audit } from '@/lib/audit';
import { describeEmailSettings, isValidFrom, saveEmailSettings } from '@/lib/email-settings';
import { parseRequest } from '@/lib/request';
import { json, unauthorized } from '@/lib/response';

/** How this install sends email. The Resend key is never returned, only whether one is set and a hint. */
export async function GET(request: Request) {
  const { auth, error } = await parseRequest(request);
  if (error) return error();
  if (!auth.user?.isAdmin) return unauthorized();

  return json(await describeEmailSettings());
}

const schema = z.object({
  from: z
    .string()
    .trim()
    .max(200)
    .refine(value => !value || isValidFrom(value), {
      message: 'Use an address, or a name and address: Ghostwire Analytics <reports@example.com>',
    })
    .nullable()
    .optional(),
  /** Omit to keep the stored key; null or "" removes it. */
  apiKey: z
    .string()
    .trim()
    .max(200)
    .refine(value => !/\s/.test(value), { message: 'An API key has no spaces.' })
    .nullable()
    .optional(),
});

export async function POST(request: Request) {
  const { auth, body, error } = await parseRequest(request, schema);
  if (error) return error();
  if (!auth.user?.isAdmin) return unauthorized();

  await saveEmailSettings({ from: body.from, resendApiKey: body.apiKey });

  await audit(request, auth, {
    action: 'admin.email.update',
    details: {
      from: body.from === undefined ? 'unchanged' : body.from || null,
      // Says what happened to the key without recording it.
      apiKeyChange: body.apiKey === undefined ? 'unchanged' : body.apiKey ? 'replaced' : 'removed',
    },
  });

  return json(await describeEmailSettings());
}
