import "server-only";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { hasProgressChanged } from "@/lib/agent-activity-notifications";
import {
  activities,
  activityAssignees,
  agents,
  columns,
  comments,
  events,
  evidences,
  EVIDENCE_TYPES,
  projects,
  runs,
  user,
  type EvidenceType,
  type Phase,
} from "@/db/schema";
import {
  canAddEvidence,
  canChangePhase,
  canComment,
  canReorder,
  DomainError,
  isAdminOrAbove,
  isAdminOrQA,
  resolveTransition,
  seesEverything,
  type Actor,
} from "./permissions";
import { removeFile, saveFile } from "./storage";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Via = "web" | "mcp" | "system";

/** Duración de la reserva de un agente MCP; cada heartbeat la renueva. */
export const LEASE_MINUTES = Number(process.env.LEASE_MINUTES ?? 30);
const leaseUntil = () => new Date(Date.now() + LEASE_MINUTES * 60_000);

/** Primera columna (por posición) de una fase en un proyecto. */
export async function phaseColumn(projectId: string, phase: Phase, tx: Tx | typeof db = db) {
  const [c] = await tx
    .select()
    .from(columns)
    .where(and(eq(columns.projectId, projectId), eq(columns.phase, phase)))
    .orderBy(asc(columns.position))
    .limit(1);
  if (!c) throw new DomainError("BAD_COLUMN", `El proyecto no tiene columna de fase ${phase}`);
  return c;
}

/* ───────────────────────── Utilidades ───────────────────────── */

async function assigneeIdsOf(tx: Tx | typeof db, activityId: string) {
  const rows = await tx.select({ id: activityAssignees.userId }).from(activityAssignees).where(eq(activityAssignees.activityId, activityId));
  return rows.map((r) => r.id);
}

/** Carga la actividad comprobando que el actor puede verla. */
export async function loadActivityAccess(actor: Actor, activityId: string, tx: Tx | typeof db = db) {
  const [row] = await tx
    .select({ a: activities, col: columns, projectKey: projects.key })
    .from(activities)
    .innerJoin(columns, eq(columns.id, activities.columnId))
    .innerJoin(projects, eq(projects.id, activities.projectId))
    .where(eq(activities.id, activityId));
  if (!row) throw new DomainError("NOT_FOUND", "Actividad no encontrada");
  const assigneeIds = await assigneeIdsOf(tx, activityId);
  const isAssignee = assigneeIds.includes(actor.id);
  if (!seesEverything(actor) && !isAssignee) throw new DomainError("NOT_FOUND", "Actividad no encontrada o sin acceso");
  return { activity: row.a, column: row.col, projectKey: row.projectKey, assigneeIds, isAssignee };
}

/** Ejecución de trabajo (Proceso) en curso. Las sesiones de revisión/QA tienen su propio helper. */
async function activeRunOf(tx: Tx | typeof db, activityId: string) {
  const [r] = await tx
    .select()
    .from(runs)
    .where(and(eq(runs.activityId, activityId), eq(runs.status, "running"), eq(runs.kind, "work")))
    .orderBy(desc(runs.startedAt))
    .limit(1);
  return r ?? null;
}

/** Sesión de revisión/QA en curso (Inicio o Revisión); no mueve la actividad. */
async function activeSessionOf(tx: Tx | typeof db, activityId: string) {
  const [r] = await tx
    .select()
    .from(runs)
    .where(and(eq(runs.activityId, activityId), eq(runs.status, "running"), ne(runs.kind, "work")))
    .orderBy(desc(runs.startedAt))
    .limit(1);
  return r ?? null;
}

/** Cierra las sesiones de revisión/QA abiertas (al cambiar de fase o vencer la reserva). */
async function closeSessions(tx: Tx, activityId: string) {
  await tx
    .update(runs)
    .set({ status: "released", endedAt: new Date(), leaseExpiresAt: null })
    .where(and(eq(runs.activityId, activityId), eq(runs.status, "running"), ne(runs.kind, "work")));
}

async function lastRunWithStatus(tx: Tx, activityId: string, status: "submitted") {
  const [r] = await tx
    .select()
    .from(runs)
    .where(and(eq(runs.activityId, activityId), eq(runs.status, status)))
    .orderBy(desc(runs.startedAt))
    .limit(1);
  return r ?? null;
}

/** Inserta la actividad en `toColumnId` en la posición `index` y renumera la columna. */
export async function placeInColumn(tx: Tx, activityId: string, toColumnId: string, index: number) {
  const siblings = await tx
    .select({ id: activities.id })
    .from(activities)
    .where(and(eq(activities.columnId, toColumnId), ne(activities.id, activityId)))
    .orderBy(asc(activities.position), asc(activities.number));
  const idx = Math.max(0, Math.min(index, siblings.length));
  const ordered = [...siblings.slice(0, idx).map((s) => s.id), activityId, ...siblings.slice(idx).map((s) => s.id)];
  for (let i = 0; i < ordered.length; i++)
    await tx
      .update(activities)
      .set(ordered[i] === activityId ? { columnId: toColumnId, position: i, updatedAt: new Date() } : { position: i })
      .where(eq(activities.id, ordered[i]));
  return siblings.length;
}

/* ───────────────────────── Reordenar (misma fase) ───────────────────────── */

export async function reorderActivity(
  actor: Actor,
  activityId: string,
  toColumnId: string,
  index: number,
  via: Via = "web",
  actorAgentId: string | null = null,
) {
  return db.transaction(async (tx) => {
    const { activity, column: from, isAssignee } = await loadActivityAccess(actor, activityId, tx);
    const [to] = await tx.select().from(columns).where(eq(columns.id, toColumnId));
    if (!to || to.projectId !== activity.projectId) throw new DomainError("BAD_COLUMN", "Columna destino inválida");
    if (to.phase !== from.phase)
      throw new DomainError("PHASE_CHANGE", "Para cambiar de fase usa una transición (tomar, enviar a revisión, aprobar…)", "transition");
    const check = canReorder(actor, isAssignee);
    if (!check.ok) throw new DomainError("FORBIDDEN", check.reason);
    if (to.id !== from.id && to.wipLimit) {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(activities).where(eq(activities.columnId, to.id));
      if (n >= to.wipLimit) throw new DomainError("WIP_LIMIT", `La columna "${to.name}" alcanzó su límite de ${to.wipLimit}`);
    }
    await placeInColumn(tx, activityId, toColumnId, index);
    if (to.id !== from.id)
      await tx.insert(events).values({
        projectId: activity.projectId,
        activityId,
        actorUserId: actor.id,
        actorAgentId,
        via,
        type: "activity.column_changed",
        fromColumnId: from.id,
        toColumnId: to.id,
        fromPhase: from.phase,
        toPhase: to.phase,
      });
    return { from: from.name, to: to.name, moved: to.id !== from.id };
  });
}

/* ───────────────────────── Transiciones ───────────────────────── */

const optInt = z.coerce.number().int().min(0).max(2_000_000_000).nullable().optional();

export const transitionInput = z.object({
  toColumnId: z.uuid(),
  index: z.coerce.number().int().min(0).default(0),
  /** claim: agente que ejecuta (null = humano). */
  agentId: z.uuid().nullable().optional(),
  model: z.string().trim().max(80).nullable().optional(),
  /** submit: resumen de lo realizado. */
  summary: z.string().trim().max(20000).optional(),
  /** submit: consumo informado. */
  tokensIn: optInt,
  tokensOut: optInt,
  costUsd: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
  /** reject / reopen (obligatorio), release / approve (opcional). */
  reason: z.string().trim().max(10000).optional(),
});
export type TransitionInput = z.input<typeof transitionInput>;

export async function transition(actor: Actor, activityId: string, raw: TransitionInput, via: Via = "web", actorAgentId: string | null = null) {
  const input = transitionInput.parse(raw);
  return db.transaction(async (tx) => {
    const [principal] = await tx.select({ active: user.active }).from(user).where(eq(user.id, actor.id)).for("key share");
    if (!principal?.active) throw new DomainError("FORBIDDEN", "La cuenta está desactivada");
    // Bloquea la fila para evitar que dos actores (o agentes) hagan la misma transición a la vez.
    await tx.select({ id: activities.id }).from(activities).where(eq(activities.id, activityId)).for("update");
    const { activity, column: from, isAssignee, projectKey } = await loadActivityAccess(actor, activityId, tx);
    const [to] = await tx.select().from(columns).where(eq(columns.id, input.toColumnId));
    if (!to || to.projectId !== activity.projectId) throw new DomainError("BAD_COLUMN", "Columna destino inválida");

    if (from.phase === to.phase)
      throw from.phase === "PROCESO"
        ? new DomainError("ALREADY_CLAIMED", "La actividad ya fue tomada y está en Proceso", "get_next_activity")
        : new DomainError("SAME_PHASE", `La actividad ya está en ${from.phase}`, "get_activity");
    const type = resolveTransition(from.phase, to.phase);
    if (!type) throw new DomainError("INVALID_TRANSITION", `No se puede pasar de ${from.phase} a ${to.phase}`);
    const check = canChangePhase(actor, isAssignee, from.phase, to.phase);
    if (!check.ok) throw new DomainError("FORBIDDEN_TRANSITION", check.reason);

    if (to.wipLimit) {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(activities).where(eq(activities.columnId, to.id));
      if (n >= to.wipLimit) throw new DomainError("WIP_LIMIT", `La columna "${to.name}" alcanzó su límite de ${to.wipLimit}`);
    }

    const ref = `${projectKey}-${activity.number}`;
    const payload: Record<string, unknown> = { ref };
    const comment = (kind: "rejection" | "approval" | "release" | "reopen", body?: string) =>
      body ? tx.insert(comments).values({ activityId, authorUserId: actor.id, authorAgentId: actorAgentId, kind, body }) : null;

    // Una sesión de revisión/QA no sobrevive a un cambio de fase.
    await closeSessions(tx, activityId);

    switch (type) {
      case "claim": {
        if (await activeRunOf(tx, activityId)) throw new DomainError("ALREADY_CLAIMED", "La actividad ya tiene una ejecución en curso");
        let model = input.model || null;
        let agentName: string | null = null;
        // Por MCP el agente es siempre el del token.
        if (actorAgentId) input.agentId = actorAgentId;
        if (input.agentId) {
          const [ag] = await tx.select().from(agents).where(eq(agents.id, input.agentId)).for("key share");
          if (!ag || !ag.active) throw new DomainError("BAD_AGENT", "Agente no encontrado o inactivo");
          if (ag.ownerUserId !== actor.id && !isAdminOrAbove(actor))
            throw new DomainError("FORBIDDEN", "Solo puedes usar agentes de los que eres responsable");
          model ??= ag.defaultModel;
          agentName = ag.name;
        }
        const lease = via === "mcp" ? leaseUntil() : null;
        const [run] = await tx
          .insert(runs)
          .values({ activityId, userId: actor.id, agentId: input.agentId ?? null, model, leaseExpiresAt: lease, heartbeatAt: lease ? new Date() : null })
          .returning();
        Object.assign(payload, { runId: run.id, agentId: run.agentId, agentName, model, leaseExpiresAt: lease?.toISOString() });
        break;
      }
      case "release": {
        const run = await activeRunOf(tx, activityId);
        if (run) await tx.update(runs).set({ status: "released", endedAt: new Date() }).where(eq(runs.id, run.id));
        await comment("release", input.reason);
        Object.assign(payload, { runId: run?.id, reason: input.reason });
        break;
      }
      case "submit": {
        const run = await activeRunOf(tx, activityId);
        if (!run) throw new DomainError("NO_ACTIVE_RUN", "La actividad no tiene una ejecución en curso", "claim_activity");
        if (!input.summary || input.summary.length < 3)
          throw new DomainError("SUMMARY_REQUIRED", "Escribe un resumen de lo realizado para enviar a Revisión");
        const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(evidences).where(eq(evidences.runId, run.id));
        if (n === 0)
          throw new DomainError("EVIDENCE_REQUIRED", "Para pasar a Revisión necesitas al menos 1 evidencia", "upload_evidence");
        await tx
          .update(runs)
          .set({
            status: "submitted",
            summary: input.summary,
            tokensIn: input.tokensIn ?? null,
            tokensOut: input.tokensOut ?? null,
            costUsd: input.costUsd != null ? String(input.costUsd) : null,
            endedAt: new Date(),
          })
          .where(eq(runs.id, run.id));
        Object.assign(payload, { runId: run.id, evidences: n });
        break;
      }
      case "approve": {
        const run = await lastRunWithStatus(tx, activityId, "submitted");
        if (run) await tx.update(runs).set({ status: "approved" }).where(eq(runs.id, run.id));
        await comment("approval", input.reason);
        Object.assign(payload, { runId: run?.id });
        break;
      }
      case "reject": {
        if (!input.reason || input.reason.length < 3) throw new DomainError("REASON_REQUIRED", "Indica el motivo de la devolución");
        const run = await lastRunWithStatus(tx, activityId, "submitted");
        if (run) await tx.update(runs).set({ status: "rejected" }).where(eq(runs.id, run.id));
        // Se abre una nueva ejecución con el mismo responsable y agente para corregir
        // (así, en Proceso siempre hay una ejecución en curso a la que asociar evidencias).
        const [next] = await tx
          .insert(runs)
          .values({
            activityId,
            // Sin envío previo (datos antiguos): responsable = primer asignado.
            userId:
              run?.userId ??
              (await tx.select({ id: activityAssignees.userId }).from(activityAssignees).where(eq(activityAssignees.activityId, activityId)).limit(1))[0]?.id ??
              null,
            agentId: run?.agentId ?? null,
            model: run?.model ?? null,
            leaseExpiresAt: run?.agentId && run.leaseExpiresAt ? leaseUntil() : null,
          })
          .returning();
        payload.newRunId = next.id;
        await tx.update(activities).set({ rejectCount: sql`${activities.rejectCount} + 1` }).where(eq(activities.id, activityId));
        await comment("rejection", input.reason);
        Object.assign(payload, { runId: run?.id, reason: input.reason });
        break;
      }
      case "reopen": {
        if (!input.reason || input.reason.length < 3) throw new DomainError("REASON_REQUIRED", "Indica el motivo para reabrir");
        await comment("reopen", input.reason);
        if (to.phase === "PROCESO")
          await tx.insert(runs).values({ activityId, userId: actor.id });
        payload.reason = input.reason;
        break;
      }
    }

    await placeInColumn(tx, activityId, to.id, input.index);
    await tx.insert(events).values({
      projectId: activity.projectId,
      activityId,
      actorUserId: actor.id,
      actorAgentId,
      via,
      type: `activity.${type}`,
      fromColumnId: from.id,
      toColumnId: to.id,
      fromPhase: from.phase,
      toPhase: to.phase,
      payload,
    });
    return { type, ref };
  });
}

/* ───────────────────────── Reserva (lease) y heartbeat ───────────────────────── */

export const heartbeatInput = z.object({
  progress: z.coerce.number().int().min(0).max(100).optional(),
  note: z.string().trim().max(500).optional(),
});

/**
 * Renueva la reserva del agente sobre su ejecución (Proceso) o su sesión de revisión/QA
 * (Inicio, Revisión) e informa progreso.
 */
export async function heartbeat(actor: Actor, activityId: string, agentId: string, raw: z.input<typeof heartbeatInput>) {
  const input = heartbeatInput.parse(raw);
  return db.transaction(async (tx) => {
    await tx.select({ id: activities.id }).from(activities).where(eq(activities.id, activityId)).for("update");
    const { activity, column } = await loadActivityAccess(actor, activityId, tx);
    if (column.phase === "FIN") throw new DomainError("NOT_IN_PROGRESS", "La actividad ya está terminada", "get_activity");
    const working = column.phase === "PROCESO";
    const run = working ? await activeRunOf(tx, activityId) : await activeSessionOf(tx, activityId);
    if (!run)
      throw new DomainError(
        "NO_ACTIVE_RUN",
        working ? "La actividad no tiene una ejecución en curso" : "La actividad no tiene una sesión de trabajo en curso",
        working ? "claim_activity" : "start_session",
      );
    if (run.agentId && run.agentId !== agentId)
      throw new DomainError("NOT_YOUR_RUN", "La ejecución en curso pertenece a otro agente", "get_next_activity");
    const lease = leaseUntil();
    await tx
      .update(runs)
      .set({
        agentId,
        leaseExpiresAt: lease,
        heartbeatAt: new Date(),
        ...(input.progress != null ? { progress: input.progress } : {}),
        ...(input.note ? { progressNote: input.note } : {}),
      })
      .where(eq(runs.id, run.id));
    // Solo se registra (y se notifica en vivo) si cambió el porcentaje o la nota.
    if (
      hasProgressChanged(
        { progress: run.progress, note: run.progressNote },
        { progress: input.progress, note: input.note },
      )
    )
      await tx.insert(events).values({
        projectId: activity.projectId,
        activityId,
        actorUserId: actor.id,
        actorAgentId: agentId,
        via: "mcp",
        type: "activity.progress",
        payload: {
          progress: input.progress ?? run.progress,
          ...(input.note ? { note: input.note } : {}),
          kind: run.kind,
        },
      });
    return { leaseExpiresAt: lease.toISOString(), progress: input.progress ?? run.progress };
  });
}

/* ───────────────────────── Sesiones de revisión / QA ───────────────────────── */

export const sessionInput = z.object({
  kind: z.enum(["review", "qa"]),
  /** Agente que trabaja (null = una persona). Por MCP es siempre el del token. */
  agentId: z.uuid().nullable().optional(),
  model: z.string().trim().max(80).nullable().optional(),
  note: z.string().trim().max(500).optional(),
});
export type SessionInput = z.input<typeof sessionInput>;

/**
 * Declara que alguien (persona o agente) está revisando o probando la actividad en Inicio o
 * Revisión. Solo hay una sesión a la vez; no cambia de columna ni de fase.
 */
export async function startSession(actor: Actor, activityId: string, raw: SessionInput, via: Via = "web", actorAgentId: string | null = null) {
  const input = sessionInput.parse(raw);
  return db.transaction(async (tx) => {
    await tx.select({ id: activities.id }).from(activities).where(eq(activities.id, activityId)).for("update");
    const { activity, column, isAssignee, projectKey } = await loadActivityAccess(actor, activityId, tx);
    const check = canReorder(actor, isAssignee);
    if (!check.ok) throw new DomainError("FORBIDDEN", check.reason);
    if (column.phase === "PROCESO")
      throw new DomainError("USE_CLAIM", "En Proceso el trabajo se declara con la ejecución (claim_activity y heartbeat)", "heartbeat");
    if (column.phase === "FIN") throw new DomainError("NOT_IN_PROGRESS", "La actividad ya está terminada", "get_activity");
    if ((await activeSessionOf(tx, activityId)) || (await activeRunOf(tx, activityId)))
      throw new DomainError("SESSION_ACTIVE", "La actividad ya tiene a alguien trabajando", "get_activity");

    const agentId = actorAgentId ?? input.agentId ?? null;
    let agentName: string | null = null;
    if (agentId) {
      const [ag] = await tx.select().from(agents).where(eq(agents.id, agentId)).for("key share");
      if (!ag || !ag.active) throw new DomainError("BAD_AGENT", "Agente no encontrado o inactivo");
      if (ag.ownerUserId !== actor.id && !isAdminOrAbove(actor))
        throw new DomainError("FORBIDDEN", "Solo puedes usar agentes de los que eres responsable");
      agentName = ag.name;
    }
    const lease = via === "mcp" ? leaseUntil() : null;
    const [run] = await tx
      .insert(runs)
      .values({
        activityId,
        userId: actor.id,
        agentId,
        model: input.model ?? null,
        kind: input.kind,
        leaseExpiresAt: lease,
        heartbeatAt: lease ? new Date() : null,
        progressNote: input.note ?? null,
      })
      .returning();
    await tx.insert(events).values({
      projectId: activity.projectId,
      activityId,
      actorUserId: actor.id,
      actorAgentId,
      via,
      type: "activity.session_started",
      payload: { ref: `${projectKey}-${activity.number}`, runId: run.id, kind: input.kind, agentName },
    });
    return { runId: run.id, kind: input.kind, leaseExpiresAt: lease?.toISOString() ?? null };
  });
}

/** Termina la sesión de revisión/QA en curso. La puede cerrar quien la abrió, su agente o un Admin. */
export async function endSession(actor: Actor, activityId: string, via: Via = "web", actorAgentId: string | null = null) {
  return db.transaction(async (tx) => {
    await tx.select({ id: activities.id }).from(activities).where(eq(activities.id, activityId)).for("update");
    const { activity, projectKey } = await loadActivityAccess(actor, activityId, tx);
    const run = await activeSessionOf(tx, activityId);
    if (!run) throw new DomainError("NO_ACTIVE_RUN", "La actividad no tiene una sesión de trabajo en curso", "get_activity");
    const own = run.userId === actor.id && (!run.agentId || run.agentId === actorAgentId || !actorAgentId);
    if (!own && !isAdminOrQA(actor)) throw new DomainError("FORBIDDEN", "Solo quien inició la sesión, un Admin o QA puede cerrarla");
    await tx.update(runs).set({ status: "released", endedAt: new Date(), leaseExpiresAt: null }).where(eq(runs.id, run.id));
    await tx.insert(events).values({
      projectId: activity.projectId,
      activityId,
      actorUserId: actor.id,
      actorAgentId,
      via,
      type: "activity.session_ended",
      payload: { ref: `${projectKey}-${activity.number}`, runId: run.id, kind: run.kind },
    });
    return { runId: run.id, kind: run.kind };
  });
}

/**
 * Libera las actividades cuya reserva venció (el agente dejó de enviar heartbeat).
 * Se ejecuta periódicamente desde instrumentation.ts.
 */
export async function expireLeases() {
  // Antes, una devolución perdía la reserva del envío MCP. El evento enlaza
  // ambas ejecuciones y permite distinguirlas de asignaciones manuales.
  const overdue = sql`(
    ${runs.leaseExpiresAt} <= now() or (
      ${runs.leaseExpiresAt} is null and ${runs.agentId} is not null
      and ${runs.kind} = 'work'
      and coalesce(${runs.heartbeatAt}, ${runs.startedAt}) <= now() - ${LEASE_MINUTES} * interval '1 minute'
      and exists (
        select 1 from ${events} e
        join ${runs} previous on previous.id::text = e.payload->>'runId'
        where e.activity_id = ${runs.activityId} and e.type = 'activity.reject'
          and e.payload->>'newRunId' = ${runs.id}::text
          and previous.activity_id = ${runs.activityId} and previous.lease_expires_at is not null
      )
    )
  )`;
  const expired = await db
    .select({ runId: runs.id, activityId: runs.activityId })
    .from(runs)
    .where(and(eq(runs.status, "running"), overdue));
  let released = 0;
  for (const r of expired) {
    const changed = await db.transaction(async (tx) => {
      const [locked] = await tx.select().from(activities).where(eq(activities.id, r.activityId)).for("update");
      if (!locked) return false;
      const [run] = await tx.update(runs)
        .set({ status: "released", endedAt: new Date(), leaseExpiresAt: null })
        .where(and(eq(runs.id, r.runId), eq(runs.status, "running"), overdue))
        .returning();
      if (!run) return false;
      if (run.kind !== "work") {
        // Sesión de revisión/QA: se cierra sin mover la actividad.
        await tx.insert(events).values({
          projectId: locked.projectId,
          activityId: locked.id,
          actorAgentId: run.agentId,
          via: "system",
          type: "activity.session_ended",
          payload: { runId: run.id, kind: run.kind, reason: "lease_expired" },
        });
        return true;
      }
      const [from] = await tx.select().from(columns).where(eq(columns.id, locked.columnId));
      if (from.phase !== "PROCESO") return true;
      const to = await phaseColumn(locked.projectId, "INICIO", tx);
      const body = `Reserva vencida: el agente dejó de enviar heartbeat durante más de ${LEASE_MINUTES} min. La actividad vuelve a Inicio.`;
      await tx.insert(comments).values({ activityId: locked.id, authorAgentId: run.agentId, kind: "release", body });
      await placeInColumn(tx, locked.id, to.id, 0);
      await tx.insert(events).values({
        projectId: locked.projectId,
        activityId: locked.id,
        actorAgentId: run.agentId,
        via: "system",
        type: "activity.release",
        fromColumnId: from.id,
        toColumnId: to.id,
        fromPhase: from.phase,
        toPhase: to.phase,
        payload: { runId: run.id, reason: "lease_expired" },
      });
      return true;
    }).catch((error) => {
      console.error("[lease] Error al liberar ejecución", r.runId, error);
      return false;
    });
    if (changed) released++;
  }
  return released;
}

/* ───────────────────────── Comentarios ───────────────────────── */

export async function addComment(actor: Actor, activityId: string, body: string, via: Via = "web", agentId: string | null = null) {
  if (!canComment(actor)) throw new DomainError("FORBIDDEN", "El rol Visor es de solo lectura");
  const text = z.string().trim().min(1, "El comentario está vacío").max(10000).parse(body);
  const { activity } = await loadActivityAccess(actor, activityId);
  await db.transaction(async (tx) => {
    const [c] = await tx.insert(comments).values({ activityId, authorUserId: actor.id, authorAgentId: agentId, body: text }).returning();
    await tx.insert(events).values({ projectId: activity.projectId, activityId, actorUserId: actor.id, actorAgentId: agentId, via, type: "comment.created", payload: { commentId: c.id } });
  });
}

/* ───────────────────────── Evidencias ───────────────────────── */

const MAX_FILE_MB = Number(process.env.MAX_UPLOAD_MB ?? 20);
/** Tipos de archivo aceptados. SVG/HTML se excluyen a propósito (riesgo de XSS al mostrarlos). */
const ALLOWED_MIME = [
  /^image\/(png|jpeg|webp|gif|avif)$/,
  /^application\/(pdf|json|zip|x-zip-compressed|gzip|x-gzip|x-tar)$/,
  /^text\/(plain|csv|markdown|x-log)$/,
  /^video\/(mp4|webm)$/,
];
export const INLINE_IMAGE_MIME = /^image\/(png|jpeg|webp|gif|avif)$/;

export const evidenceInput = z
  .object({
    type: z.enum(EVIDENCE_TYPES),
    title: z.string().trim().min(1, "Ponle un título a la evidencia").max(200),
    url: z.url("URL inválida").max(2000).optional().or(z.literal("").transform(() => undefined)),
    content: z.string().max(200_000).optional(),
  })
  .superRefine((v, ctx) => {
    if ((v.type === "link" || v.type === "pr") && !v.url) ctx.addIssue({ code: "custom", message: "Indica la URL", path: ["url"] });
    if ((v.type === "text" || v.type === "log" || v.type === "test") && !v.content?.trim() && !v.url)
      ctx.addIssue({ code: "custom", message: "Escribe el contenido", path: ["content"] });
  });

export async function addEvidence(
  actor: Actor,
  activityId: string,
  raw: z.input<typeof evidenceInput>,
  file?: File | null,
  via: Via = "web",
  agentId: string | null = null,
) {
  const data = evidenceInput.parse(raw);
  const { activity, column, isAssignee } = await loadActivityAccess(actor, activityId);
  const check = canAddEvidence(actor, isAssignee, column.phase);
  if (!check.ok) throw new DomainError("FORBIDDEN", check.reason);

  const fileType = data.type === "image" || data.type === "file";
  if (fileType && (!file || file.size === 0)) throw new DomainError("FILE_REQUIRED", "Adjunta un archivo");
  if (file && file.size > 0) {
    if (file.size > MAX_FILE_MB * 1024 * 1024) throw new DomainError("FILE_TOO_LARGE", `El archivo supera ${MAX_FILE_MB} MB`);
    if (!ALLOWED_MIME.some((re) => re.test(file.type))) throw new DomainError("FILE_TYPE", `Tipo de archivo no permitido (${file.type || "desconocido"})`);
    if (data.type === "image" && !INLINE_IMAGE_MIME.test(file.type)) throw new DomainError("FILE_TYPE", "La evidencia de tipo imagen debe ser PNG, JPG, WEBP, GIF o AVIF");
  }

  // Se asocia a la ejecución en curso o, en Revisión, a la última enviada.
  const [run] = await db
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.activityId, activityId), inArray(runs.status, ["running", "submitted"])))
    .orderBy(desc(runs.startedAt))
    .limit(1);

  const stored = file && file.size > 0 ? await saveFile(`${activity.projectId}/${activityId}`, file) : null;
  try {
    const [ev] = await db
      .insert(evidences)
      .values({
        activityId,
        runId: run?.id ?? null,
        type: data.type,
        title: data.title,
        url: data.url ?? null,
        content: data.content?.trim() || null,
        storageKey: stored?.key ?? null,
        fileName: stored ? file!.name.slice(0, 200) : null,
        mime: stored ? file!.type : null,
        size: stored ? file!.size : null,
        createdByUserId: actor.id,
        createdByAgentId: agentId,
      })
      .returning();
    await db.insert(events).values({
      projectId: activity.projectId,
      activityId,
      actorUserId: actor.id,
      actorAgentId: agentId,
      via,
      type: "evidence.added",
      payload: { evidenceId: ev.id, evidenceType: ev.type, title: ev.title, runId: ev.runId },
    });
    return ev;
  } catch (e) {
    if (stored) await removeFile(stored.key);
    throw e;
  }
}

export async function deleteEvidence(actor: Actor, evidenceId: string) {
  const [ev] = await db.select().from(evidences).where(eq(evidences.id, evidenceId));
  if (!ev) throw new DomainError("NOT_FOUND", "Evidencia no encontrada");
  const { activity, column, isAssignee } = await loadActivityAccess(actor, ev.activityId);
  // Solo mientras la actividad sigue en Proceso, y solo su autor o un Admin.
  if (column.phase !== "PROCESO") throw new DomainError("FORBIDDEN", "Solo se pueden quitar evidencias mientras la actividad está en Proceso");
  if (!isAdminOrAbove(actor) && !(isAssignee && ev.createdByUserId === actor.id))
    throw new DomainError("FORBIDDEN", "Solo el autor o un Admin pueden quitar esta evidencia");
  await db.delete(evidences).where(eq(evidences.id, evidenceId));
  if (ev.storageKey) await removeFile(ev.storageKey);
  await db.insert(events).values({ projectId: activity.projectId, activityId: ev.activityId, actorUserId: actor.id, type: "evidence.removed", payload: { title: ev.title } });
}

/** Devuelve la evidencia si el actor puede verla (para servir el archivo). */
export async function getEvidenceForDownload(actor: Actor, evidenceId: string) {
  const [ev] = await db.select().from(evidences).where(eq(evidences.id, evidenceId));
  if (!ev) throw new DomainError("NOT_FOUND", "Evidencia no encontrada");
  await loadActivityAccess(actor, ev.activityId);
  return ev;
}

/* ───────────────────────── Detalle completo ───────────────────────── */

export async function getActivityDetail(actor: Actor, activityId: string) {
  const access = await loadActivityAccess(actor, activityId);
  const { activity } = access;

  const [assignees, runRows, evidenceRows, commentRows, eventRows, subtasks, agentRows] = await Promise.all([
    db
      .select({ id: user.id, name: user.name })
      .from(activityAssignees)
      .innerJoin(user, eq(user.id, activityAssignees.userId))
      .where(eq(activityAssignees.activityId, activityId)),
    db
      .select({
        id: runs.id,
        status: runs.status,
        kind: runs.kind,
        model: runs.model,
        summary: runs.summary,
        tokensIn: runs.tokensIn,
        tokensOut: runs.tokensOut,
        costUsd: runs.costUsd,
        startedAt: runs.startedAt,
        endedAt: runs.endedAt,
        userName: user.name,
        agentName: agents.name,
        agentKind: agents.kind,
        progress: runs.progress,
        progressNote: runs.progressNote,
        heartbeatAt: runs.heartbeatAt,
        leaseExpiresAt: runs.leaseExpiresAt,
      })
      .from(runs)
      .leftJoin(user, eq(user.id, runs.userId))
      .leftJoin(agents, eq(agents.id, runs.agentId))
      .where(eq(runs.activityId, activityId))
      .orderBy(desc(runs.startedAt)),
    db
      .select({
        id: evidences.id,
        runId: evidences.runId,
        type: evidences.type,
        title: evidences.title,
        url: evidences.url,
        content: evidences.content,
        fileName: evidences.fileName,
        mime: evidences.mime,
        size: evidences.size,
        hasFile: sql<boolean>`${evidences.storageKey} is not null`,
        createdAt: evidences.createdAt,
        createdByUserId: evidences.createdByUserId,
        authorName: user.name,
      })
      .from(evidences)
      .leftJoin(user, eq(user.id, evidences.createdByUserId))
      .where(eq(evidences.activityId, activityId))
      .orderBy(desc(evidences.createdAt)),
    db
      .select({
        id: comments.id,
        kind: comments.kind,
        body: comments.body,
        createdAt: comments.createdAt,
        authorName: user.name,
        agentName: agents.name,
      })
      .from(comments)
      .leftJoin(user, eq(user.id, comments.authorUserId))
      .leftJoin(agents, eq(agents.id, comments.authorAgentId))
      .where(eq(comments.activityId, activityId))
      .orderBy(asc(comments.createdAt)),
    db
      .select({
        id: events.id,
        type: events.type,
        via: events.via,
        fromPhase: events.fromPhase,
        toPhase: events.toPhase,
        payload: events.payload,
        createdAt: events.createdAt,
        actorName: user.name,
        agentName: agents.name,
      })
      .from(events)
      .leftJoin(user, eq(user.id, events.actorUserId))
      .leftJoin(agents, eq(agents.id, events.actorAgentId))
      .where(eq(events.activityId, activityId))
      .orderBy(desc(events.createdAt))
      .limit(200),
    db
      .select({ id: activities.id, number: activities.number, title: activities.title, phase: columns.phase })
      .from(activities)
      .innerJoin(columns, eq(columns.id, activities.columnId))
      .where(eq(activities.parentId, activityId))
      .orderBy(asc(activities.number)),
    db
      .select({ id: agents.id, name: agents.name, kind: agents.kind, defaultModel: agents.defaultModel, ownerUserId: agents.ownerUserId })
      .from(agents)
      .where(isAdminOrAbove(actor) ? eq(agents.active, true) : and(eq(agents.active, true), eq(agents.ownerUserId, actor.id)))
      .orderBy(asc(agents.name)),
  ]);

  const activeRun = runRows.find((r) => r.status === "running") ?? null;
  return {
    ...access,
    activity: { ...activity, assignees },
    runs: runRows,
    activeRun,
    evidences: evidenceRows,
    comments: commentRows,
    events: eventRows,
    subtasks,
    agents: agentRows,
  };
}

export type ActivityDetail = Awaited<ReturnType<typeof getActivityDetail>>;
export type { EvidenceType };
