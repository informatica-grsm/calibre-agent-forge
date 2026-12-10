ALTER TABLE "agents" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agent_archived_is_inactive" CHECK ("agents"."archived_at" is null or not "agents"."active");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_archived_is_inactive" CHECK ("user"."archived_at" is null or not "user"."active");