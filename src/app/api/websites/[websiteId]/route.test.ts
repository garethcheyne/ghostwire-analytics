import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ default: { client: {} } }));
vi.mock('@/lib/logger', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/audit', () => ({ audit: vi.fn() }));
vi.mock('@/lib/auth', () => ({ checkAuth: vi.fn() }));
vi.mock('@/permissions', () => ({
  canUpdateWebsite: vi.fn(),
  canDeleteWebsite: vi.fn(),
  canViewSharedWebsite: vi.fn(),
}));
vi.mock('@/queries/prisma', () => ({
  getWebsite: vi.fn(async () => ({ id: 'w1', name: 'Shop', replayConfig: null })),
  updateWebsite: vi.fn(async (id: string, data: object) => ({ id, name: 'Shop', ...data })),
  createShare: vi.fn(),
  deleteSharesByEntityId: vi.fn(),
  deleteWebsite: vi.fn(),
  getShareByEntityId: vi.fn(async () => null),
}));

const { checkAuth } = await import('@/lib/auth');
const { audit } = await import('@/lib/audit');
const { canUpdateWebsite } = await import('@/permissions');
const { updateWebsite } = await import('@/queries/prisma');
const { POST } = await import('./route');

const WEBSITE_ID = '11111111-1111-4111-8111-111111111111';
const params = Promise.resolve({ websiteId: WEBSITE_ID });
const post = (body: unknown) =>
  POST(
    new Request(`http://localhost/api/websites/${WEBSITE_ID}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params },
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(checkAuth).mockResolvedValue({ user: { id: 'u1', isAdmin: false } } as any);
  vi.mocked(canUpdateWebsite).mockResolvedValue(true);
});

describe('website data retention settings', () => {
  it('saves replay, heatmap and error days and audits the change', async () => {
    const response = await post({ replayDays: 7, heatmapDays: 30, errorDays: 90 });

    expect(response.status).toBe(200);
    expect(updateWebsite).toHaveBeenCalledWith(
      WEBSITE_ID,
      expect.objectContaining({ replayDays: 7, heatmapDays: 30, errorDays: 90 }),
    );
    expect(audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        action: 'website.update',
        details: { fields: ['replayDays', 'heatmapDays', 'errorDays'] },
      }),
    );
  });

  it('refuses people who cannot update the website', async () => {
    vi.mocked(canUpdateWebsite).mockResolvedValue(false);

    expect((await post({ replayDays: 7 })).status).toBe(401);
    expect(updateWebsite).not.toHaveBeenCalled();
  });

  it.each([0, -1, 3651, 1.5, '14'])('rejects %s days', async value => {
    expect((await post({ errorDays: value })).status).toBe(400);
    expect(updateWebsite).not.toHaveBeenCalled();
  });
});

describe('data retention migration', () => {
  const sql = readFileSync(
    join(process.cwd(), 'prisma/migrations/20261204020000_website_data_retention/migration.sql'),
    'utf8',
  );

  it('sets 14 days on every existing website, within 1..3650', () => {
    for (const column of ['replay_days', 'heatmap_days', 'error_days']) {
      expect(sql).toContain(`"${column}" INTEGER NOT NULL DEFAULT 14`);
      expect(sql).toContain(`CHECK ("${column}" BETWEEN 1 AND 3650)`);
    }
  });

  it('vacuums the retention tables more often', () => {
    for (const table of ['session_replay', 'heatmap_event', 'error_event']) {
      expect(sql).toContain(`ALTER TABLE "${table}" SET (
  autovacuum_vacuum_scale_factor = 0.02`);
    }
  });
});
