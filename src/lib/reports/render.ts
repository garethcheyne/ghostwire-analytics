/*
 * Renders the traffic report PDF: shared by the download route and scheduled reports.
 */
import { type DocumentProps, renderToBuffer } from '@react-pdf/renderer';
import { createElement, type ReactElement } from 'react';
import type { QueryFilters } from '@/lib/types';
import { getTrafficReportData } from './traffic-data';
import { TrafficReport } from './traffic-report';

export function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'report'
  );
}

/** e.g. `my-shop-traffic-2026-09-01.pdf`. */
export function reportFilename(siteName: string, startDay: string) {
  return `${slugify(siteName)}-traffic-${startDay}.pdf`;
}

/**
 * The PDF for a period (`filters.startDate`/`endDate` set), compared with the period of the same
 * length immediately before it, so "on last period" means the same thing whatever the range.
 */
export async function renderTrafficReportPdf(
  website: { id: string; name: string },
  filters: QueryFilters,
  period: string,
) {
  const startDate = filters.startDate as Date;
  const endDate = filters.endDate as Date;
  const span = endDate.getTime() - startDate.getTime();
  const previousFilters = {
    ...filters,
    startDate: new Date(startDate.getTime() - span - 1),
    endDate: new Date(startDate.getTime() - 1),
  };

  const data = await getTrafficReportData(website.id, filters, previousFilters);

  // The report renders a <Document>, but its own props are the report's, not
  // DocumentProps — react-pdf types the entry point by the element it expects
  // rather than by what the component accepts.
  const document = createElement(TrafficReport, {
    meta: {
      siteName: website.name,
      title: 'Traffic report',
      period,
      generatedAt: new Date(),
    },
    data,
  }) as unknown as ReactElement<DocumentProps>;

  return renderToBuffer(document);
}
