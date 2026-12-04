import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { TwoFactorGate } from '@/components/auth/two-factor-gate';
import { Shell } from '@/components/layout/shell';
import { auth } from '@/lib/better-auth';
import { ROLES } from '@/lib/auth-roles';
import { ALL_TEAMS_SCOPE, SCOPE_COOKIE } from '@/lib/scope';
import { isTwoFactorRequired } from '@/lib/two-factor-policy';
import { SIDEBAR_COOKIE } from '@/components/app-shell/types';

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    redirect('/login');
  }

  const { user } = session;
  // The sidebar's collapsed state, so the first render matches.
  const cookieStore = await cookies();
  const sidebarOpen = cookieStore.get(SIDEBAR_COOKIE)?.value !== 'false';
  const isAdmin = user.role === ROLES.admin;
  // The admin-only "All teams" scope; ignored for everyone else.
  const allTeams = isAdmin && cookieStore.get(SCOPE_COOKIE)?.value === ALL_TEAMS_SCOPE;
  const mustSetUpTwoFactor = !user.twoFactorEnabled && (await isTwoFactorRequired(user));

  return (
    <Shell
      user={{
        name: user.name,
        username: user.displayUsername ?? user.username,
        email: user.email,
        image: user.image,
        isAdmin,
      }}
      version={process.env.APP_VERSION ?? 'dev'}
      defaultOpen={sidebarOpen}
      allTeams={allTeams}
    >
      {children}
      <TwoFactorGate required={mustSetUpTwoFactor} />
    </Shell>
  );
}
