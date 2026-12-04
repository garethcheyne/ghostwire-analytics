import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = {
  $queryRawUnsafe: vi.fn(async () => [{ replays: 2048n, heatmaps: 1024n, errors: 512n }]),
  website: {
    count: vi.fn(async () => 3),
    updateMany: vi.fn(async () => ({ count: 3 })),
  },
};

vi.mock('@/lib/prisma', () => ({ default: { client } }));
vi.mock('@/lib/logger', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/audit', () => ({ audit: vi.fn() }));
vi.mock('@/lib/auth', () => ({ checkAuth: vi.fn() }));

const { checkAuth } = await import('@/lib/auth');
const { audit } = await import('@/lib/audit');
const { GET, POST } = await import('./route');

const URL = 'http://localhost/api/admin/settings/retention';
const admin = { user: { id: 'admin-1', isAdmin: true } };
const member = { user: { id: 'user-1', isAdmin: false } };
const post = (body: unknown) =>
  POST(new Request(URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(checkAuth).mockResolvedValue(admin as any);
});

describe('admin data retention API', () => {
  it('is for administrators only', async () => {
    vi.mocked(checkAuth).mockResolvedValue(member as any);

    expect((await GET(new Request(URL))).status).toBe(401);
    expect((await post({ replayDays: 7 })).status).toBe(401);
    expect(client.website.updateMany).not.toHaveBeenCalled();
  });

  it('reports table sizes and the number of websites', async () => {
    const response = await GET(new Request(URL));

    expect(await response.json()).toEqual({ websites: 3, bytes: { replays: 2048, heatmaps: 1024, errors: 512 } });
    expect(client.$queryRawUnsafe.mock.calls[0]).toEqual([expect.stringContaining("pg_total_relation_size('session_replay')")]);
  });

  it('applies only the given days to every website, audited', async () => {
    const response = await post({ replayDays: 7, errorDays: 30 });

    expect(response.status).toBe(200);
    expect(client.website.updateMany).toHaveBeenCalledWith({
      data: { replayDays: 7, heatmapDays: undefined, errorDays: 30 },
    });
    expect(audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ action: 'admin.retention.apply', details: expect.objectContaining({ websites: 3 }) }),
    );
  });

  it('validates the days', async () => {
    expect((await post({})).status).toBe(400);
    expect((await post({ heatmapDays: 0 })).status).toBe(400);
    expect((await post({ heatmapDays: 4000 })).status).toBe(400);
    expect(client.website.updateMany).not.toHaveBeenCalled();
  });
});
