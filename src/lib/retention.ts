/*
 * Deletes raw replay, heatmap and error data past each website's own retention, every hour:
 *   website.replay_days    replay recordings (saved replays are always kept)
 *   website.heatmap_days   heatmap clicks and scrolls
 *   website.error_days     error events (groups go once empty, unless ignored)
 * Each defaults to 14 days and is set in Website settings › Data. Page views, events, visitor
 * sessions and session data aren't touched: traffic is kept long-term.
 *
 * The DATA_RETENTION_DAYS / REPLAY_ / HEATMAP_ / ERROR_RETENTION_DAYS environment variables that
 * used to drive this are no longer read; a warning is logged at start when one is still set.
 */
import { log } from '@/lib/logger';
import prisma from '@/lib/prisma';

const BATCH_SIZE = 5000;
const INTERVAL_MS = 60 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 5 * 60 * 1000;

export const DATA_RETENTION_DEFAULT_DAYS = 14;
export const DATA_RETENTION_MAX_DAYS = 3650;

/** Environment variables from before retention was a per-website setting. */
export const LEGACY_RETENTION_ENV = [
  'DATA_RETENTION_DAYS',
  'REPLAY_RETENTION_DAYS',
  'HEATMAP_RETENTION_DAYS',
  'ERROR_RETENTION_DAYS',
] as const;

/** The legacy retention variables that are set (and now ignored). */
export function legacyRetentionEnv(env: Record<string, string | undefined> = process.env) {
  return LEGACY_RETENTION_ENV.filter(name => (env[name] ?? '').trim() !== '');
}

/** Runs a batched delete until it removes fewer than a batch; returns the rows removed. */
async function deleteInBatches(sql: string) {
  let total = 0;

  for (;;) {
    const deleted = await prisma.client.$executeRawUnsafe(sql, BATCH_SIZE);
    total += deleted;
    if (deleted < BATCH_SIZE) return total;
  }
}

/**
 * One batch of rows past each website's retention, oldest first, deleted by ctid. The same shape as
 * monitoring retention (src/lib/monitoring/schedule.ts, see its comment): the lateral subquery runs
 * per website, so its cutoff is a single value the planner can push into the
 * `(website_id, created_at)` index, and `order by created_at` walks that index from the oldest row.
 * A plain `created_at < cutoff` (or a join taking the cutoff from the website row) can't use it.
 * Table and column names are fixed below, never user input.
 */
function expiredBatchSql(table: string, days: string, extra = '') {
  return `
    delete from ${table} where ctid = any(array(
      select x.ctid from website w
      cross join lateral (
        select t.ctid from ${table} t
        where t.website_id = w.website_id
          and t.created_at < now() - make_interval(days => w.${days})${extra}
        order by t.created_at
        limit $1) x
      limit $1))`;
}

// Saved replays are kept forever: skip chunks of any visit that was saved.
const NOT_SAVED = `
          and not exists (
            select 1 from session_replay_saved s
            where s.website_id = t.website_id and s.visit_id = t.visit_id)`;

export const RETENTION_SQL = {
  replays: expiredBatchSql('session_replay', 'replay_days', NOT_SAVED),
  heatmaps: expiredBatchSql('heatmap_event', 'heatmap_days'),
  errorEvents: expiredBatchSql('error_event', 'error_days'),
  // Ignored groups stay, so an ignored error doesn't come back as new.
  errorGroups: `
    delete from error_group g using website w
    where w.website_id = g.website_id
      and g.last_seen < now() - make_interval(days => w.error_days)
      and g.status <> 'ignored'
      and not exists (select 1 from error_event e where e.error_group_id = g.error_group_id)`,
} as const;

/** Deletes replay, heatmap and error data past each website's retention. Returns rows removed per table. */
export async function runRetention() {
  const replays = await deleteInBatches(RETENTION_SQL.replays);
  const heatmaps = await deleteInBatches(RETENTION_SQL.heatmaps);
  const errorEvents = await deleteInBatches(RETENTION_SQL.errorEvents);
  const errorGroups = await prisma.client.$executeRawUnsafe(RETENTION_SQL.errorGroups);

  return { replays, heatmaps, errorEvents, errorGroups };
}

const STARTED = Symbol.for('ghostwire.retention.schedule');

/** Runs retention every hour, the first time 5 minutes after start. Always on. */
export function startRetentionSchedule() {
  const store = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (store[STARTED]) return;
  store[STARTED] = true;

  const legacy = legacyRetentionEnv();
  if (legacy.length) {
    log.warn('config.retention_env', {
      message:
        'Retention is now a per-site setting (Website settings › Data retention); these variables are ignored.',
      variables: legacy,
    });
  }

  const run = async () => {
    try {
      const removed = await runRetention();
      if (Object.values(removed).some(Boolean)) {
        log.info('retention.removed', removed);
      }
    } catch (error) {
      log.error('retention.failed', { error });
    }
  };

  setTimeout(() => {
    void run();
    setInterval(run, INTERVAL_MS).unref?.();
  }, FIRST_RUN_DELAY_MS).unref?.();
}
