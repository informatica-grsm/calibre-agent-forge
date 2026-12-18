import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { activities, activityAssignees, agents, columns, events, projects, runs, user } from "@/db/schema";
import { assert, can, seesEverything, type Actor } from "./permissions";
import type { LiveEvent } from "./realtime";
import { runLeaseExpired } from "./leases";

/** Horas sin movimiento en Proceso para considerar una actividad atascada. */
const STUCK_HOURS = Number(process.env.STUCK_HOURS ?? 24);

/** Filtro de actividades visibles: todo para Admin/Visor, solo asignadas para el trabajador. */
function visibleActivities(actor: Actor) {
  const base = isNull(projects.archivedAt);
  if (seesEverything(actor)) return base;
  return and(
    base,
    inArray(
      activities.id,
      db.select({ id: activityAssignees.activityId }).from(activityAssignees).where(eq(activityAssignees.userId, actor.id)),
    ),
  );
}

const activityCols = {
  id: activities.id,
  number: activities.number,
  title: activities.title,
  priority: activities.priority,
  rejectCount: activities.rejectCount,
  dueAt: activities.dueAt,
  updatedAt: activities.updatedAt,
  phase: columns.phase,
  columnName: columns.name,
  projectId: projects.id,
  projectKey: projects.key,
};

export async function getDashboard(actor: Actor) {
  const where = visibleActivities(actor);
  const from = () =>
    db
      .select(activityCols)
      .from(activities)
      .innerJoin(columns, eq(columns.id, activities.columnId))
      .innerJoin(projects, eq(projects.id, activities.projectId));

  const [byPhase, reviewQueue, running, returned, overdue, stuck, mine, recent, unassigned] = await Promise.all([
    // Conteo por fase
    db
      .select({ phase: columns.phase, n: sql<number>`count(*)::int` })
      .from(activities)
      .innerJoin(columns, eq(columns.id, activities.columnId))
      .innerJoin(projects, eq(projects.id, activities.projectId))
      .where(where)
      .groupBy(columns.phase),

    // Cola de revisión con tiempo de espera (desde el último envío)
    db
      .select({
        ...activityCols,
        submittedAt: sql<Date>`(select max(${events.createdAt}) from ${events} where ${events.activityId} = ${activities.id} and ${events.type} = 'activity.submit')`,
      })
      .from(activities)
      .innerJoin(columns, eq(columns.id, activities.columnId))
      .innerJoin(projects, eq(projects.id, activities.projectId))
      .where(and(where, eq(columns.phase, "REVISION")))
      .orderBy(asc(activities.updatedAt))
      .limit(10),

    // Ejecuciones en curso (agentes y humanos trabajando ahora)
    db
      .select({
        runId: runs.id,
        kind: runs.kind,
        startedAt: runs.startedAt,
        model: runs.model,
        agentName: agents.name,
        agentKind: agents.kind,
        userName: user.name,
        ...activityCols,
      })
      .from(runs)
      .innerJoin(activities, eq(activities.id, runs.activityId))
      .innerJoin(columns, eq(columns.id, activities.columnId))
      .innerJoin(projects, eq(projects.id, activities.projectId))
      .leftJoin(agents, eq(agents.id, runs.agentId))
      .leftJoin(user, eq(user.id, runs.userId))
      .where(and(where, eq(runs.status, "running"), sql`not (${runLeaseExpired()})`))
      .orderBy(asc(runs.startedAt))
      .limit(20),

    // Devueltas para corregir (en Proceso con al menos un rechazo)
    from()
      .where(and(where, eq(columns.phase, "PROCESO"), sql`${activities.rejectCount} > 0`))
      .orderBy(desc(activities.updatedAt))
      .limit(8),

    // Vencidas
    from()
      .where(and(where, ne(columns.phase, "FIN"), lt(activities.dueAt, new Date())))
      .orderBy(asc(activities.dueAt))
      .limit(8),

    // Atascadas: en Proceso sin cambios desde hace STUCK_HOURS
    from()
      .where(and(where, eq(columns.phase, "PROCESO"), lt(activities.updatedAt, new Date(Date.now() - STUCK_HOURS * 3600_000))))
      .orderBy(asc(activities.updatedAt))
      .limit(8),

    // Mis actividades abiertas (para el trabajador)
    seesEverything(actor)
      ? Promise.resolve([])
      : from()
          .where(and(where, ne(columns.phase, "FIN")))
          .orderBy(asc(activities.priority), asc(activities.updatedAt))
          .limit(20),

    // Actividad reciente (primera página del feed)
    getActivityFeed(actor, {}),

    // Sin asignar: abiertas sin nadie (p. ej. tras desactivar a alguien). Solo la ven quienes ven todo.
    seesEverything(actor)
      ? from()
          .where(
            and(
              ne(columns.phase, "FIN"),
              isNull(projects.archivedAt),
              sql`not exists (select 1 from ${activityAssignees} aa where aa.activity_id = ${activities.id})`,
            ),
          )
          .orderBy(asc(activities.priority), asc(activities.createdAt))
          .limit(8)
      : Promise.resolve([]),
  ]);

  const recentEvents = recent;

  return { byPhase, reviewQueue, running, returned, overdue, stuck, unassigned, mine, recentEvents, stuckHours: STUCK_HOURS };
}

/** Mis ejecuciones en curso (responsable = actor): lo que el widget «¿Dónde estoy?» muestra como «Ahora en Proceso». */
export async function listMyRunning(actor: Actor) {
  return db
    .select({
      id: activities.id,
      number: activities.number,
      title: activities.title,
      phase: columns.phase,
      projectId: projects.id,
      projectKey: projects.key,
    })
    .from(runs)
    .innerJoin(activities, eq(activities.id, runs.activityId))
    .innerJoin(columns, eq(columns.id, activities.columnId))
    .innerJoin(projects, eq(projects.id, activities.projectId))
    .where(and(visibleActivities(actor), eq(runs.status, "running"), eq(runs.userId, actor.id), sql`not (${runLeaseExpired()})`))
    .orderBy(asc(runs.startedAt))
    .limit(20);
}

export type MyRunning = Awaited<ReturnType<typeof listMyRunning>>[number];

/* ───────────────────────── Supervisión ───────────────────────── */

export type SupervisionState = "trabajando" | "vencida" | "revision" | "pendiente" | "completado" | "sin-actividad";

export type SupervisionRow = {
  executorId: string;
  kind: "agent" | "user";
  name: string;
  /** Agente: tipo y responsable. Persona: su rol. */
  detail: string;
  state: SupervisionState;
  activity: { id: string; number: number; title: string; phase: string; projectId: string; projectKey: string } | null;
  progress: number | null;
  note: string | null;
  model: string | null;
  /** Última señal (heartbeat o inicio de la ejecución; en el resto, última actualización de la actividad). */
  updatedAt: string | null;
};

type SupervisionActivityRef = { id: string; number: number; title: string; phase: string; projectId: string; projectKey: string };
const toSupervisionActivity = (r: SupervisionActivityRef) => ({ id: r.id, number: r.number, title: r.title, phase: r.phase, projectId: r.projectId, projectKey: r.projectKey });

function supervisionStateFromPhase(phase: string): SupervisionState {
  if (phase === "REVISION") return "revision";
  if (phase === "FIN") return "completado";
  return "pendiente";
}

const SUPERVISION_STATE_ORDER: Record<SupervisionState, number> = {
  trabajando: 0,
  vencida: 1,
  revision: 2,
  pendiente: 3,
  completado: 4,
  "sin-actividad": 5,
};

/**
 * Tablero de supervisión: una fila por agente y por persona responsable, con la
 * actividad que ejecuta o tiene asignada y su estado operativo. Solo roles de
 * supervisión; la visibilidad de proyectos/actividades es la existente
 * (`visibleActivities`, que para estos roles abarca todo lo no archivado).
 * No se exponen correos, tokens ni conteos internos: solo datos operativos.
 */
export async function getSupervision(actor: Actor): Promise<SupervisionRow[]> {
  assert(can.supervise(actor), "Solo los roles de supervisión pueden ver este tablero");
  const where = visibleActivities(actor);

  const runSelect = {
    id: activities.id,
    number: activities.number,
    title: activities.title,
    phase: columns.phase,
    updatedAt: activities.updatedAt,
    projectId: projects.id,
    projectKey: projects.key,
    agentId: runs.agentId,
    userId: runs.userId,
    model: runs.model,
    progress: runs.progress,
    progressNote: runs.progressNote,
    startedAt: runs.startedAt,
    leaseExpired: runLeaseExpired(),
    heartbeatAt: runs.heartbeatAt,
  };
  const runFrom = () =>
    db
      .select(runSelect)
      .from(runs)
      .innerJoin(activities, eq(activities.id, runs.activityId))
      .innerJoin(columns, eq(columns.id, activities.columnId))
      .innerJoin(projects, eq(projects.id, activities.projectId));

  const [runningRuns, recentRuns, assigned, agentRows, userRows] = await Promise.all([
    runFrom().where(and(where, eq(runs.status, "running"))).orderBy(asc(runs.startedAt)).limit(200),
    runFrom().where(and(where, ne(runs.status, "running"))).orderBy(desc(runs.startedAt)).limit(200),
    db
      .select({
        userId: activityAssignees.userId,
        id: activities.id,
        number: activities.number,
        title: activities.title,
        phase: columns.phase,
        updatedAt: activities.updatedAt,
        projectId: projects.id,
        projectKey: projects.key,
      })
      .from(activities)
      .innerJoin(activityAssignees, eq(activityAssignees.activityId, activities.id))
      .innerJoin(columns, eq(columns.id, activities.columnId))
      .innerJoin(projects, eq(projects.id, activities.projectId))
      .where(where)
      .orderBy(desc(activities.updatedAt))
      .limit(1000),
    db
      .select({ id: agents.id, name: agents.name, kind: agents.kind, active: agents.active, ownerName: user.name })
      .from(agents)
      .innerJoin(user, eq(user.id, agents.ownerUserId))
      .where(isNull(agents.archivedAt))
      .orderBy(asc(agents.name)),
    db
      .select({ id: user.id, name: user.name, role: user.role })
      .from(user)
      .where(and(eq(user.active, true), ne(user.role, "VIEWER")))
      .orderBy(asc(user.name)),
  ]);

  type RunRow = (typeof runningRuns)[number];
  const fromRunning = (r: RunRow) => ({
    state: (r.leaseExpired ? "vencida" : "trabajando") as SupervisionState,
    activity: toSupervisionActivity(r),
    progress: r.progress,
    note: r.progressNote,
    model: r.model,
    updatedAt: (r.heartbeatAt ?? r.startedAt).toISOString(),
  });
  const fromRecent = (r: RunRow) => ({
    state: supervisionStateFromPhase(r.phase),
    activity: toSupervisionActivity(r),
    progress: r.progress,
    note: r.progressNote,
    model: r.model,
    updatedAt: r.updatedAt.toISOString(),
  });
  const fromAssigned = (state: SupervisionState, a: (typeof assigned)[number]) => ({
    state,
    activity: toSupervisionActivity(a),
    progress: null,
    note: null,
    model: null,
    updatedAt: a.updatedAt.toISOString(),
  });
  const idle = { state: "sin-actividad" as SupervisionState, activity: null, progress: null, note: null, model: null, updatedAt: null };

  const agentSupervision: SupervisionRow[] = agentRows.map((a) => {
    const base = { executorId: a.id, kind: "agent" as const, name: a.name, detail: `${a.kind}${a.active ? "" : " · inactivo"} · ${a.ownerName}` };
    const run = runningRuns.find((r) => r.agentId === a.id);
    if (run) return { ...base, ...fromRunning(run) };
    const recent = recentRuns.find((r) => r.agentId === a.id);
    if (recent) return { ...base, ...fromRecent(recent) };
    return { ...base, ...idle };
  });

  const runningActivityIds = new Set(runningRuns.map((r) => r.id));
  const userSupervision: SupervisionRow[] = userRows.map((u) => {
    const base = { executorId: u.id, kind: "user" as const, name: u.name, detail: u.role };
    // Trabajo manual en curso (sin agente): su ejecución manda.
    const humanRun = runningRuns.find((r) => r.userId === u.id && r.agentId === null);
    if (humanRun) return { ...base, ...fromRunning(humanRun) };
    const mine = assigned.filter((x) => x.userId === u.id);
    const recentMine = recentRuns.find((r) => r.userId === u.id);
    const revisionAssigned = mine.find((x) => x.phase === "REVISION");
    if (revisionAssigned) return { ...base, ...fromAssigned("revision", revisionAssigned) };
    if (recentMine?.phase === "REVISION") return { ...base, ...fromRecent(recentMine) };
    const procesoAssigned = mine.find((x) => x.phase === "PROCESO" && !runningActivityIds.has(x.id));
    if (procesoAssigned) return { ...base, ...fromAssigned("pendiente", procesoAssigned) };
    const inicioAssigned = mine.find((x) => x.phase === "INICIO");
    if (inicioAssigned) return { ...base, ...fromAssigned("pendiente", inicioAssigned) };
    if (recentMine?.phase === "FIN") return { ...base, ...fromRecent(recentMine) };
    const finAssigned = mine.find((x) => x.phase === "FIN");
    if (finAssigned) return { ...base, ...fromAssigned("completado", finAssigned) };
    if (recentMine) return { ...base, ...fromRecent(recentMine) };
    return { ...base, ...idle };
  });

  return [...agentSupervision, ...userSupervision].sort(
    (x, y) => SUPERVISION_STATE_ORDER[x.state] - SUPERVISION_STATE_ORDER[y.state] || x.name.localeCompare(y.name, "es"),
  );
}

export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;

/* ───────────────────────── Feed de actividad paginado ───────────────────────── */

/** Grupos de tipos de evento para filtrar el feed. */
export const FEED_KINDS = {
  moves: ["activity.column_changed", "activity.phase_changed", "activity.claim", "activity.release", "activity.submit", "activity.approve", "activity.reject", "activity.reopen"],
  reviews: ["activity.submit", "activity.approve", "activity.reject", "activity.reopen"],
  comments: ["comment.created"],
  evidence: ["evidence.added", "evidence.removed"],
  edits: ["activity.created", "activity.updated", "activity.handover", "activity.deleted"],
  progress: ["activity.progress", "activity.session_started", "activity.session_ended"],
} as const;

export const feedQuery = z.object({
  q: z.string().trim().max(80).optional(),
  projectId: z.string().uuid().optional(),
  kind: z.enum(Object.keys(FEED_KINDS) as [keyof typeof FEED_KINDS, ...(keyof typeof FEED_KINDS)[]]).optional(),
  via: z.enum(["web", "mcp", "system"]).optional(),
  cursor: z.string().max(120).optional(),
  limit: z.number().int().min(5).max(50).optional(),
});
export type FeedQuery = z.infer<typeof feedQuery>;

/**
 * Página del historial visible para el actor, de más reciente a más antiguo.
 * Paginación por cursor (created_at, id): estable aunque lleguen eventos nuevos y
 * eficiente con millones de filas (usa el índice events_created_idx, sin OFFSET).
 */
export async function getActivityFeed(actor: Actor, raw: FeedQuery) {
  const f = feedQuery.parse(raw);
  const limit = f.limit ?? 20;
  const conds: (SQL | undefined)[] = [visibleActivities(actor)];
  if (f.projectId) conds.push(eq(events.projectId, f.projectId));
  if (f.kind) conds.push(inArray(events.type, [...FEED_KINDS[f.kind]]));
  if (f.via) conds.push(eq(events.via, f.via));
  if (f.q) {
    const ref = /^([A-Za-z][A-Za-z0-9]{1,9})-(\d+)$/.exec(f.q);
    if (ref) conds.push(and(eq(projects.key, ref[1].toUpperCase()), eq(activities.number, Number(ref[2]))));
    else {
      const like = `%${f.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
      conds.push(or(ilike(activities.title, like), ilike(user.name, like), ilike(agents.name, like), ilike(projects.key, like)));
    }
  }
  if (f.cursor) {
    // Cursor con la marca exacta de PostgreSQL (microsegundos): un Date de JS la truncaría a ms.
    const [ts, id] = f.cursor.split("|");
    if (/^[\d\- :.+]+$/.test(ts ?? "") && /^[0-9a-f-]{36}$/.test(id ?? "")) {
      conds.push(sql`(${events.createdAt}, ${events.id}) < (${ts}::timestamptz, ${id}::uuid)`);
    }
  }

  const rows = await db
    .select({
      id: events.id,
      type: events.type,
      projectId: events.projectId,
      activityId: events.activityId,
      fromPhase: events.fromPhase,
      toPhase: events.toPhase,
      via: events.via,
      createdAt: events.createdAt,
      exactTs: sql<string>`${events.createdAt}::text`,
      actorUserId: events.actorUserId,
      actorName: user.name,
      agentName: agents.name,
      projectKey: projects.key,
      number: activities.number,
      title: activities.title,
      payload: events.payload,
    })
    .from(events)
    .leftJoin(activities, eq(activities.id, events.activityId))
    .innerJoin(projects, eq(projects.id, events.projectId))
    .leftJoin(user, eq(user.id, events.actorUserId))
    .leftJoin(agents, eq(agents.id, events.actorAgentId))
    .where(and(...conds))
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const items: LiveEvent[] = page.map((r) => ({
    id: r.id,
    type: r.type,
    projectId: r.projectId,
    activityId: r.activityId ?? (typeof r.payload.activityId === "string" ? r.payload.activityId : null),
    ref: r.number === null ? String(r.payload.ref ?? "") || null : `${r.projectKey}-${r.number}`,
    title: r.title ?? (String(r.payload.title ?? "") || null),
    actorUserId: r.actorUserId ?? (typeof r.payload.actorUserId === "string" ? r.payload.actorUserId : null),
    actorName: typeof r.payload.actorName === "string" ? r.payload.actorName : r.actorName,
    agentName: r.agentName,
    fromPhase: r.fromPhase,
    toPhase: r.toPhase,
    via: r.via,
    createdAt: r.createdAt.toISOString(),
  }));
  return { items, nextCursor: rows.length > limit && last ? `${last.exactTs}|${last.id}` : null };
}
