/**
 * The admin-only "All teams" scope: `/api/admin/websites` and `/api/admin/boards` list every
 * team's and user's items for admins and refuse everyone else, while the personal and team list
 * routes keep returning only what they did before. Real routes, permissions and queries over an
 * in-memory Prisma stand-in.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TEAM_A = '00000000-0000-4000-8000-00000000000a';
const TEAM_B = '00000000-0000-4000-8000-00000000000b';

const websites = [
  { id: 'w-admin', name: 'Admin site', domain: 'admin.test', userId: 'admin-1', teamId: null },
  { id: 'w-alice', name: 'Alice site', domain: 'alice.test', userId: 'alice', teamId: null },
  { id: 'w-team-a', name: 'Team A site', domain: 'a.test', userId: null, teamId: TEAM_A },
  { id: 'w-team-b', name: 'Team B site', domain: 'b.test', userId: null, teamId: TEAM_B },
  {
    id: 'w-deleted',
    name: 'Deleted site',
    domain: 'gone.test',
    userId: null,
    teamId: TEAM_A,
    deletedAt: new Date('2026-01-01'),
  },
].map(website => ({ deletedAt: null, createdAt: new Date('2026-01-01'), ...website }));

const boards = [
  { id: 'b-alice', name: 'Alice board', userId: 'alice', teamId: null, type: 'mixed' },
  { id: 'b-team-a', name: 'Team A board', userId: null, teamId: TEAM_A, type: 'mixed' },
  { id: 'b-team-b', name: 'Team B board', userId: null, teamId: TEAM_B, type: 'mixed' },
  { id: 'alice', name: 'Dashboard', userId: 'alice', teamId: null, type: 'dashboard' },
].map(board => ({ description: '', createdAt: new Date('2026-01-01'), ...board }));

// Alice is a member of team A only.
const members = [{ organizationId: TEAM_A, userId: 'alice', role: 'member' }];

/** Enough of Prisma's `where` for these queries: equality, null, not, contains, AND/OR. */
function matches(item: Record<string, any>, where: Record<string, any> = {}): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === 'AND') return [value].flat().every(part => matches(item, part));
    if (key === 'OR') return value.some((part: any) => matches(item, part));
    if (value === null) return item[key] == null;
    if (typeof value === 'object' && !(value instanceof Date)) {
      if ('not' in value) return item[key] !== value.not;
      if ('contains' in value) {
        return String(item[key] ?? '')
          .toLowerCase()
          .includes(String(value.contains).toLowerCase());
      }
      return matches(item[key] ?? {}, value);
    }
    return item[key] === value;
  });
}

const tables: Record<string, Record<string, any>[]> = { website: websites, board: boards };

vi.mock('@/lib/prisma', () => ({
  default: {
    client: {
      member: {
        findFirst: vi.fn(
          async ({ where }: any) => members.find(member => matches(member, where)) ?? null,
        ),
      },
      share: { findMany: vi.fn(async () => []) },
    },
    getSearchParameters: (search: string | undefined, fields: Record<string, string>[]) =>
      search
        ? {
            AND: {
              OR: fields.map(field => {
                const [[key, op]] = Object.entries(field);
                return { [key]: { [op]: search } };
              }),
            },
          }
        : undefined,
    pagedQuery: vi.fn(async (model: string, criteria: any, filters: any = {}) => {
      const data = tables[model].filter(item => matches(item, criteria.where));
      return { data, count: data.length, page: 1, pageSize: filters.pageSize, search: undefined };
    }),
  },
  getSchema: () => null,
}));
vi.mock('@/lib/auth', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  checkAuth: vi.fn(),
}));

const { checkAuth } = await import('@/lib/auth');
const prisma = (await import('@/lib/prisma')).default as any;
const adminWebsites = await import('./websites/route');
const adminBoards = await import('./boards/route');
const myWebsites = await import('../websites/route');
const teamWebsites = await import('../teams/[teamId]/websites/route');
const myBoards = await import('../boards/route');
const teamBoards = await import('../teams/[teamId]/boards/route');

const admin = { user: { id: 'admin-1', role: 'admin', isAdmin: true } };
const alice = { user: { id: 'alice', role: 'user', isAdmin: false } };

const get = (path: string) => new Request(`http://localhost/api${path}`);
const ids = async (response: Response) =>
  ((await response.json()).data as { id: string }[]).map(item => item.id).sort();
const teamParams = (teamId: string) => ({ params: Promise.resolve({ teamId }) });

beforeEach(() => {
  vi.mocked(checkAuth).mockResolvedValue(admin as any);
  prisma.pagedQuery.mockClear();
});

describe('All teams scope: admin list routes', () => {
  it('refuses non-admins and share-token requests', async () => {
    for (const auth of [alice, { user: null, shareToken: { websiteId: 'w-alice' } }]) {
      vi.mocked(checkAuth).mockResolvedValue(auth as any);

      expect((await adminWebsites.GET(get('/admin/websites'))).status).toBe(401);
      expect((await adminBoards.GET(get('/admin/boards'))).status).toBe(401);
    }
    expect(prisma.pagedQuery).not.toHaveBeenCalled();
  });

  it('lists every team and user website for admins, without deleted ones', async () => {
    const response = await adminWebsites.GET(get('/admin/websites'));

    expect(response.status).toBe(200);
    expect(await ids(response)).toEqual(['w-admin', 'w-alice', 'w-team-a', 'w-team-b']);
  });

  it('includes the owner and team for the Team / owner column', async () => {
    await adminWebsites.GET(get('/admin/websites'));

    const { include } = prisma.pagedQuery.mock.calls[0][1];
    expect(include.user).toBeTruthy();
    expect(include.team).toBeTruthy();
  });

  it('filters by team, or to personal websites', async () => {
    expect(await ids(await adminWebsites.GET(get(`/admin/websites?teamId=${TEAM_A}`)))).toEqual([
      'w-team-a',
    ]);
    expect(await ids(await adminWebsites.GET(get('/admin/websites?teamId=personal')))).toEqual([
      'w-admin',
      'w-alice',
    ]);
    expect(await ids(await adminWebsites.GET(get('/admin/websites?search=team b')))).toEqual([
      'w-team-b',
    ]);
  });

  it('rejects a team filter that is neither a team id nor "personal"', async () => {
    expect((await adminWebsites.GET(get('/admin/websites?teamId=nope'))).status).toBe(400);
    expect((await adminBoards.GET(get('/admin/boards?teamId=nope'))).status).toBe(400);
  });

  it('lists every team and user board for admins, without personal dashboards', async () => {
    const response = await adminBoards.GET(get('/admin/boards'));

    expect(response.status).toBe(200);
    expect(await ids(response)).toEqual(['b-alice', 'b-team-a', 'b-team-b']);
    expect(await ids(await adminBoards.GET(get(`/admin/boards?teamId=${TEAM_B}`)))).toEqual([
      'b-team-b',
    ]);
    expect(await ids(await adminBoards.GET(get('/admin/boards?teamId=personal')))).toEqual([
      'b-alice',
    ]);
  });
});

describe('Personal and team routes are unchanged', () => {
  beforeEach(() => {
    vi.mocked(checkAuth).mockResolvedValue(alice as any);
  });

  it('personal lists show only your own websites and boards', async () => {
    expect(await ids(await myWebsites.GET(get('/websites')))).toEqual(['w-alice']);
    expect(await ids(await myBoards.GET(get('/boards')))).toEqual(['b-alice']);
  });

  it('team lists show only that team, for its members', async () => {
    expect(await ids(await teamWebsites.GET(get(`/teams/${TEAM_A}/websites`), teamParams(TEAM_A)))).toEqual([
      'w-team-a',
    ]);
    expect(await ids(await teamBoards.GET(get(`/teams/${TEAM_A}/boards`), teamParams(TEAM_A)))).toEqual([
      'b-team-a',
    ]);
  });

  it('team lists refuse non-members', async () => {
    expect((await teamWebsites.GET(get(`/teams/${TEAM_B}/websites`), teamParams(TEAM_B))).status).toBe(401);
    expect((await teamBoards.GET(get(`/teams/${TEAM_B}/boards`), teamParams(TEAM_B))).status).toBe(401);
  });

  it("an admin's personal list is still only their own websites", async () => {
    vi.mocked(checkAuth).mockResolvedValue(admin as any);

    expect(await ids(await myWebsites.GET(get('/websites')))).toEqual(['w-admin']);
  });
});
