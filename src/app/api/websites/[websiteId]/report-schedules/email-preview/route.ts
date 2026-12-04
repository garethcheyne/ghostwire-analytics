import { z } from 'zod';
import {
  isValidTimeZone,
  latestDuePeriod,
  loadScheduledReport,
  reportEmailInput,
  SCHEDULE_FREQUENCIES,
} from '@/lib/report-schedules';
import { ghostwireEmailLogo } from '@/lib/reports/brand';
import { buildReportEmail } from '@/lib/reports/email';
import { MAX_REPORT_HTML } from '@/lib/reports/rich-text';
import { parseRequest } from '@/lib/request';
import { json, notFound, unauthorized } from '@/lib/response';
import { canUpdateWebsite } from '@/permissions';
import { getWebsite } from '@/queries/prisma';

export const runtime = 'nodejs';

type Params = { params: Promise<{ websiteId: string }> };

const schema = z.object({
  frequency: z.enum(SCHEDULE_FREQUENCIES),
  timeZone: z.string().max(64).refine(isValidTimeZone, { message: 'Choose a valid time zone.' }),
  /** An unsaved draft of the message; the saved one when left out. Sanitized like the saved one. */
  html: z.string().max(MAX_REPORT_HTML).nullable().optional(),
});

/**
 * The email a schedule would send now (the latest finished week or month), as `{ subject, html,
 * text }`, for the settings page to show in a sandboxed frame. The logo is a data: URI here, where
 * the real email carries it as an inline (cid:) attachment.
 */
export async function POST(request: Request, { params }: Params) {
  const { auth, body, error } = await parseRequest(request, schema);
  if (error) return error();

  const { websiteId } = await params;
  if (!auth.user || !(await canUpdateWebsite(auth, websiteId))) return unauthorized();

  const website = await getWebsite(websiteId);
  if (!website) return notFound();

  const period = latestDuePeriod({ frequency: body.frequency, hour: 0, timeZone: body.timeZone });
  const report = await loadScheduledReport(website, period, body.timeZone);
  const input = await reportEmailInput(
    { ...website, reportEmailHtml: body.html === undefined ? website.reportEmailHtml : body.html },
    report,
    body.frequency,
  );
  const logo = ghostwireEmailLogo();

  return json(
    buildReportEmail({
      ...input,
      ...(logo && { logoSrc: `data:image/png;base64,${logo.toString('base64')}` }),
    }),
  );
}
