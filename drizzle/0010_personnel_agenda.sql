CREATE TABLE "agenda_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_id" uuid NOT NULL,
	"name" text NOT NULL,
	"storage_key" text NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agenda_dispatches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_id" uuid NOT NULL,
	"document" text NOT NULL,
	"recipient" text NOT NULL,
	"sent_on" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agenda_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"title" text NOT NULL,
	"kind" text NOT NULL,
	"day" date NOT NULL,
	"time" time(0) NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"agreements" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agenda_entry_kind" CHECK ("agenda_entries"."kind" in ('activity', 'meeting'))
);
--> statement-breakpoint
ALTER TABLE "agenda_attachments" ADD CONSTRAINT "agenda_attachments_entry_id_agenda_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."agenda_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_dispatches" ADD CONSTRAINT "agenda_dispatches_entry_id_agenda_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."agenda_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_entries" ADD CONSTRAINT "agenda_entries_person_id_user_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agenda_attachments_entry_idx" ON "agenda_attachments" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "agenda_dispatches_entry_idx" ON "agenda_dispatches" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "agenda_entries_day_time_idx" ON "agenda_entries" USING btree ("day","time");--> statement-breakpoint
CREATE INDEX "agenda_entries_person_day_idx" ON "agenda_entries" USING btree ("person_id","day");