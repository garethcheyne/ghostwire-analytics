import { beforeEach, describe, expect, it, vi } from 'vitest';

const executeRawUnsafe = vi.fn();
const warn = vi.fn();

vi.mock('@/lib/prisma', () => ({ default: { client: { $executeRawUnsafe: executeRawUnsafe } } }));
vi.mock('@/lib/logger', () => ({ log: { info: vi.fn(), warn, error: vi.fn() } }));

const { legacyRetentionEnv, runRetention, RETENTION_SQL, startRetentionSchedule } = await import('./retention');

const statements = () => executeRawUnsafe.mock.calls.map(([sql]) => String(sql));

beforeEach(() => {
  vi.clearAllMocks();
  executeRawUnsafe.mockResolvedValue(0);
});

describe('retention SQL', () => {
  it.each([
    ['replays', 'session_replay', 'replay_days'],
    ['heatmaps', 'heatmap_event', 'heatmap_days'],
    ['errorEvents', 'error_event', 'error_days'],
  ] as const)('%s: per-website lateral batches, oldest first, on the site\'s own days', (key, table, days) => {
    const sql = RETENTION_SQL[key];
    expect(sql).toContain(`delete from ${table} where ctid = any`);
    expect(sql).toContain('cross join lateral');
    expect(sql).toContain('t.website_id = w.website_id');
    expect(sql).toContain(`make_interval(days => w.${days})`);
    // what lets Postgres walk the (website_id, created_at) index from the oldest row
    expect(sql).toContain('order by t.created_at');
    expect(sql.match(/limit \$1/g)).toHaveLength(2);
  });

  it('never deletes saved replays', () => {
    expect(RETENTION_SQL.replays).toContain('not exists');
    expect(RETENTION_SQL.replays).toContain('session_replay_saved');
    expect(RETENTION_SQL.replays).toContain('s.visit_id = t.visit_id');
    expect(RETENTION_SQL.heatmaps).not.toContain('session_replay_saved');
  });

  it('removes only empty, not ignored error groups past the site\'s error days', () => {
    expect(RETENTION_SQL.errorGroups).toContain('delete from error_group');
    expect(RETENTION_SQL.errorGroups).toContain('make_interval(days => w.error_days)');
    expect(RETENTION_SQL.errorGroups).toContain("g.status <> 'ignored'");
    expect(RETENTION_SQL.errorGroups).toContain('not exists (select 1 from error_event');
  });

  it('never touches traffic tables', () => {
    for (const sql of Object.values(RETENTION_SQL)) {
      expect(sql).not.toMatch(/delete from (website_event|session|event_data|session_data)\b/);
    }
  });
});

describe('runRetention', () => {
  it('repeats each table until a short batch and reports counts per table', async () => {
    // replays: full batch, full batch, short; heatmaps: short; error events: full, short; groups: 3
    executeRawUnsafe
      .mockResolvedValueOnce(5000)
      .mockResolvedValueOnce(5000)
      .mockResolvedValueOnce(7)
      .mockResolvedValueOnce(40)
      .mockResolvedValueOnce(5000)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(3);

    expect(await runRetention()).toEqual({ replays: 10007, heatmaps: 40, errorEvents: 5001, errorGroups: 3 });

    const sql = statements();
    expect(sql).toHaveLength(7);
    expect(sql.slice(0, 3).every(s => s.includes('delete from session_replay '))).toBe(true);
    expect(sql[3]).toContain('delete from heatmap_event ');
    expect(sql[4]).toContain('delete from error_event ');
    expect(sql[6]).toContain('delete from error_group');
    // batch size is a bound parameter
    expect(executeRawUnsafe.mock.calls[0][1]).toBe(5000);
  });

  it('runs every table once when there is nothing to delete', async () => {
    expect(await runRetention()).toEqual({ replays: 0, heatmaps: 0, errorEvents: 0, errorGroups: 0 });
    expect(executeRawUnsafe).toHaveBeenCalledTimes(4);
  });
});

describe('legacy environment variables', () => {
  it('lists the ones still set', () => {
    expect(legacyRetentionEnv({})).toEqual([]);
    expect(legacyRetentionEnv({ DATA_RETENTION_DAYS: '30', HEATMAP_RETENTION_DAYS: ' ', LOG_RETENTION_DAYS: '5' })).toEqual([
      'DATA_RETENTION_DAYS',
    ]);
  });

  it('warns once at start that they are ignored', () => {
    vi.useFakeTimers();
    vi.stubEnv('DATA_RETENTION_DAYS', '30');
    try {
      startRetentionSchedule();
      startRetentionSchedule();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        'config.retention_env',
        expect.objectContaining({ variables: ['DATA_RETENTION_DAYS'] }),
      );
    } finally {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    }
  });
});
