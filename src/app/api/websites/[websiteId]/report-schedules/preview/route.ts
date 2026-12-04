import { z } from 'zod';
import { latestDuePeriod, renderScheduledReport, SCHEDULE_FREQUENCIES, isValidTimeZone } from '@/lib/report-schedules';
import { parseRequest } from '@/lib/request';
import { notFound, unauthorized } from '@/lib/response';
import { canUpdateWebsite } from '@/permissions';
import { getWebsite } from '@/queries/prisma';

// react-pdf renders with Node APIs.
export const runtime = 'nodejs';

type Params = { params: Promise<{ websiteId: string }> };

const schema = z.object({
  frequency: z.enum(SCHEDULE_FREQUENCIES),
  timeZone: z.string().max(64).refine(isValidTimeZone, { message: 'Choose a valid time zone.' }),
});

/** The PDF a schedule would send now (the latest finished week or month), for an unsaved form too. */
export async function GET(request: Request, { params }: Params) {
  const { auth, query, error } = await parseRequest(request, schema);
  if (error) return error();

  const { websiteId } = await params;
  if (!auth.user || !(await canUpdateWebsite(auth, websiteId))) return unauthorized();

  const website = await getWebsite(websiteId);
  if (!website) return notFound();

  const period = latestDuePeriod({ frequency: query.frequency, hour: 0, timeZone: query.timeZone });
  const { pdf, filename } = await renderScheduledReport(website, period, query.timeZone);

  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': String(pdf.length),
      'Cache-Control': 'no-store',
    },
  });
}
