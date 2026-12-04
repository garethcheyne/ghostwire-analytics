import { audit } from '@/lib/audit';
import prisma from '@/lib/prisma';
import { baselinePeriodStart, scheduleInputSchema, serializeSchedule } from '@/lib/report-schedules';
import { parseRequest } from '@/lib/request';
import { json, notFound, ok, unauthorized } from '@/lib/response';
import { canUpdateWebsite } from '@/permissions';

type Params = { params: Promise<{ websiteId: string; scheduleId: string }> };

async function findSchedule(websiteId: string, scheduleId: string) {
  return prisma.client.websiteReportSchedule.findFirst({ where: { id: scheduleId, websiteId } });
}

export async function POST(request: Request, { params }: Params) {
  const { auth, body, error } = await parseRequest(request, scheduleInputSchema);
  if (error) return error();

  const { websiteId, scheduleId } = await params;
  if (!auth.user || !(await canUpdateWebsite(auth, websiteId))) return unauthorized();

  const current = await findSchedule(websiteId, scheduleId);
  if (!current) return notFound();

  // Switched on, or moved to another frequency or zone: start from the next period, so the
  // change doesn't send the last one straight away (and never sends a period twice).
  const rebase =
    (body.enabled && !current.enabled) ||
    body.frequency !== current.frequency ||
    body.timeZone !== current.timeZone;

  const schedule = await prisma.client.websiteReportSchedule.update({
    where: { id: scheduleId },
    data: {
      frequency: body.frequency,
      hour: body.hour,
      timeZone: body.timeZone,
      recipients: body.recipients,
      enabled: body.enabled,
      ...(rebase && { lastPeriodStart: baselinePeriodStart(body, current.lastPeriodStart) }),
    },
  });

  await audit(request, auth, {
    action: 'report_schedule.update',
    targetType: 'website',
    targetId: websiteId,
    websiteId,
    details: {
      scheduleId,
      frequency: body.frequency,
      enabled: body.enabled,
      recipients: body.recipients.length,
    },
  });

  return json(serializeSchedule(schedule));
}

export async function DELETE(request: Request, { params }: Params) {
  const { auth, error } = await parseRequest(request);
  if (error) return error();

  const { websiteId, scheduleId } = await params;
  if (!auth.user || !(await canUpdateWebsite(auth, websiteId))) return unauthorized();

  const { count } = await prisma.client.websiteReportSchedule.deleteMany({
    where: { id: scheduleId, websiteId },
  });
  if (!count) return notFound();

  await audit(request, auth, {
    action: 'report_schedule.delete',
    targetType: 'website',
    targetId: websiteId,
    websiteId,
    details: { scheduleId },
  });

  return ok();
}
