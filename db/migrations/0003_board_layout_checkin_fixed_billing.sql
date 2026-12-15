ALTER TABLE "groups" ADD COLUMN "check_in_opens_minutes" smallint DEFAULT 60;--> statement-breakpoint
ALTER TABLE "schedules" ADD COLUMN "fixed_paid_until" date;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "court_order" smallint[];