import { audit } from '@/lib/audit';
import prisma from '@/lib/prisma';
import { reportMessageSchema } from '@/lib/report-schedules';
import { MAX_REPORT_HTML, normalizeReportHtml } from '@/lib/reports/rich-text';
import { parseRequest } from '@/lib/request';
import { badRequest, json, notFound, unauthorized } from '@/lib/response';
import { canUpdateWebsite } from '@/permissions';

type Params = { params: Promise<{ websiteId: string }> };

/**
 * Saves the website's report email message: rich text as HTML, sanitized before it is stored (and
 * again whenever it is rendered). An empty message is stored as null. Returns what was kept.
 */
export async function POST(request: Request, { params }: Params) {
  const { auth, body, error } = await parseRequest(request, reportMessageSchema);
  if (error) return error();

  const { websiteId } = await params;
  if (!auth.user || !(await canUpdateWebsite(auth, websiteId))) return unauthorized();

  const website = await prisma.client.website.findUnique({
    where: { id: websiteId },
    select: { id: true },
  });
  if (!website) return notFound();

  const html = normalizeReportHtml(body.html);
  if (html && html.length > MAX_REPORT_HTML) {
    return badRequest({ message: 'The message is too long.' });
  }

  await prisma.client.website.update({
    where: { id: websiteId },
    data: { reportEmailHtml: html },
  });

  await audit(request, auth, {
    action: 'report_schedule.message',
    targetType: 'website',
    targetId: websiteId,
    websiteId,
    details: { length: html?.length ?? 0 },
  });

  return json({ message: html });
}
