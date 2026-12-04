'use client';
import { AppShell, useSidebar } from '@/components/app-shell';
import { AllTeamsProvider } from '@/hooks/use-active-team';
import { cn } from '@/lib/utils';
import { getNavForPath, mobileTabs } from './nav-config';
import { TeamSwitcher } from './team-switcher';
import { type HeaderUser, UserMenu } from './user-menu';

/**
 * The app frame for signed-in pages. A client component because the nav carries icon components,
 * which can't be passed from the server layout.
 */
export function Shell({
  user,
  version,
  defaultOpen,
  allTeams,
  children,
}: {
  user: HeaderUser;
  version: string;
  defaultOpen: boolean;
  /** The admin-only "All teams" scope (see `src/lib/scope.ts`). */
  allTeams: boolean;
  children: React.ReactNode;
}) {
  return (
    <AllTeamsProvider allTeams={allTeams}>
      <AppShell
        product={{
          name: 'Ghostwire Analytics',
          line: 'Analytics',
          logo: '/logo.png',
          logoLight: '/logo-black.png',
          href: '/websites',
        }}
        nav={getNavForPath}
        mobileTabs={mobileTabs}
        version={version}
        sidebarTop={<SidebarTeamSwitcher isAdmin={user.isAdmin} />}
        userMenu={<UserMenu user={user} />}
        defaultOpen={defaultOpen}
        mainClassName="flex flex-col gap-6"
      >
        {children}
      </AppShell>
    </AllTeamsProvider>
  );
}

/**
 * The team switcher under the logo, lined up with the menu below it: the menu's inset on phones,
 * centred over the icons when collapsed, and clear of the collapse button when expanded.
 */
function SidebarTeamSwitcher({ isAdmin }: { isAdmin: boolean }) {
  const { isMobile, state } = useSidebar();

  return (
    <div className={cn('pt-4', isMobile ? 'px-3' : state === 'collapsed' ? 'px-4' : 'pr-4 pl-2')}>
      <TeamSwitcher isAdmin={isAdmin} />
    </div>
  );
}
