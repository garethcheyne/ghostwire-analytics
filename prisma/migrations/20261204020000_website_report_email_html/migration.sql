-- The owner's message for a website's scheduled reports, as sanitized HTML: the body of every
-- report email, and (as plain text) on the PDF cover (src/lib/reports/rich-text.ts, email.ts).
-- AlterTable
ALTER TABLE "website" ADD COLUMN "report_email_html" VARCHAR(20000);
