ALTER TABLE "sessions" ADD COLUMN "fee_customized" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "court_cols" smallint;