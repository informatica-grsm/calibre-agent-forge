import "server-only";
import { EventEmitter } from "node:events";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import { db } from "@/db";
import { activities, agents, events, projects, user } from "@/db/schema";

/**
 * Bus de tiempo real: una conexión dedicada a PostgreSQL escucha el canal `kanban_events`
 * (alimentado por un trigger sobre la tabla `events`) y reparte cada evento, enriquecido,
 * a las conexiones SSE abiertas en este proceso. Funciona con varias réplicas porque
 * cada una escucha a la misma base de datos.
 */
export type LiveEvent = {
  id: string;
  type: string;
  projectId: string | null;
  activityId: string | null;
  ref: string | null;
  title: string | null;
  actorUserId: string | null;
  actorName: string | null;
  agentName: string | null;
  fromPhase: string | null;
  toPhase: string | null;
  via: string;
  createdAt: string;
};

type Bus = { emitter: EventEmitter; client: Client | null; connecting: boolean };
const g = globalThis as unknown as { kanbanBus?: Bus };

async function enrich(id: string): Promise<LiveEvent | null> {
  const [row] = await db
    .select({
      id: events.id,
      type: events.type,
      projectId: events.projectId,
      activityId: events.activityId,
      fromPhase: events.fromPhase,
      toPhase: events.toPhase,
      via: events.via,
      createdAt: events.createdAt,
      actorUserId: events.actorUserId,
      actorName: user.name,
      agentName: agents.name,
      projectKey: projects.key,
      number: activities.number,
      title: activities.title,
      payload: events.payload,
    })
    .from(events)
    .leftJoin(user, eq(user.id, events.actorUserId))
    .leftJoin(agents, eq(agents.id, events.actorAgentId))
    .leftJoin(projects, eq(projects.id, events.projectId))
    .leftJoin(activities, eq(activities.id, events.activityId))
    .where(eq(events.id, id));
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    projectId: row.projectId,
    activityId: row.activityId,
    ref: row.projectKey && row.number ? `${row.projectKey}-${row.number}` : String(row.payload.ref ?? "") || null,
    title: row.title ?? (String(row.payload.title ?? "") || null),
    actorUserId: row.actorUserId,
    actorName: row.actorName,
    agentName: row.agentName,
    fromPhase: row.fromPhase,
    toPhase: row.toPhase,
    via: row.via,
    createdAt: row.createdAt.toISOString(),
  };
}

async function connect(bus: Bus, attempt = 0) {
  if (bus.connecting || bus.client) return;
  bus.connecting = true;
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  const retry = () => {
    bus.client = null;
    bus.connecting = false;
    client.removeAllListeners();
    client.end().catch(() => {});
    // Reintento con espera creciente (máx. 30 s) mientras haya suscriptores.
    if (bus.emitter.listenerCount("event") > 0) setTimeout(() => connect(bus, attempt + 1), Math.min(30_000, 1000 * 2 ** attempt));
  };
  try {
    await client.connect();
    client.on("error", retry);
    client.on("end", retry);
    client.on("notification", async (msg) => {
      if (msg.channel !== "kanban_events" || !msg.payload) return;
      try {
        const { id } = JSON.parse(msg.payload) as { id: string };
        const ev = await enrich(id);
        if (ev) bus.emitter.emit("event", ev);
      } catch (e) {
        console.error("[realtime] evento inválido", e);
      }
    });
    await client.query("LISTEN kanban_events");
    bus.client = client;
    bus.connecting = false;
  } catch (e) {
    console.error("[realtime] no se pudo escuchar PostgreSQL", e);
    retry();
  }
}

/** Suscribe una función a los eventos en vivo. Devuelve la función para cancelar. */
export function subscribe(fn: (ev: LiveEvent) => void) {
  g.kanbanBus ??= { emitter: new EventEmitter().setMaxListeners(0), client: null, connecting: false };
  const bus = g.kanbanBus;
  bus.emitter.on("event", fn);
  void connect(bus);
  return () => {
    bus.emitter.off("event", fn);
  };
}
