/*
 * Renders the traffic report PDF: shared by the download route and scheduled reports.
 */
import { type DocumentProps, renderToBuffer } from '@react-pdf/renderer';
import { createElement, type ReactElement } from 'react';
import type { QueryFilters } from '@/lib/types';
import { getTrafficReportData, type TrafficReportData } from './traffic-data';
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
 * The figures for a period (`filters.startDate`/`endDate` set), compared with the period of the
 * same length immediately before it, so "on last period" means the same thing whatever the range.
 * Loaded once and shared by the PDF and the report email.
 */
export async function loadTrafficReportData(websiteId: string, filters: QueryFilters) {
  const startDate = filters.startDate as Date;
  const endDate = filters.endDate as Date;
  const span = endDate.getTime() - startDate.getTime();
  const previousFilters = {
    ...filters,
    startDate: new Date(startDate.getTime() - span - 1),
    endDate: new Date(startDate.getTime() - 1),
  };

  return getTrafficReportData(websiteId, filters, previousFilters);
}

/** The PDF for figures already loaded. */
export async function renderTrafficReportPdfFromData(
  website: { name: string },
  data: TrafficReportData,
  period: string,
) {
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

/** The PDF for a period: loads the figures, then renders them. */
export async function renderTrafficReportPdf(
  website: { id: string; name: string },
  filters: QueryFilters,
  period: string,
) {
  const data = await loadTrafficReportData(website.id, filters);
  return renderTrafficReportPdfFromData(website, data, period);
}
