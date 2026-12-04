'use client';
import { useQuery } from '@tanstack/react-query';
import { useActiveTeam } from '@/hooks/use-active-team';
import { api, type PageResult } from '@/lib/api-client';
import type { BoardEntityType } from '@/lib/boards';
import { ALL_TEAMS_SCOPE } from '@/lib/scope';

export interface BoardEntity {
  id: string;
  name: string;
  type: BoardEntityType;
}

/**
 * Websites, links and pixels in the current context, for picking what a widget shows. In the
 * admin-only "All teams" scope: every website, and your own links and pixels.
 */
export function useBoardEntities({ enabled = true }: { enabled?: boolean } = {}) {
  const { teamId, allTeams, isPending } = useActiveTeam();

  return useQuery({
    queryKey: ['boards', 'entities', allTeams ? ALL_TEAMS_SCOPE : teamId],
    enabled: enabled && !isPending,
    queryFn: async () => {
      const base = teamId ? `/teams/${teamId}` : '';
      const list = (path: string, params: Record<string, string | number> = {}) =>
        api
          .get<PageResult<{ id: string; name: string }>>(path, { pageSize: 200, ...params })
          .then(result => result.data)
          .catch(() => []);
      const [websites, links, pixels] = await Promise.all([
        allTeams ? list('/admin/websites', { orderBy: 'name' }) : list(`${base}/websites`),
        list(`${base}/links`),
        list(`${base}/pixels`),
      ]);

      return [
        ...websites.map(item => ({ id: item.id, name: item.name, type: 'website' as const })),
        ...links.map(item => ({ id: item.id, name: item.name, type: 'link' as const })),
        ...pixels.map(item => ({ id: item.id, name: item.name, type: 'pixel' as const })),
      ];
    },
  });
}
