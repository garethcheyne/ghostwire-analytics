-- Scheduled PDF traffic reports per website (src/lib/report-schedules.ts).
-- CreateTable
CREATE TABLE "website_report_schedule" (
    "schedule_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "frequency" VARCHAR(20) NOT NULL,
    "hour" SMALLINT NOT NULL DEFAULT 7,
    "time_zone" VARCHAR(64) NOT NULL,
    "recipients" VARCHAR(320)[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_period_start" TIMESTAMPTZ(6),
    "last_sent_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(500),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6),

    CONSTRAINT "website_report_schedule_pkey" PRIMARY KEY ("schedule_id")
);

-- CreateIndex
CREATE INDEX "website_report_schedule_website_id_idx" ON "website_report_schedule"("website_id");
