'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useActiveTeam } from '@/hooks/use-active-team';
import { api, type PageResult } from '@/lib/api-client';
import { ALL_TEAMS_SCOPE } from '@/lib/scope';

export interface Website {
  id: string;
  name: string;
  domain: string | null;
  userId: string | null;
  teamId: string | null;
  createdAt: string;
  resetAt: string | null;
  shareId: string | null;
  recorderEnabled: boolean;
  replayConfig: ReplayConfig | null;
  errorsEnabled: boolean;
  /** Last characters of the error ingest key, if one exists (the key itself is shown once). */
  errorKeyHint: string | null;
  /** System monitoring retention in days: spans, per-minute and hourly metrics. */
  monitorSpanDays: number;
  monitorMinuteDays: number;
  monitorHourDays: number;
  /** Data retention in days: raw replays, heatmap events and error events. */
  replayDays: number;
  heatmapDays: number;
  errorDays: number;
  user?: { id: string; username: string | null } | null;
  /** Included in the "All teams" scope. */
  team?: { id: string; name: string } | null;
  createUser?: { id: string; username: string | null } | null;
}

export interface ReplayConfig {
  replayEnabled?: boolean;
  heatmapEnabled?: boolean;
  sampleRate?: number;
  heatmapSampleRate?: number;
  maskLevel?: 'strict' | 'moderate';
  maxDuration?: number;
  blockSelector?: string;
  maskTextSelector?: string;
  hideMedia?: boolean;
  excludePaths?: string[];
}

export interface WebsiteListParams {
  search?: string;
  page?: number;
  pageSize?: number;
  /** "All teams" scope only: one team's websites, or `PERSONAL_TEAM_FILTER`. */
  teamId?: string;
}

export const websiteKeys = {
  all: ['websites'] as const,
  list: (scope: string | null, params: WebsiteListParams) =>
    ['websites', 'list', scope, params] as const,
  detail: (websiteId: string) => ['websites', 'detail', websiteId] as const,
};

/**
 * Websites for the current context: the active team's, or the user's own. In the admin-only
 * "All teams" scope, every website (optionally narrowed by `params.teamId`).
 */
export function useWebsites({ teamId: teamFilter, ...params }: WebsiteListParams = {}) {
  const { teamId, allTeams, isPending } = useActiveTeam();

  return useQuery({
    queryKey: websiteKeys.list(
      allTeams ? ALL_TEAMS_SCOPE : teamId,
      allTeams ? { ...params, teamId: teamFilter } : params,
    ),
    queryFn: () =>
      allTeams
        ? api.get<PageResult<Website>>('/admin/websites', {
            orderBy: 'name',
            ...params,
            ...(teamFilter && { teamId: teamFilter }),
          })
        : api.get<PageResult<Website>>(teamId ? `/teams/${teamId}/websites` : '/websites', {
            ...params,
          }),
    enabled: !isPending,
  });
}

export function useWebsite(websiteId: string) {
  return useQuery({
    queryKey: websiteKeys.detail(websiteId),
    queryFn: () => api.get<Website>(`/websites/${websiteId}`),
  });
}

export function useCreateWebsite() {
  const queryClient = useQueryClient();
  const { teamId } = useActiveTeam();

  return useMutation({
    mutationFn: (data: { name: string; domain: string }) =>
      api.post<Website>('/websites', { ...data, teamId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: websiteKeys.all }),
  });
}

export function useUpdateWebsite(websiteId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (
      data: Partial<
        Pick<
          Website,
          | 'name'
          | 'domain'
          | 'replayConfig'
          | 'errorsEnabled'
          | 'monitorSpanDays'
          | 'monitorMinuteDays'
          | 'monitorHourDays'
          | 'replayDays'
          | 'heatmapDays'
          | 'errorDays'
        >
      >,
    ) => api.post<Website>(`/websites/${websiteId}`, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: websiteKeys.all }),
  });
}

export function useDeleteWebsite(websiteId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.del(`/websites/${websiteId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: websiteKeys.all }),
  });
}

export function useResetWebsite(websiteId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.post(`/websites/${websiteId}/reset`),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
