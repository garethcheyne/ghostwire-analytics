import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { AllTeamsProvider } from '@/hooks/use-active-team';

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  setActive: vi.fn(async () => ({})),
  activeTeam: null as { id: string; name: string } | null,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() }),
}));
vi.mock('@/components/ui/sidebar', () => ({
  SidebarMenu: ({ children }: any) => <ul>{children}</ul>,
  SidebarMenuItem: ({ children }: any) => <li>{children}</li>,
  SidebarMenuButton: ({ children, variant: _variant, ...props }: any) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  useSidebar: () => ({ isMobile: false }),
}));
vi.mock('@/lib/auth-client', () => ({
  authClient: {
    useListOrganizations: () => ({ data: [{ id: 'team-a', name: 'Team A' }] }),
    useActiveOrganization: () => ({ data: mocks.activeTeam, isPending: false }),
    organization: { setActive: mocks.setActive },
  },
}));

const { TeamSwitcher } = await import('./team-switcher');

function open() {
  const trigger = screen.getAllByRole('button')[0];
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
}

beforeEach(() => {
  mocks.activeTeam = null;
  mocks.refresh.mockClear();
  mocks.setActive.mockClear();
  document.cookie = 'gwa_scope=; path=/; max-age=0';
});

test('non-admins never see "All teams"', () => {
  render(<TeamSwitcher isAdmin={false} />);
  open();

  const items = screen.getAllByRole('menuitem').map(item => item.textContent);
  expect(items).toEqual(['Personal', 'Team A', 'Manage teams']);
  expect(screen.queryByText('All teams')).not.toBeInTheDocument();
});

test('admins get "All teams" first, and choosing it sets the scope with no active team', async () => {
  render(<TeamSwitcher isAdmin />);
  open();

  const items = screen.getAllByRole('menuitem').map(item => item.textContent);
  expect(items[0]).toBe('All teams');
  expect(items[1]).toBe('Personal');

  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: 'All teams' }));
  });

  expect(mocks.setActive).toHaveBeenCalledWith({ organizationId: null });
  expect(document.cookie).toContain('gwa_scope=all');
  expect(mocks.refresh).toHaveBeenCalled();
});

test('in the All teams scope the trigger says so, and picking a team clears it', async () => {
  mocks.activeTeam = { id: 'team-a', name: 'Team A' };
  document.cookie = 'gwa_scope=all; path=/';
  render(
    <AllTeamsProvider allTeams>
      <TeamSwitcher isAdmin />
    </AllTeamsProvider>,
  );

  expect(screen.getAllByRole('button')[0]).toHaveTextContent('All teams');
  open();

  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: 'Team A' }));
  });

  expect(mocks.setActive).toHaveBeenCalledWith({ organizationId: 'team-a' });
  expect(document.cookie).not.toContain('gwa_scope=all');
});
