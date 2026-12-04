import { audit } from '@/lib/audit';
import { log } from '@/lib/logger';
import { EMAIL_NOT_CONFIGURED, isEmailConfigured } from '@/lib/notify';
import prisma from '@/lib/prisma';
import { createLimiter } from '@/lib/rate-limit';
import { latestDuePeriod, recordSendResult, sendScheduledReport } from '@/lib/report-schedules';
import { parseRequest } from '@/lib/request';
import { badRequest, json, notFound, tooManyRequests, unauthorized } from '@/lib/response';
import { canUpdateWebsite } from '@/permissions';

// react-pdf renders with Node APIs.
export const runtime = 'nodejs';

type Params = { params: Promise<{ websiteId: string; scheduleId: string }> };

/** Each send emails a PDF to every recipient through the install's Resend account. */
const allowSend = createLimiter({ name: 'report-send-now', limit: 10, windowMs: 60 * 60 * 1000 });

/**
 * Sends the schedule's report for the latest finished period now. Doesn't change when the next
 * scheduled email goes out. A refusal comes back as `{ ok: false, error }`.
 */
export async function POST(request: Request, { params }: Params) {
  const { auth, error } = await parseRequest(request);
  if (error) return error();

  const { websiteId, scheduleId } = await params;
  if (!auth.user || !(await canUpdateWebsite(auth, websiteId))) return unauthorized();

  const schedule = await prisma.client.websiteReportSchedule.findFirst({
    where: { id: scheduleId, websiteId },
  });
  if (!schedule) return notFound();
  if (!(await isEmailConfigured())) return badRequest({ message: EMAIL_NOT_CONFIGURED });
  if (!(await allowSend(auth.user.id))) {
    return tooManyRequests(600, { message: 'Too many reports sent; try again later.' });
  }

  // The latest finished week or month, whatever the send hour.
  const period = latestDuePeriod({ ...schedule, hour: 0 });
  let result: { ok: boolean; error?: string };

  try {
    await sendScheduledReport(schedule, period);
    await recordSendResult(schedule.id, null);
    result = { ok: true };
  } catch (e) {
    log.warn('report_schedule.send_now_failed', { scheduleId, websiteId, error: e });
    await recordSendResult(schedule.id, e).catch(() => {});
    result = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }

  await audit(request, auth, {
    action: 'report_schedule.send',
    targetType: 'website',
    targetId: websiteId,
    websiteId,
    details: { scheduleId, ok: result.ok, recipients: schedule.recipients.length },
  });

  return json(result);
}
