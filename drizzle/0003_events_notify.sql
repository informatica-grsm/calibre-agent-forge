-- Tiempo real: cada fila nueva en "events" se publica en el canal kanban_events.
-- Lo hace la base de datos (trigger), así cualquier origen (web, MCP, scripts, otra réplica) notifica igual.
-- El mensaje solo lleva identificadores; el servidor lo enriquece y filtra por permisos antes de enviarlo.
CREATE OR REPLACE FUNCTION notify_kanban_event() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify(
    'kanban_events',
    json_build_object('id', NEW.id, 'projectId', NEW.project_id, 'activityId', NEW.activity_id, 'type', NEW.type)::text
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS events_notify ON "events";
--> statement-breakpoint
CREATE TRIGGER events_notify AFTER INSERT ON "events" FOR EACH ROW EXECUTE FUNCTION notify_kanban_event();
