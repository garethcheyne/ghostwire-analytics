'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

export type ScheduleFrequency = 'weekly' | 'monthly';

export interface ReportSchedule {
  id: string;
  frequency: ScheduleFrequency;
  hour: number;
  timeZone: string;
  recipients: string[];
  enabled: boolean;
  lastSentAt: string | null;
  lastError: string | null;
  nextSendAt: string | null;
  /** A period is waiting to be sent (at the next check, within 10 minutes). */
  due: boolean;
}

export type ReportScheduleInput = Pick<
  ReportSchedule,
  'frequency' | 'hour' | 'timeZone' | 'recipients' | 'enabled'
>;

const key = (websiteId: string) => ['report-schedules', websiteId] as const;

export function useReportSchedules(websiteId: string, enabled = true) {
  return useQuery({
    queryKey: key(websiteId),
    queryFn: () =>
      api.get<{ data: ReportSchedule[]; emailConfigured: boolean; message: string | null }>(
        `/websites/${websiteId}/report-schedules`,
      ),
    enabled,
  });
}

export function useSaveReportSchedule(websiteId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...input }: ReportScheduleInput & { id?: string }) =>
      api.post<ReportSchedule>(
        id
          ? `/websites/${websiteId}/report-schedules/${id}`
          : `/websites/${websiteId}/report-schedules`,
        input,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key(websiteId) }),
  });
}

export function useDeleteReportSchedule(websiteId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.del(`/websites/${websiteId}/report-schedules/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key(websiteId) }),
  });
}

export function useSendReportNow(websiteId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) =>
      api.post<{ ok: boolean; error?: string }>(
        `/websites/${websiteId}/report-schedules/${id}/send`,
        {},
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key(websiteId) }),
  });
}

/** The PDF a schedule would send, for the latest finished period (a plain download link). */
export function reportPreviewUrl(
  websiteId: string,
  input: Pick<ReportSchedule, 'frequency' | 'timeZone'>,
) {
  const query = new URLSearchParams({ frequency: input.frequency, timeZone: input.timeZone });
  return `/api/websites/${websiteId}/report-schedules/preview?${query}`;
}

/** Saves the site's report email message (HTML; the server sanitizes it and returns what it kept). */
export function useSaveReportMessage(websiteId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (html: string | null) =>
      api.post<{ message: string | null }>(`/websites/${websiteId}/report-schedules/message`, {
        html,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key(websiteId) }),
  });
}

export interface ReportEmailPreview {
  subject: string;
  html: string;
  text: string;
}

/**
 * The email a schedule would send now. `html` previews an unsaved draft of the message; left out,
 * the saved one is used.
 */
export function useReportEmailPreview(
  websiteId: string,
  input: Pick<ReportSchedule, 'frequency' | 'timeZone'> & { html?: string | null },
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['report-email-preview', websiteId, input] as const,
    queryFn: () =>
      api.post<ReportEmailPreview>(`/websites/${websiteId}/report-schedules/email-preview`, input),
    enabled,
    staleTime: 0,
    gcTime: 0,
  });
}
