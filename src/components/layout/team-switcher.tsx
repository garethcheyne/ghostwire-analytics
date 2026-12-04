'use client';
import { Check, ChevronsUpDown, Layers, User, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { useAllTeams } from '@/hooks/use-active-team';
import { authClient } from '@/lib/auth-client';
import { setAllTeamsScope } from '@/lib/scope';

/**
 * Switches between personal context and a team. Replaces Umami's /teams/:id URL prefix:
 * the choice is stored as the session's active organization. Admins also get "All teams"
 * (every team's and user's items in one view), stored in the scope cookie (`src/lib/scope.ts`).
 */
export function TeamSwitcher({ isAdmin = false }: { isAdmin?: boolean }) {
  const router = useRouter();
  const { isMobile } = useSidebar();
  const allTeams = useAllTeams();
  const { data: teams } = authClient.useListOrganizations();
  const { data: activeTeam } = authClient.useActiveOrganization();

  async function select(organizationId: string | null, all = false) {
    await authClient.organization.setActive({ organizationId });
    setAllTeamsScope(all);
    router.refresh();
  }

  const current = allTeams ? null : activeTeam;
  const Icon = allTeams ? Layers : current ? Users : User;
  const label = allTeams ? 'All teams' : (current?.name ?? 'Personal');

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton variant="outline" className="data-open:bg-sidebar-accent">
              <Icon />
              <span>{label}</span>
              <ChevronsUpDown className="ml-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
            align="start"
            side={isMobile ? 'bottom' : 'right'}
          >
            <DropdownMenuGroup>
              {isAdmin && (
                <DropdownMenuItem onSelect={() => select(null, true)}>
                  <Layers />
                  All teams
                  {allTeams && <Check className="ml-auto" />}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => select(null)}>
                <User />
                Personal
                {!allTeams && !current && <Check className="ml-auto" />}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            {teams && teams.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Teams</DropdownMenuLabel>
                <DropdownMenuGroup>
                  {teams.map(team => (
                    <DropdownMenuItem key={team.id} onSelect={() => select(team.id)}>
                      <Users />
                      {team.name}
                      {current?.id === team.id && <Check className="ml-auto" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => router.push('/settings/teams')}>
                Manage teams
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
