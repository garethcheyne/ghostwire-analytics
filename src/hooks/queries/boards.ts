'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useActiveTeam } from '@/hooks/use-active-team';
import { api, type PageResult } from '@/lib/api-client';
import { ALL_TEAMS_SCOPE } from '@/lib/scope';
import type { BoardParameters } from '@/lib/types';

export interface BoardSummary {
  id: string;
  name: string;
  description: string;
  type: string;
  userId: string | null;
  teamId: string | null;
  parameters: BoardParameters;
  /** Included in the "All teams" scope. */
  user?: { id: string; username: string | null } | null;
  team?: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string | null;
}

const keys = {
  all: ['boards'] as const,
  list: (scope: string | null, search: string, teamFilter?: string) =>
    ['boards', 'list', scope, search, teamFilter] as const,
  detail: (boardId: string) => ['boards', boardId] as const,
  dashboard: ['boards', 'dashboard'] as const,
};

/**
 * Boards for the current context: the active team's, or the user's own. In the admin-only
 * "All teams" scope, every board (optionally narrowed to one team or `PERSONAL_TEAM_FILTER`).
 */
export function useBoards(search = '', teamFilter?: string) {
  const { teamId, allTeams, isPending } = useActiveTeam();

  return useQuery({
    queryKey: keys.list(
      allTeams ? ALL_TEAMS_SCOPE : teamId,
      search,
      allTeams ? teamFilter : undefined,
    ),
    queryFn: () =>
      allTeams
        ? api.get<PageResult<BoardSummary>>('/admin/boards', {
            search,
            pageSize: 100,
            orderBy: 'name',
            ...(teamFilter && { teamId: teamFilter }),
          })
        : api.get<PageResult<BoardSummary>>(teamId ? `/teams/${teamId}/boards` : '/boards', {
            search,
            pageSize: 100,
          }),
    enabled: !isPending,
  });
}

export function useBoard(boardId: string) {
  return useQuery({
    queryKey: keys.detail(boardId),
    queryFn: () => api.get<BoardSummary>(`/boards/${boardId}`),
  });
}

export function useCreateBoard() {
  const queryClient = useQueryClient();
  const { teamId } = useActiveTeam();

  return useMutation({
    mutationFn: (data: { name: string; description?: string }) =>
      api.post<BoardSummary>('/boards', {
        ...data,
        type: 'mixed',
        parameters: { rows: [] },
        ...(teamId && { teamId }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useSaveBoard(boardId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: { name?: string; description?: string; parameters?: BoardParameters }) =>
      api.post<BoardSummary>(`/boards/${boardId}`, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

export function useDeleteBoard() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (boardId: string) => api.del(`/boards/${boardId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  });
}

/** Your personal dashboard (a board stored under your user id). */
export function useDashboard() {
  return useQuery({
    queryKey: keys.dashboard,
    queryFn: () => api.get<BoardSummary | null>('/dashboard'),
  });
}

export function useSaveDashboard() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (parameters: BoardParameters) =>
      api.post<BoardSummary>('/dashboard', { name: 'Dashboard', parameters }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.dashboard }),
  });
}
