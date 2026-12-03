-- Vacuum the high-churn monitoring tables far more often than Postgres's default (20% of the table
-- dead before a vacuum). monitor_span gets about a seventh of its rows deleted every day by retention:
-- at the default it was vacuumed only every day and a half, and the dead rows left at the start of
-- the (website_id, start_time) index made every retention batch and min(start_time) lookup step
-- over millions of dead entries. Storage parameters only: no data or schema change.
ALTER TABLE "monitor_span" SET (
  autovacuum_vacuum_scale_factor = 0.01,
  autovacuum_analyze_scale_factor = 0.02
);

ALTER TABLE "monitor_metric_minute" SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.05
);
