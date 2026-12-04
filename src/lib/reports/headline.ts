/*
 * The headline figures of the traffic report: shared by the PDF's "At a glance" tiles and the
 * figures row in the report email, so both always say the same thing about the same numbers.
 */
import type { TrafficReportData } from './traffic-data';

export const formatNumber = (value: number) => Math.round(value).toLocaleString('en-GB');

export const formatPercent = (value: number) => `${Math.round(value * 100)}%`;

export function formatDuration(seconds: number) {
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  return minutes ? `${minutes}m ${total % 60}s` : `${total}s`;
}

/** 'up' is good news and 'down' bad news, whichever way the number moved. */
export type Direction = 'up' | 'down' | 'flat';

export interface Change {
  /** e.g. "+12% on last period". */
  delta?: string;
  direction?: Direction;
  /** The rounded change in percent, or null when there is nothing to compare with. */
  change?: number | null;
}

/**
 * The change against the previous period, and whether that change is good news. Returned
 * together because "down 12%" is an improvement for bounce rate and a problem for visitors: the
 * arrow has to know which measure it is on.
 */
export function delta(
  current: number,
  previous: number,
  { lowerIsBetter = false }: { lowerIsBetter?: boolean } = {},
): Change {
  if (!previous) {
    return current ? { delta: 'no comparison', direction: 'flat', change: null } : { change: null };
  }

  const change = Math.round(((current - previous) / previous) * 100);
  if (change === 0) return { delta: 'level on last period', direction: 'flat', change: 0 };

  const better = lowerIsBetter ? change < 0 : change > 0;

  return {
    delta: `${change > 0 ? '+' : ''}${change}% on last period`,
    direction: better ? 'up' : 'down',
    change,
  };
}

export interface HeadlineFigure extends Change {
  key: 'visitors' | 'views' | 'visits' | 'bounceRate' | 'visitTime';
  label: string;
  value: string;
}

/** Visitors, page views, visits, bounce rate and average visit, with their changes. */
export function headlineFigures(data: TrafficReportData): HeadlineFigure[] {
  return [
    {
      key: 'visitors',
      label: 'Visitors',
      value: formatNumber(data.visitors),
      ...delta(data.visitors, data.previous.visitors),
    },
    {
      key: 'views',
      label: 'Page views',
      value: formatNumber(data.views),
      ...delta(data.views, data.previous.views),
    },
    {
      key: 'visits',
      label: 'Visits',
      value: formatNumber(data.visits),
      ...delta(data.visits, data.previous.visits),
    },
    {
      key: 'bounceRate',
      label: 'Bounce rate',
      value: formatPercent(data.bounceRate),
      ...delta(data.bounceRate, data.previous.bounceRate, { lowerIsBetter: true }),
    },
    // The previous period's visit time isn't collected, so this one carries no change.
    { key: 'visitTime', label: 'Avg. visit', value: formatDuration(data.visitTime) },
  ];
}
