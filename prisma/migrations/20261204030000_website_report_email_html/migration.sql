-- The owner's message for a website's scheduled report emails, as sanitized HTML: the body of
-- every report email (src/lib/reports/rich-text.ts, src/lib/reports/email.ts).
-- AlterTable
ALTER TABLE "website" ADD COLUMN "report_email_html" VARCHAR(20000);
