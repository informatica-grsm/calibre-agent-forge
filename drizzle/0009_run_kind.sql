CREATE TYPE "public"."run_kind" AS ENUM('work', 'review', 'qa');--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "kind" "run_kind" DEFAULT 'work' NOT NULL;