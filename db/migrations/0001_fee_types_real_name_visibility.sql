ALTER TYPE "public"."fee_type" ADD VALUE 'court_own_shuttle' BEFORE 'other';--> statement-breakpoint
ALTER TABLE "schedules" ADD COLUMN "fee_court" integer;--> statement-breakpoint
ALTER TABLE "schedules" ADD COLUMN "fee_shuttle" integer;--> statement-breakpoint
ALTER TABLE "schedules" ADD COLUMN "shuttle_count" smallint;--> statement-breakpoint
ALTER TABLE "schedules" ADD COLUMN "shuttle_grade" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "fee_court" integer;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "fee_shuttle" integer;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "shuttle_count" smallint;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "shuttle_grade" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "real_name_visibility" "visibility_level" DEFAULT 'group_staff' NOT NULL;