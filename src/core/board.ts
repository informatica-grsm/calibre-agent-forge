import "server-only";
import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  activities,
  activityAssignees,
  agents,
  columns,
  evidences,
  runs,
  DEFAULT_COLUMNS,
  events,
  PHASES,
  PRIORITIES,
  projectMembers,
  projects,
  user,
  type Phase,
} from "@/db/schema";
import { assert, can, DomainError, isAdminOrQA, seesEverything, type Actor } from "./permissions";

import { runLeaseExpired } from "./leases";

/* ───────────────────────── Lectura ───────────────────────── */

/** Subconsulta: ids de actividades donde el usuario es uno de los asignados. */
const assignedTo = (userId: string) =>
  db.select({ id: activityAssignees.activityId }).from(activityAssignees).where(eq(activityAssignees.userId, userId));

/** Proyectos visibles para el actor. */
export async function listProjects(actor: Actor) {
  const visible = seesEverything(actor)
    ? undefined
    : or(
        eq(projects.ownerId, actor.id),
        inArray(
          projects.id,
          db.select({ id: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.userId, actor.id)),
        ),
        inArray(
          projects.id,
          db.select({ id: activities.projectId }).from(activities).where(inArray(activities.id, assignedTo(actor.id))),
        ),
      );

  const rows = await db
    .select({
      id: projects.id,
      key: projects.key,
      name: projects.name,
      description: projects.description,
      ownerId: projects.ownerId,
      ownerName: user.name,
      createdAt: projects.createdAt,
    })
    .from(projects)
    .innerJoin(user, eq(user.id, projects.ownerId))
    .where(and(isNull(projects.archivedAt), visible))
    .orderBy(asc(projects.name));

  if (rows.length === 0) return [];

  // Conteo por fase (el trabajador solo cuenta lo suyo).
  const counts = await db
    .select({ projectId: activities.projectId, phase: columns.phase, n: sql<number>`count(*)::int` })
    .from(activities)
    .innerJoin(columns, eq(columns.id, activities.columnId))
    .where(
      and(
        inArray(activities.projectId, rows.map((r) => r.id)),
        seesEverything(actor) ? undefined : inArray(activities.id, assignedTo(actor.id)),
      ),
    )
    .groupBy(activities.projectId, columns.phase);

  return rows.map((r) => {
    const byPhase = Object.fromEntries(PHASES.map((p) => [p, 0])) as Record<Phase, number>;
    for (const c of counts) if (c.projectId === r.id) byPhase[c.phase] = c.n;
    return { ...r, byPhase };
  });
}

async function assertProjectVisible(actor: Actor, projectId: string) {
  const list = await listProjects(actor);
  const p = list.find((x) => x.id === projectId);
  if (!p) throw new DomainError("NOT_FOUND", "Proyecto no encontrado o sin acceso");
  return p;
}

export async function getBoard(actor: Actor, projectId: string) {
  await assertProjectVisible(actor, projectId);
  const project = await db.query.projects.findFirst({
    where: eq(projects.id, projectId),
    with: { owner: { columns: { id: true, name: true } } },
  });
  if (!project) throw new DomainError("NOT_FOUND", "Proyecto no encontrado");

  const cols = await db.select().from(columns).where(eq(columns.projectId, projectId)).orderBy(asc(columns.position));

  const acts = await db
    .select({
      id: activities.id,
      number: activities.number,
      title: activities.title,
      description: activities.description,
      acceptanceCriteria: activities.acceptanceCriteria,
      priority: activities.priority,
      columnId: activities.columnId,
      position: activities.position,
      parentId: activities.parentId,
      dueAt: activities.dueAt,
      rejectCount: activities.rejectCount,
      createdAt: activities.createdAt,
      updatedAt: activities.updatedAt,
    })
    .from(activities)
    .where(
      and(
        eq(activities.projectId, projectId),
        seesEverything(actor) ? undefined : inArray(activities.id, assignedTo(actor.id)),
      ),
    )
    .orderBy(asc(activities.position), asc(activities.number));

  const assignees = acts.length
    ? await db
        .select({ activityId: activityAssignees.activityId, id: user.id, name: user.name })
        .from(activityAssignees)
        .innerJoin(user, eq(user.id, activityAssignees.userId))
        .where(inArray(activityAssignees.activityId, acts.map((a) => a.id)))
        .orderBy(asc(user.name))
    : [];

  const ids = acts.map((a) => a.id);
  const columnEntries = ids.length
    ? await db
        .select({ activityId: events.activityId, enteredAt: sql<string>`max(${events.createdAt})::text` })
        .from(events)
        .innerJoin(activities, eq(activities.id, events.activityId))
        .where(and(inArray(activities.id, ids), eq(events.toColumnId, activities.columnId)))
        .groupBy(events.activityId)
    : [];
  const columnEntryByActivity = new Map(columnEntries.map((entry) => [entry.activityId, entry.enteredAt]));
  const running = ids.length
    ? await db
        .select({ activityId: runs.activityId, kind: runs.kind, agentName: agents.name, startedAt: runs.startedAt, progress: runs.progress, progressNote: runs.progressNote, heartbeatAt: runs.heartbeatAt })
        .from(runs)
        .leftJoin(agents, eq(agents.id, runs.agentId))
        .where(and(inArray(runs.activityId, ids), eq(runs.status, "running"), sql`not (${runLeaseExpired()})`))
    : [];
  const evCounts = ids.length
    ? await db
        .select({ activityId: evidences.activityId, n: sql<number>`count(*)::int` })
        .from(evidences)
        .where(inArray(evidences.activityId, ids))
        .groupBy(evidences.activityId)
    : [];

  const members = await db
    .select({ id: user.id, name: user.name })
    .from(projectMembers)
    .innerJoin(user, eq(user.id, projectMembers.userId))
    .where(eq(projectMembers.projectId, projectId))
    .orderBy(asc(user.name));

  return {
    project,
    members,
    columns: cols,
    activities: acts.map((a) => ({
      ...a,
      columnEnteredAt: columnEntryByActivity.get(a.id) ?? a.createdAt.toISOString(),
      assignees: assignees.filter((x) => x.activityId === a.id).map(({ id, name }) => ({ id, name })),
      running: (() => {
        const r = running.find((x) => x.activityId === a.id);
        return r ? { kind: r.kind, agentName: r.agentName, startedAt: r.startedAt.toISOString(), progress: r.progress, progressNote: r.progressNote, heartbeatAt: r.heartbeatAt?.toISOString() ?? null } : null;
      })(),
      evidenceCount: evCounts.find((x) => x.activityId === a.id)?.n ?? 0,
    })),
  };
}

export async function listAssignableUsers() {
  return db
    .select({ id: user.id, name: user.name, role: user.role })
    .from(user)
    .where(and(eq(user.active, true), ne(user.role, "VIEWER")))
    .orderBy(asc(user.name));
}

/* ───────────────────────── Proyectos ───────────────────────── */

export const projectInput = z.object({
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,9}$/, "Clave: 2-10 caracteres, letras y números, empieza por letra"),
  name: z.string().trim().min(2, "Nombre demasiado corto").max(120),
  description: z.string().trim().max(2000).default(""),
  ownerId: z.string().min(1, "Selecciona un encargado"),
  memberIds: z.array(z.string().min(1)).default([]),
});

export async function createProject(actor: Actor, input: z.input<typeof projectInput>) {
  assert(can.createProject(actor), "Solo el Super Admin puede crear proyectos");
  const data = projectInput.parse(input);
  return db.transaction(async (tx) => {
    const exists = await tx.select({ id: projects.id }).from(projects).where(eq(projects.key, data.key));
    if (exists.length) throw new DomainError("DUPLICATE_KEY", `La clave ${data.key} ya existe`);
    const { memberIds, ...values } = data;
    const [p] = await tx.insert(projects).values(values).returning();
    await tx.insert(columns).values(
      DEFAULT_COLUMNS.map((c, i) => ({ ...c, projectId: p.id, position: i, isDefault: true })),
    );
    const ids = [...new Set([data.ownerId, ...memberIds])];
    await tx.insert(projectMembers).values(ids.map((userId) => ({ projectId: p.id, userId }))).onConflictDoNothing();
    await tx.insert(events).values({ projectId: p.id, actorUserId: actor.id, type: "project.created", payload: { key: p.key } });
    return p;
  });
}

/** Reemplaza los asignados del proyecto (el encargado siempre queda incluido). */
export async function setProjectMembers(actor: Actor, projectId: string, memberIds: string[]) {
  assert(can.editProject(actor), "Solo Admin o Super Admin pueden editar el proyecto");
  const ids = z.array(z.string().min(1)).parse(memberIds);
  await db.transaction(async (tx) => {
    const [p] = await tx.select({ ownerId: projects.ownerId }).from(projects).where(eq(projects.id, projectId));
    if (!p) throw new DomainError("NOT_FOUND", "Proyecto no encontrado");
    const all = [...new Set([p.ownerId, ...ids])];
    await tx.delete(projectMembers).where(eq(projectMembers.projectId, projectId));
    await tx.insert(projectMembers).values(all.map((userId) => ({ projectId, userId })));
    await tx.insert(events).values({ projectId, actorUserId: actor.id, type: "project.members_changed", payload: { memberIds: all } });
  });
}

/* ───────────────────────── Columnas ───────────────────────── */

export const columnInput = z.object({
  projectId: z.uuid(),
  name: z.string().trim().min(1).max(40),
  phase: z.enum(PHASES),
  wipLimit: z.coerce.number().int().min(1).max(999).optional().nullable(),
});

export async function addColumn(actor: Actor, input: z.input<typeof columnInput>) {
  assert(can.configureColumns(actor));
  const data = columnInput.parse(input);
  return db.transaction(async (tx) => {
    const cols = await tx.select().from(columns).where(eq(columns.projectId, data.projectId)).orderBy(asc(columns.position));
    // Se inserta al final de su fase para mantener el orden Inicio → Fin.
    const phaseIdx = PHASES.indexOf(data.phase);
    let insertAt = cols.findIndex((c) => PHASES.indexOf(c.phase) > phaseIdx);
    if (insertAt === -1) insertAt = cols.length;
    for (const c of cols.slice(insertAt))
      await tx.update(columns).set({ position: c.position + 1 }).where(eq(columns.id, c.id));
    const [col] = await tx
      .insert(columns)
      .values({ ...data, wipLimit: data.wipLimit ?? null, position: insertAt })
      .returning();
    await tx.insert(events).values({ projectId: data.projectId, actorUserId: actor.id, type: "column.created", payload: { name: col.name, phase: col.phase } });
    return col;
  });
}

export async function updateColumn(actor: Actor, columnId: string, patch: { name?: string; wipLimit?: number | null }) {
  assert(can.configureColumns(actor));
  const name = patch.name !== undefined ? z.string().trim().min(1).max(40).parse(patch.name) : undefined;
  await db.update(columns).set({ name, wipLimit: patch.wipLimit }).where(eq(columns.id, columnId));
}

export async function deleteColumn(actor: Actor, columnId: string) {
  assert(can.configureColumns(actor));
  const [col] = await db.select().from(columns).where(eq(columns.id, columnId));
  if (!col) throw new DomainError("NOT_FOUND", "Columna no encontrada");
  if (col.isDefault) throw new DomainError("DEFAULT_COLUMN", "Las columnas predeterminadas no se pueden borrar");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(activities).where(eq(activities.columnId, columnId));
  if (n > 0) throw new DomainError("COLUMN_NOT_EMPTY", "Mueve primero las actividades de esta columna");
  await db.delete(columns).where(eq(columns.id, columnId));
}

/* ───────────────────────── Actividades ───────────────────────── */

export const activityInput = z.object({
  title: z.string().trim().min(3, "Título demasiado corto").max(200),
  description: z.string().trim().max(10000).default(""),
  acceptanceCriteria: z.string().trim().max(10000).default(""),
  priority: z.enum(PRIORITIES).default("P2"),
  assigneeIds: z.array(z.string().min(1)).default([]),
  parentId: z.uuid().optional().nullable(),
  dueAt: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v ? new Date(v) : null)),
});

export async function createActivity(
  actor: Actor,
  projectId: string,
  input: z.input<typeof activityInput>,
  opts: { via?: "web" | "mcp" | "system"; agentId?: string | null; skipRoleCheck?: boolean } = {},
) {
  if (!opts.skipRoleCheck) assert(can.createActivity(actor), "Solo Admin, QA o Super Admin pueden crear actividades");
  const data = activityInput.parse(input);
  return db.transaction(async (tx) => {
    // Número correlativo por proyecto (WEB-1, WEB-2…), atómico.
    const [p] = await tx
      .update(projects)
      .set({ activitySeq: sql`${projects.activitySeq} + 1` })
      .where(eq(projects.id, projectId))
      .returning({ seq: projects.activitySeq, key: projects.key });
    if (!p) throw new DomainError("NOT_FOUND", "Proyecto no encontrado");
    const [first] = await tx
      .select()
      .from(columns)
      .where(and(eq(columns.projectId, projectId), eq(columns.phase, "INICIO")))
      .orderBy(asc(columns.position))
      .limit(1);
    const [{ maxPos }] = await tx
      .select({ maxPos: sql<number>`coalesce(max(${activities.position}), -1)::int` })
      .from(activities)
      .where(eq(activities.columnId, first.id));
    const { assigneeIds, ...values } = data;
    const [a] = await tx
      .insert(activities)
      .values({ ...values, projectId, number: p.seq, columnId: first.id, position: maxPos + 1, createdById: actor.id })
      .returning();
    await setAssignees(tx, projectId, a.id, assigneeIds);
    await tx.insert(events).values({
      projectId,
      activityId: a.id,
      actorUserId: actor.id,
      actorAgentId: opts.agentId ?? null,
      via: opts.via ?? "web",
      type: "activity.created",
      toColumnId: first.id,
      toPhase: "INICIO",
      payload: { ref: `${p.key}-${p.seq}`, title: a.title, parentId: a.parentId },
    });
    return { ...a, ref: `${p.key}-${p.seq}` };
  });
}

/**
 * Subtarea creada por quien trabaja la actividad padre (incluidos agentes por MCP).
 * Hereda el proyecto; los asignados son los del padre (o quien la crea, si no hay).
 */
export async function createSubtask(
  actor: Actor,
  parentId: string,
  input: { title: string; description?: string; acceptanceCriteria?: string; priority?: (typeof PRIORITIES)[number]; dueAt?: string | null },
  opts: { via?: "web" | "mcp"; agentId?: string | null } = {},
) {
  if (actor.role === "VIEWER") throw new DomainError("FORBIDDEN", "El Visor no puede crear subtareas");
  const [parent] = await db.select().from(activities).where(eq(activities.id, parentId));
  if (!parent) throw new DomainError("NOT_FOUND", "Actividad padre no encontrada");
  if (parent.parentId) throw new DomainError("NESTING", "Solo se permite un nivel de subtareas", "create_subtask con la actividad principal");
  const assignees = (await db.select({ id: activityAssignees.userId }).from(activityAssignees).where(eq(activityAssignees.activityId, parentId))).map((r) => r.id);
  if (!isAdminOrQA(actor) && !assignees.includes(actor.id))
    throw new DomainError("FORBIDDEN", "Solo los asignados de la actividad, un Admin o QA pueden crear subtareas");
  return createActivity(
    actor,
    parent.projectId,
    { ...input, priority: input.priority ?? parent.priority, parentId, assigneeIds: assignees.length ? assignees : [actor.id] },
    { ...opts, skipRoleCheck: true },
  );
}

/**
 * Fecha límite de una actividad. A diferencia de editar la actividad (solo Admin),
 * también puede fijarla quien la tiene asignada. `null` la quita.
 */
export async function setActivityDueDate(actor: Actor, activityId: string, dueAt: string | null) {
  if (actor.role === "VIEWER") throw new DomainError("FORBIDDEN", "El Visor no puede cambiar la fecha límite");
  const date = dueAt ? new Date(dueAt) : null;
  if (date && Number.isNaN(date.getTime())) throw new DomainError("INVALID_INPUT", "Fecha límite no válida");
  const [a] = await db.select({ id: activities.id, projectId: activities.projectId }).from(activities).where(eq(activities.id, activityId));
  if (!a) throw new DomainError("NOT_FOUND", "Actividad no encontrada");
  if (!isAdminOrQA(actor)) {
    const [mine] = await db
      .select({ id: activityAssignees.userId })
      .from(activityAssignees)
      .where(and(eq(activityAssignees.activityId, activityId), eq(activityAssignees.userId, actor.id)));
    if (!mine) throw new DomainError("FORBIDDEN", "Solo los asignados de la actividad o un Admin pueden cambiar la fecha límite");
  }
  await db.update(activities).set({ dueAt: date, updatedAt: new Date() }).where(eq(activities.id, activityId));
  await db.insert(events).values({ projectId: a.projectId, activityId, actorUserId: actor.id, type: "activity.updated", payload: { dueAt: date ? date.toISOString() : null } });
}

export async function updateActivity(actor: Actor, activityId: string, input: z.input<typeof activityInput>) {
  assert(can.editActivity(actor), "Solo Admin, QA o Super Admin pueden editar actividades");
  const { assigneeIds, parentId: _ignored, ...values } = activityInput.parse(input);
  void _ignored;
  return db.transaction(async (tx) => {
    const [a] = await tx
      .update(activities)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(activities.id, activityId))
      .returning();
    if (!a) throw new DomainError("NOT_FOUND", "Actividad no encontrada");
    await setAssignees(tx, a.projectId, a.id, assigneeIds);
    await tx.insert(events).values({ projectId: a.projectId, activityId, actorUserId: actor.id, type: "activity.updated", payload: { assigneeIds } });
    return a;
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Reemplaza los asignados de una actividad y los añade como miembros del proyecto. */
async function setAssignees(tx: Tx, projectId: string, activityId: string, userIds: string[]) {
  const ids = [...new Set(userIds)];
  await tx.delete(activityAssignees).where(eq(activityAssignees.activityId, activityId));
  if (!ids.length) return;
  await tx.insert(activityAssignees).values(ids.map((userId) => ({ activityId, userId })));
  await tx.insert(projectMembers).values(ids.map((userId) => ({ projectId, userId }))).onConflictDoNothing();
}

export async function deleteActivity(
  actor: Actor,
  activityId: string,
  opts: { via?: "web" | "mcp"; agentId?: string | null } = {},
) {
  assert(can.deleteActivity(actor));
  return db.transaction(async (tx) => {
    const [activity] = await tx
      .select({ id: activities.id, projectId: activities.projectId, number: activities.number, title: activities.title })
      .from(activities)
      .where(eq(activities.id, activityId))
      .for("update");
    if (!activity) throw new DomainError("NOT_FOUND", "Actividad no encontrada");

    // Snapshot every descendant before the FK cascade removes the subtree.
    const deletedActivities = [activity];
    let parentIds = [activity.id];
    while (parentIds.length > 0) {
      const children = await tx
        .select({ id: activities.id, projectId: activities.projectId, number: activities.number, title: activities.title })
        .from(activities)
        .where(inArray(activities.parentId, parentIds))
        .orderBy(asc(activities.id))
        .for("update");
      deletedActivities.push(...children);
      parentIds = children.map((child) => child.id);
    }

    const projectIds = [...new Set(deletedActivities.map((deletedActivity) => deletedActivity.projectId))];
    const projectRows = await tx
      .select({ id: projects.id, key: projects.key })
      .from(projects)
      .where(inArray(projects.id, projectIds));
    const projectKeys = new Map(projectRows.map((project) => [project.id, project.key]));

    await tx.insert(events).values(
      deletedActivities.map((deletedActivity) => {
        const projectKey = projectKeys.get(deletedActivity.projectId);
        if (!projectKey) throw new DomainError("NOT_FOUND", "Proyecto no encontrado");
        return {
          projectId: deletedActivity.projectId,
          activityId: deletedActivity.id,
          actorUserId: actor.id,
          actorAgentId: opts.agentId ?? null,
          via: opts.via ?? "web",
          type: "activity.deleted",
          payload: {
            activityId: deletedActivity.id,
            ref: projectKey + "-" + deletedActivity.number,
            title: deletedActivity.title,
            actorUserId: actor.id,
            actorName: actor.name,
          },
        };
      }),
    );
    await tx.delete(activities).where(eq(activities.id, activity.id));
    return deletedActivities.length;
  });
}

/* ───────────────────────── Búsqueda global (paleta de comandos) ───────────────────────── */

/** Busca actividades (por referencia «WEB-12» o texto) y proyectos visibles para el actor. */
export async function searchEverything(actor: Actor, raw: string) {
  const q = raw.trim().slice(0, 80);
  if (!q) return { activities: [], projects: [] };
  const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const ref = /^([A-Za-z][A-Za-z0-9]{1,9})-(\d+)$/.exec(q);
  const visibleProjects = await listProjects(actor);
  const ids = visibleProjects.map((p) => p.id);
  if (!ids.length) return { activities: [], projects: [] };

  const conds = [inArray(activities.projectId, ids)];
  if (!seesEverything(actor)) conds.push(inArray(activities.id, assignedTo(actor.id)));
  conds.push(
    ref
      ? and(eq(projects.key, ref[1].toUpperCase()), eq(activities.number, Number(ref[2])))!
      : or(sql`${activities.title} ilike ${like}`, sql`(${projects.key} || '-' || ${activities.number}) ilike ${like}`)!,
  );
  const acts = await db
    .select({ id: activities.id, number: activities.number, title: activities.title, priority: activities.priority, projectId: projects.id, projectKey: projects.key, phase: columns.phase })
    .from(activities)
    .innerJoin(projects, eq(projects.id, activities.projectId))
    .innerJoin(columns, eq(columns.id, activities.columnId))
    .where(and(...conds))
    .orderBy(asc(activities.priority), sql`${activities.updatedAt} desc`)
    .limit(8);
  const lower = q.toLowerCase();
  return {
    activities: acts,
    projects: visibleProjects.filter((p) => p.key.toLowerCase().includes(lower) || p.name.toLowerCase().includes(lower)).slice(0, 5).map((p) => ({ id: p.id, key: p.key, name: p.name })),
  };
}

/* ───────────────────────── Vista general de proyectos ───────────────────────── */

const PULSE_DAYS = 14;

/**
 * Proyectos visibles con todo lo que muestra su tarjeta: asignados, ejecuciones en curso,
 * vencidas, devueltas, última actividad y el «pulso» de eventos de los últimos 14 días.
 */
export async function listProjectsOverview(actor: Actor) {
  const list = await listProjects(actor);
  if (!list.length) return [];
  const ids = list.map((p) => p.id);
  const scope = seesEverything(actor) ? undefined : inArray(activities.id, assignedTo(actor.id));
  const since = new Date(Date.now() - (PULSE_DAYS - 1) * 86_400_000);
  since.setHours(0, 0, 0, 0);

  const [members, health, pulse] = await Promise.all([
    db
      .select({ projectId: projectMembers.projectId, id: user.id, name: user.name })
      .from(projectMembers)
      .innerJoin(user, eq(user.id, projectMembers.userId))
      .where(inArray(projectMembers.projectId, ids))
      .orderBy(asc(user.name)),
    db
      .select({
        projectId: activities.projectId,
        running: sql<number>`count(distinct ${runs.activityId}) filter (where ${runs.status} = 'running' and ${runs.agentId} is not null and not (${runLeaseExpired()}))::int`,
        overdue: sql<number>`count(distinct ${activities.id}) filter (where ${activities.dueAt} < now() and ${columns.phase} <> 'FIN')::int`,
        returned: sql<number>`count(distinct ${activities.id}) filter (where ${activities.rejectCount} > 0 and ${columns.phase} <> 'FIN')::int`,
        mine: sql<number>`count(distinct ${activities.id}) filter (where ${activities.id} in (select ${activityAssignees.activityId} from ${activityAssignees} where ${activityAssignees.userId} = ${actor.id}) and ${columns.phase} <> 'FIN')::int`,
        lastAt: sql<string | null>`max(${activities.updatedAt})::text`,
      })
      .from(activities)
      .innerJoin(columns, eq(columns.id, activities.columnId))
      .leftJoin(runs, eq(runs.activityId, activities.id))
      .where(and(inArray(activities.projectId, ids), scope))
      .groupBy(activities.projectId),
    db
      .select({
        projectId: events.projectId,
        day: sql<number>`(current_date - (${events.createdAt})::date)::int`,
        n: sql<number>`count(*)::int`,
      })
      .from(events)
      .where(and(inArray(events.projectId, ids), sql`${events.createdAt} >= ${since}`))
      .groupBy(events.projectId, sql`2`),
  ]);

  return list.map((p) => {
    const h = health.find((x) => x.projectId === p.id);
    const series = Array.from({ length: PULSE_DAYS }, () => 0);
    for (const e of pulse) if (e.projectId === p.id && e.day >= 0 && e.day < PULSE_DAYS) series[PULSE_DAYS - 1 - e.day] = e.n;
    const people = members.filter((m) => m.projectId === p.id);
    return {
      ...p,
      members: people.map(({ id, name }) => ({ id, name })),
      involved: p.ownerId === actor.id || people.some((m) => m.id === actor.id) || (h?.mine ?? 0) > 0,
      running: h?.running ?? 0,
      overdue: h?.overdue ?? 0,
      returned: h?.returned ?? 0,
      lastAt: h?.lastAt ? new Date(h.lastAt).toISOString() : null,
      pulse: series,
      createdAt: p.createdAt.toISOString(),
    };
  });
}
export type ProjectOverview = Awaited<ReturnType<typeof listProjectsOverview>>[number];
