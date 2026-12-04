import { audit } from '@/lib/audit';
import { uuid } from '@/lib/crypto';
import { isEmailConfigured } from '@/lib/notify';
import prisma from '@/lib/prisma';
import {
  baselinePeriodStart,
  MAX_SCHEDULES_PER_WEBSITE,
  scheduleInputSchema,
  serializeSchedule,
} from '@/lib/report-schedules';
import { parseRequest } from '@/lib/request';
import { badRequest, json, notFound, unauthorized } from '@/lib/response';
import { canUpdateWebsite } from '@/permissions';

type Params = { params: Promise<{ websiteId: string }> };

/** The website's scheduled reports. Recipients are personal data, so only its managers see them. */
export async function GET(request: Request, { params }: Params) {
  const { auth, error } = await parseRequest(request);
  if (error) return error();

  const { websiteId } = await params;
  if (!auth.user || !(await canUpdateWebsite(auth, websiteId))) return unauthorized();

  const [schedules, website] = await Promise.all([
    prisma.client.websiteReportSchedule.findMany({
      where: { websiteId },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.client.website.findUnique({ where: { id: websiteId }, select: { reportEmailHtml: true } }),
  ]);

  return json({
    data: schedules.map(schedule => serializeSchedule(schedule)),
    emailConfigured: await isEmailConfigured(),
    // The site's email message (sanitized HTML), edited at the top of the tab.
    message: website?.reportEmailHtml ?? null,
  });
}

export async function POST(request: Request, { params }: Params) {
  const { auth, body, error } = await parseRequest(request, scheduleInputSchema);
  if (error) return error();

  const { websiteId } = await params;
  if (!auth.user || !(await canUpdateWebsite(auth, websiteId))) return unauthorized();

  const website = await prisma.client.website.findUnique({
    where: { id: websiteId },
    select: { id: true },
  });
  if (!website) return notFound();

  const existing = await prisma.client.websiteReportSchedule.count({ where: { websiteId } });
  if (existing >= MAX_SCHEDULES_PER_WEBSITE) {
    return badRequest({ message: `A website can have at most ${MAX_SCHEDULES_PER_WEBSITE} schedules.` });
  }

  const schedule = await prisma.client.websiteReportSchedule.create({
    data: {
      id: uuid(),
      websiteId,
      frequency: body.frequency,
      hour: body.hour,
      timeZone: body.timeZone,
      recipients: body.recipients,
      enabled: body.enabled,
      // The period already due counts as done: the first email is the next one.
      lastPeriodStart: baselinePeriodStart(body, null),
      createdBy: auth.user.id,
    },
  });

  await audit(request, auth, {
    action: 'report_schedule.create',
    targetType: 'website',
    targetId: websiteId,
    websiteId,
    details: { scheduleId: schedule.id, frequency: body.frequency, recipients: body.recipients.length },
  });

  return json(serializeSchedule(schedule));
}
