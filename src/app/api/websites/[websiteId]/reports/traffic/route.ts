import { reportFilename, renderTrafficReportPdf } from '@/lib/reports/render';
import { getQueryFilters, parseRequest } from '@/lib/request';
import { badRequest, notFound, unauthorized } from '@/lib/response';
import { filterParams, withDateRange } from '@/lib/schema';
import { canViewAuthenticatedWebsite } from '@/permissions';
import { getWebsite } from '@/queries/prisma';

// react-pdf renders with Node APIs, so this route cannot run on the edge.
export const runtime = 'nodejs';

const day = (date: Date) =>
  date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** e.g. "1 September – 30 September 2026", dropping the repeated year. */
function periodLabel(startDate: Date, endDate: Date) {
  const sameYear = startDate.getUTCFullYear() === endDate.getUTCFullYear();
  const start = sameYear
    ? startDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
    : day(startDate);

  return `${start} – ${day(endDate)}`;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const schema = withDateRange({ ...filterParams });
  const { auth, query, error } = await parseRequest(request, schema);

  if (error) {
    return error();
  }

  const { websiteId } = await params;

  // The same gate as the CSV export: a report is every figure the site has,
  // in one file, so a share token is not enough to pull one.
  if (!(await canViewAuthenticatedWebsite(auth, websiteId))) {
    return unauthorized();
  }

  const website = await getWebsite(websiteId);

  if (!website) {
    return notFound();
  }

  const filters = await getQueryFilters(query, websiteId);
  const { startDate, endDate } = filters;

  // withDateRange makes these required in the query, but QueryFilters types
  // them as optional. Narrowed here rather than asserted, so a request that
  // somehow arrives without a range gets an error instead of an Invalid Date
  // rendered into the PDF.
  if (!startDate || !endDate) {
    return badRequest({ date: 'A start and end date are required.' });
  }

  const pdf = await renderTrafficReportPdf(website, filters, periodLabel(startDate, endDate));

  const filename = reportFilename(website.name, startDate.toISOString().slice(0, 10));

  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': String(pdf.length),
      // A report is a point-in-time document; a cached copy would quietly go
      // stale behind whoever downloaded it first.
      'Cache-Control': 'no-store',
    },
  });
}
