-- Per-website retention for raw session replays, heatmap events and error events
-- (src/lib/retention.ts, hourly). Replaces the install-wide DATA_RETENTION_DAYS / REPLAY_ /
-- HEATMAP_ / ERROR_RETENTION_DAYS environment variables. Page views, events and visitor sessions
-- are not affected, and saved replays are never deleted.
--
-- The NOT NULL DEFAULT 14 sets every existing website to 14 days. On Postgres 11+ adding a column
-- with a constant default is a catalog-only change (no table rewrite); the CHECK constraints are
-- validated against the website table, which is small.
ALTER TABLE "website"
ADD COLUMN     "replay_days" INTEGER NOT NULL DEFAULT 14,
ADD COLUMN     "heatmap_days" INTEGER NOT NULL DEFAULT 14,
ADD COLUMN     "error_days" INTEGER NOT NULL DEFAULT 14;

-- Prisma doesn't model CHECK constraints (and leaves them alone); the API validates the same range.
ALTER TABLE "website"
ADD CONSTRAINT "website_replay_days_check" CHECK ("replay_days" BETWEEN 1 AND 3650),
ADD CONSTRAINT "website_heatmap_days_check" CHECK ("heatmap_days" BETWEEN 1 AND 3650),
ADD CONSTRAINT "website_error_days_check" CHECK ("error_days" BETWEEN 1 AND 3650);

-- No new indexes: the per-website batched deletes walk the existing (website_id, created_at)
-- indexes on session_replay, heatmap_event and error_event, and error_group cleanup uses
-- (website_id, last_seen) plus error_event's (error_group_id, created_at).

-- Retention now deletes a slice of these tables every hour. Vacuum them far more often than
-- Postgres's default (20% of the table dead), as 20261204000000_monitor_autovacuum does for
-- monitoring, so dead index entries at the old end of (website_id, created_at) don't pile up in
-- front of every retention batch. Storage parameters only: no data or schema change.
ALTER TABLE "session_replay" SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.05,
  -- Replay chunks are bytea and live mostly in the TOAST table.
  toast.autovacuum_vacuum_scale_factor = 0.02
);

ALTER TABLE "heatmap_event" SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.05
);

ALTER TABLE "error_event" SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.05,
  toast.autovacuum_vacuum_scale_factor = 0.02
);
