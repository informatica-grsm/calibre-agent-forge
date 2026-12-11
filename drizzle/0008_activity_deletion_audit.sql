ALTER TABLE "events" DROP CONSTRAINT "events_activity_id_activities_id_fk";--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE SET NULL;
