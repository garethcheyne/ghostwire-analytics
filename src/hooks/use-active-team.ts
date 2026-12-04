'use client';
import { createContext, createElement, useContext } from 'react';
import { authClient } from '@/lib/auth-client';

/**
 * True when an admin chose "All teams" in the switcher. Set by the server layout from the scope
 * cookie (`src/lib/scope.ts`), only for admins.
 */
const AllTeamsContext = createContext(false);

export function AllTeamsProvider({
  allTeams,
  children,
}: {
  allTeams: boolean;
  children: React.ReactNode;
}) {
  return createElement(AllTeamsContext.Provider, { value: allTeams }, children);
}

/** Whether the admin-only "All teams" scope is on. */
export function useAllTeams() {
  return useContext(AllTeamsContext);
}

/**
 * The team chosen in the sidebar switcher, or null for personal context. In the "All teams"
 * scope `allTeams` is true and there's no team (lists come from the admin routes).
 */
export function useActiveTeam() {
  const allTeams = useAllTeams();
  const { data, isPending } = authClient.useActiveOrganization();
  const team = allTeams ? null : (data ?? null);

  return { team, teamId: team?.id ?? null, allTeams, isPending };
}
