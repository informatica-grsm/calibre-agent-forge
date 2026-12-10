import "server-only";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { activities, activityAssignees, agents, apiTokens, columns, comments, events, evidences, projectMembers, projects, runs, session, user, type Phase } from "@/db/schema";
import { assert, can, DomainError, type Actor } from "./permissions";
import { phaseColumn, placeInColumn } from "./workflow";

/**
 * Desactivar con traspaso.
 *
 * Desactivar nunca borra: historial, evidencias, comentarios y métricas se conservan.
 * Lo pendiente se reparte así:
 *  - Inicio / Revisión: se quita a la persona de los asignados y entra quien elijas (o queda sin asignar).
 *  - Proceso: su ejecución se cierra como interrumpida y la actividad vuelve a Inicio con un comentario.
 *  - Terminado: no cambia (sigue figurando como autora).
 *  - Agentes: pasan a otro responsable (con sus tokens revocados) o quedan desactivados.
 *  - Proyectos: sale de los miembros; los que dirigía pasan a otro responsable.
 */


export type OffboardingSummary = Awaited<ReturnType<typeof getOffboardingSummary>>;

export async function getOffboardingSummary(actor: Actor, userId: string) {
  assert(can.manageUsers(actor), "Solo el Super Admin gestiona usuarios");
  const [target] = await db.select({ id: user.id, name: user.name, role: user.role, active: user.active }).from(user).where(eq(user.id, userId));
  if (!target) throw new DomainError("NOT_FOUND", "Usuario no encontrado");

  const open = await db
    .select({
      id: activities.id,
      ref: sql<string>`${projects.key} || '-' || ${activities.number}`,
      title: activities.title,
      phase: columns.phase,
      others: sql<number>`(select count(*)::int from ${activityAssignees} aa where aa.activity_id = ${activities.id} and aa.user_id <> ${userId})`,
    })
    .from(activityAssignees)
    .innerJoin(activities, eq(activities.id, activityAssignees.activityId))
    .innerJoin(columns, eq(columns.id, activities.columnId))
    .innerJoin(projects, eq(projects.id, activities.projectId))
    .where(and(eq(activityAssignees.userId, userId), ne(columns.phase, "FIN")))
    .orderBy(asc(projects.key), asc(activities.number));

  // Ejecuciones en curso de las que es responsable (incluye las de sus agentes), aunque ya no esté asignada.
  const running = await db
    .select({ id: activities.id, ref: sql<string>`${projects.key} || '-' || ${activities.number}`, title: activities.title, agentId: runs.agentId })
    .from(runs)
    .innerJoin(activities, eq(activities.id, runs.activityId))
    .innerJoin(projects, eq(projects.id, activities.projectId))
    .where(and(eq(runs.userId, userId), eq(runs.status, "running")));

  const ownAgents = await db
    .select({ id: agents.id, name: agents.name, kind: agents.kind, active: agents.active })
    .from(agents)
    .where(eq(agents.ownerUserId, userId));
  const ownedProjects = await db.select({ id: projects.id, key: projects.key, name: projects.name }).from(projects).where(and(eq(projects.ownerId, userId), isNull(projects.archivedAt)));
  const memberOf = await db
    .select({ id: projects.id, key: projects.key })
    .from(projectMembers)
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .where(eq(projectMembers.userId, userId));

  // Candidatos: personas activas que pueden trabajar (el Visor no puede recibir tareas).
  const candidates = await db
    .select({ id: user.id, name: user.name, role: user.role })
    .from(user)
    .where(and(eq(user.active, true), ne(user.id, userId), ne(user.role, "VIEWER")))
    .orderBy(asc(user.name));

  const byPhase = (p: Phase) => open.filter((a) => a.phase === p);
  const runningIds = new Set(running.map((r) => r.id));
  return {
    target,
    inicio: byPhase("INICIO"),
    proceso: [...byPhase("PROCESO"), ...running.filter((r) => !open.some((a) => a.id === r.id)).map((r) => ({ ...r, phase: "PROCESO" as Phase, others: 0 }))],
    revision: byPhase("REVISION"),
    runningIds: [...runningIds],
    agents: ownAgents.filter((a) => a.active),
    ownedProjects,
    memberOf,
    candidates,
    /** Actividades que quedarían sin nadie asignado si no eliges a quién pasarlas. */
    wouldBeOrphan: open.filter((a) => a.others === 0).length,
  };
}

export const handoverInput = z.object({
  /** Quién recibe las actividades pendientes; null = quedan sin asignar (o con los demás asignados). */
  assignTo: z.string().min(1).nullable(),
  /** Nuevo responsable de sus agentes; null = se desactivan. */
  agentsTo: z.string().min(1).nullable(),
  /** Nuevo responsable de los proyectos que dirigía; null = quien desactiva. */
  projectsTo: z.string().min(1).nullable(),
  note: z.string().trim().max(500).optional(),
});

export async function deactivateWithHandover(actor: Actor, userId: string, raw: z.input<typeof handoverInput>) {
  return offboardUser(actor, userId, raw, false);
}

export async function removeUser(actor: Actor, userId: string) {
  await offboardUser(actor, z.string().min(1).max(128).parse(userId), { assignTo: null, agentsTo: null, projectsTo: null }, true);
}

async function offboardUser(actor: Actor, userId: string, raw: z.input<typeof handoverInput>, remove: boolean) {
  assert(can.manageUsers(actor), "Solo el Super Admin gestiona usuarios");
  if (userId === actor.id) throw new DomainError("SELF_LOCKOUT", "No puedes desactivarte a ti mismo");
  const input = handoverInput.parse(raw);

  const [target] = await db.select().from(user).where(eq(user.id, userId));
  if (!target) throw new DomainError("NOT_FOUND", "Usuario no encontrado");
  if (!target.active && !remove) throw new DomainError("ALREADY_INACTIVE", `${target.name} ya está desactivado`);

  // Los receptores deben existir, estar activos y no ser el propio usuario.
  const receivers = [input.assignTo, input.agentsTo, input.projectsTo].filter((x): x is string => !!x);
  if (receivers.includes(userId)) throw new DomainError("BAD_INPUT", "No puedes traspasar a la misma persona que desactivas");
  const valid = receivers.length
    ? await db.select({ id: user.id, name: user.name, role: user.role }).from(user).where(and(inArray(user.id, receivers), eq(user.active, true)))
    : [];
  const who = (id: string | null) => (id ? valid.find((v) => v.id === id) : undefined);
  for (const id of receivers) if (!who(id)) throw new DomainError("BAD_INPUT", "La persona elegida para el traspaso no existe o está desactivada");
  if (input.assignTo && who(input.assignTo)!.role === "VIEWER") throw new DomainError("BAD_INPUT", "Un Visor no puede recibir actividades");
  if (input.agentsTo && who(input.agentsTo)!.role === "VIEWER") throw new DomainError("BAD_INPUT", "Un Visor no puede ser responsable de agentes");
  const assignee = who(input.assignTo);
  const projectOwner = input.projectsTo ?? actor.id;

  return db.transaction(async (tx) => {
    // Bloquea la fila para que dos desactivaciones simultáneas no se pisen.
    const lockedUsers = await tx.select().from(user).where(inArray(user.id, [actor.id, userId])).orderBy(asc(user.id)).for("update");
    const lockedActor = lockedUsers.find((row) => row.id === actor.id);
    assert(lockedActor?.active === true && lockedActor.role === "SUPER_ADMIN");
    const locked = lockedUsers.find((row) => row.id === userId);
    if (!locked) throw new DomainError("NOT_FOUND", "Usuario no encontrado");
    if (locked.archivedAt) throw new DomainError("ARCHIVED", "El usuario ya está archivado");
    if (!locked.active && !remove) throw new DomainError("ALREADY_INACTIVE", `${target.name} ya está desactivado`);
    if (remove) {
      const [pending] = await tx.select({ id: runs.id }).from(runs).where(and(eq(runs.userId, userId), eq(runs.status, "submitted"))).limit(1);
      if (pending) throw new DomainError("USER_BUSY", "Resuelve las ejecuciones en revisión antes de eliminar el usuario");
      const { rows: [history] } = await tx.execute<{ found: boolean }>(sql`
        select exists(select 1 from ${projects} where ${projects.ownerId} = ${userId})
            or exists(select 1 from ${projectMembers} where ${projectMembers.userId} = ${userId})
            or exists(select 1 from ${activities} where ${activities.createdById} = ${userId})
            or exists(select 1 from ${activityAssignees} where ${activityAssignees.userId} = ${userId})
            or exists(select 1 from ${agents} where ${agents.ownerUserId} = ${userId})
            or exists(select 1 from ${runs} where ${runs.userId} = ${userId})
            or exists(select 1 from ${comments} where ${comments.authorUserId} = ${userId})
            or exists(select 1 from ${evidences} where ${evidences.createdByUserId} = ${userId})
            or exists(select 1 from ${apiTokens} where ${apiTokens.createdById} = ${userId})
            or exists(select 1 from ${events} where ${events.actorUserId} = ${userId}
              or ${events.payload}->>'userId' = ${userId}
              or ${events.payload}->>'fromUserId' = ${userId} or ${events.payload}->>'toUserId' = ${userId}
              or ${events.payload}->'memberIds' @> ${JSON.stringify([userId])}::jsonb
              or ${events.payload}->'assigneeIds' @> ${JSON.stringify([userId])}::jsonb
              or ${events.payload}#>>'{assignTo,id}' = ${userId}
              or ${events.payload}#>>'{agentsTo,id}' = ${userId}
              or ${events.payload}->>'projectsTo' = ${userId}
              or ${events.payload}#>>'{projectsTo,id}' = ${userId}) as found
      `);
      if (!history.found) {
        await tx.delete(user).where(eq(user.id, userId));
        await tx.insert(events).values({ actorUserId: actor.id, type: "user.deleted", payload: { userId } });
        return { interrupted: 0, reassigned: 0, unassigned: 0, agentsMoved: 0, agentsDisabled: 0, tokensRevoked: 0, projectsMoved: 0 };
      }
    }
    const now = new Date();
    await tx.update(user).set({ active: false, updatedAt: now, ...(remove ? { archivedAt: now } : {}) }).where(eq(user.id, userId));
    if (remove) await tx.delete(session).where(eq(session.userId, userId));

    const result = { interrupted: [] as string[], reassigned: [] as string[], unassigned: [] as string[], agentsMoved: 0, agentsDisabled: 0, tokensRevoked: 0, projectsMoved: 0 };

    // 1) Proceso: cierra sus ejecuciones en curso y devuelve las actividades a Inicio.
    const running = await tx.select().from(runs).where(and(eq(runs.userId, userId), eq(runs.status, "running")));
    for (const run of running) {
      const [act] = await tx.select().from(activities).where(eq(activities.id, run.activityId)).for("update");
      if (!act) continue;
      const [from] = await tx.select().from(columns).where(eq(columns.id, act.columnId));
      await tx.update(runs).set({ status: "released", endedAt: new Date(), leaseExpiresAt: null }).where(eq(runs.id, run.id));
      if (from.phase === "PROCESO") {
        const to = await phaseColumn(act.projectId, "INICIO", tx);
        await placeInColumn(tx, act.id, to.id, 0);
        await tx.insert(events).values({
          projectId: act.projectId,
          activityId: act.id,
          actorUserId: actor.id,
          via: "system",
          type: "activity.release",
          fromColumnId: from.id,
          toColumnId: to.id,
          fromPhase: from.phase,
          toPhase: to.phase,
          payload: { runId: run.id, reason: "user_deactivated", userId },
        });
      }
      const body =
        `Ejecución interrumpida: ${target.name} fue desactivado. La actividad vuelve a Inicio; las evidencias se conservan` +
        (assignee ? ` y queda asignada a ${assignee.name} para retomarla.` : ".") +
        (input.note ? `\n\nNota: ${input.note}` : "");
      await tx.insert(comments).values({ activityId: act.id, authorUserId: actor.id, kind: "release", body });
      result.interrupted.push(act.id);
    }

    // 2) Asignaciones pendientes (Inicio, Proceso, Revisión): sale la persona, entra quien se eligió.
    const pending = await tx
      .select({ id: activities.id, projectId: activities.projectId })
      .from(activityAssignees)
      .innerJoin(activities, eq(activities.id, activityAssignees.activityId))
      .innerJoin(columns, eq(columns.id, activities.columnId))
      .where(and(eq(activityAssignees.userId, userId), ne(columns.phase, "FIN")));
    for (const a of pending) {
      await tx.delete(activityAssignees).where(and(eq(activityAssignees.activityId, a.id), eq(activityAssignees.userId, userId)));
      if (assignee) {
        await tx.insert(activityAssignees).values({ activityId: a.id, userId: assignee.id }).onConflictDoNothing();
        await tx.insert(projectMembers).values({ projectId: a.projectId, userId: assignee.id }).onConflictDoNothing();
      }
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(activityAssignees).where(eq(activityAssignees.activityId, a.id));
      (n === 0 ? result.unassigned : result.reassigned).push(a.id);
      await tx.update(activities).set({ updatedAt: new Date() }).where(eq(activities.id, a.id));
      await tx.insert(events).values({
        projectId: a.projectId,
        activityId: a.id,
        actorUserId: actor.id,
        via: "system",
        type: "activity.handover",
        payload: { fromUserId: userId, fromName: target.name, toUserId: assignee?.id ?? null, toName: assignee?.name ?? null, unassigned: n === 0 },
      });
    }

    // 3) Agentes: traspaso (revocando sus tokens, que están en las máquinas de la persona) o desactivación.
    const own = await tx.select({ id: agents.id }).from(agents).where(and(eq(agents.ownerUserId, userId), eq(agents.active, true)));
    if (own.length) {
      const ids = own.map((a) => a.id);
      const revoked = await tx
        .update(apiTokens)
        .set({ revokedAt: new Date() })
        .where(and(inArray(apiTokens.agentId, ids), isNull(apiTokens.revokedAt)))
        .returning({ id: apiTokens.id });
      result.tokensRevoked = revoked.length;
      if (input.agentsTo) {
        await tx.update(agents).set({ ownerUserId: input.agentsTo }).where(inArray(agents.id, ids));
        result.agentsMoved = ids.length;
      } else {
        await tx.update(agents).set({ active: false }).where(inArray(agents.id, ids));
        result.agentsDisabled = ids.length;
      }
    }

    // 4) Proyectos: deja de ser miembro; los que dirigía pasan al nuevo responsable.
    await tx.delete(projectMembers).where(eq(projectMembers.userId, userId));
    const moved = await tx
      .update(projects)
      .set({ ownerId: projectOwner, updatedAt: new Date() })
      .where(eq(projects.ownerId, userId))
      .returning({ id: projects.id });
    for (const p of moved) await tx.insert(projectMembers).values({ projectId: p.id, userId: projectOwner }).onConflictDoNothing();
    result.projectsMoved = moved.length;

    // 5) Registro del traspaso completo.
    await tx.insert(events).values({
      actorUserId: actor.id,
      type: remove ? "user.archived" : "user.deactivated",
      payload: {
        userId,
        userName: target.name,
        assignTo: assignee ? { id: assignee.id, name: assignee.name } : null,
        agentsTo: input.agentsTo ? { id: input.agentsTo, name: who(input.agentsTo)!.name } : null,
        projectsTo: projectOwner,
        note: input.note ?? null,
        interrupted: result.interrupted.length,
        reassigned: result.reassigned.length,
        unassigned: result.unassigned.length,
        agentsMoved: result.agentsMoved,
        agentsDisabled: result.agentsDisabled,
        tokensRevoked: result.tokensRevoked,
        projectsMoved: result.projectsMoved,
      },
    });

    return {
      interrupted: result.interrupted.length,
      reassigned: result.reassigned.length,
      unassigned: result.unassigned.length,
      agentsMoved: result.agentsMoved,
      agentsDisabled: result.agentsDisabled,
      tokensRevoked: result.tokensRevoked,
      projectsMoved: result.projectsMoved,
    };
  });
}
