import "server-only";
import { and, asc, count, eq, ilike, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { AGENT_KINDS, agents, apiTokens, comments, events, evidences, runs, user, type AgentKind } from "@/db/schema";
import { DIRECTORY_PAGE_SIZE, directoryPage, directorySearch, type DirectoryQuery } from "@/lib/admin-directories";
import { assert, DomainError, isAdminOrAbove, type Actor } from "./permissions";

/** Admin ve todos los agentes; el resto solo los suyos. */
const agentColumns = {
  id: agents.id,
  name: agents.name,
  kind: agents.kind,
  defaultModel: agents.defaultModel,
  active: agents.active,
  ownerUserId: agents.ownerUserId,
  ownerName: user.name,
  createdAt: agents.createdAt,
};

export async function listAgents(actor: Actor) {
  const q = db
    .select(agentColumns)
    .from(agents)
    .innerJoin(user, eq(user.id, agents.ownerUserId));
  return (isAdminOrAbove(actor) || actor.role === "VIEWER" ? q : q.where(eq(agents.ownerUserId, actor.id))).orderBy(asc(agents.name));
}

export async function listAgentDirectory(actor: Actor, query: DirectoryQuery<AgentKind>) {
  const scope = isAdminOrAbove(actor) || actor.role === "VIEWER" ? undefined : eq(agents.ownerUserId, actor.id);
  const pattern = directorySearch(query.q);
  const where = and(
    scope,
    query.status === "archived" ? isNotNull(agents.archivedAt) : isNull(agents.archivedAt),
    query.status === "active" || query.status === "inactive" ? eq(agents.active, query.status === "active") : undefined,
    query.type ? eq(agents.kind, query.type) : undefined,
    query.q ? or(ilike(agents.name, pattern), ilike(agents.defaultModel, pattern), ilike(user.name, pattern)) : undefined,
  );
  const [{ total }] = await db.select({ total: count() }).from(agents).innerJoin(user, eq(user.id, agents.ownerUserId)).where(where);
  const page = directoryPage(query.page, total);
  const rows = await db.select({ ...agentColumns, archivedAt: agents.archivedAt }).from(agents)
    .innerJoin(user, eq(user.id, agents.ownerUserId)).where(where)
    .orderBy(asc(agents.name), asc(agents.id)).limit(DIRECTORY_PAGE_SIZE).offset(page.offset);
  return { ...page, total, rows };
}

export const agentInput = z.object({
  name: z.string().trim().min(2, "Nombre demasiado corto").max(60),
  kind: z.enum(AGENT_KINDS),
  defaultModel: z.string().trim().max(80).optional().transform((v) => v || null),
  ownerUserId: z.string().min(1),
});

/** Admin crea agentes para cualquiera; un trabajador puede registrar sus propios agentes. */
export async function createAgent(actor: Actor, input: z.input<typeof agentInput>) {
  assert(actor.role !== "VIEWER", "El rol Visor es de solo lectura");
  const data = agentInput.parse(input);
  if (!isAdminOrAbove(actor) && data.ownerUserId !== actor.id)
    throw new DomainError("FORBIDDEN", "Solo puedes registrar agentes a tu nombre");
  const [a] = await db.insert(agents).values(data).returning();
  await db.insert(events).values({ actorUserId: actor.id, type: "agent.created", payload: { agentId: a.id, name: a.name, kind: a.kind } });
  return a;
}

export async function setAgentActive(actor: Actor, agentId: string, active: boolean) {
  await db.transaction(async (tx) => {
    const [principal] = await tx.select({ active: user.active, role: user.role }).from(user).where(eq(user.id, actor.id)).for("share");
    assert(principal?.active === true && principal.role !== "VIEWER");
    // Removal uses the same row lock and must observe the status and audit event together.
    const [agent] = await tx.select().from(agents).where(eq(agents.id, agentId)).for("update");
    if (!agent) throw new DomainError("NOT_FOUND", "Agente no encontrado");
    assert(isAdminOrAbove({ ...actor, role: principal.role }) || agent.ownerUserId === actor.id);
    if (agent.archivedAt) throw new DomainError("ARCHIVED", "No puedes cambiar el estado de un agente archivado");
    await tx.update(agents).set({ active }).where(eq(agents.id, agentId));
    await tx.insert(events).values({ actorUserId: actor.id, type: active ? "agent.activated" : "agent.deactivated", payload: { agentId } });
  });
}

export async function removeAgent(actor: Actor, input: string) {
  const agentId = z.uuid().parse(input);
  return db.transaction(async (tx) => {
    const [principal] = await tx.select({ active: user.active, role: user.role }).from(user).where(eq(user.id, actor.id)).for("share");
    assert(principal?.active === true && principal.role !== "VIEWER");
    const [agent] = await tx.select().from(agents).where(eq(agents.id, agentId)).for("update");
    if (!agent) throw new DomainError("NOT_FOUND", "Agente no encontrado");
    assert(isAdminOrAbove({ ...actor, role: principal.role }) || agent.ownerUserId === actor.id);
    if (agent.archivedAt) throw new DomainError("ARCHIVED", "El agente ya está archivado");
    const [pending] = await tx.select({ id: runs.id }).from(runs)
      .where(and(eq(runs.agentId, agentId), inArray(runs.status, ["running", "submitted"]))).limit(1);
    if (pending) throw new DomainError("AGENT_BUSY", "Libera la ejecución en curso o resuelve su revisión antes de eliminar el agente");

    const { rows: [history] } = await tx.execute<{ found: boolean }>(sql`
      select exists(select 1 from ${runs} where ${runs.agentId} = ${agentId})
          or exists(select 1 from ${comments} where ${comments.authorAgentId} = ${agentId})
          or exists(select 1 from ${evidences} where ${evidences.createdByAgentId} = ${agentId})
          or exists(select 1 from ${apiTokens} where ${apiTokens.agentId} = ${agentId})
          or exists(select 1 from ${events} where ${events.actorAgentId} = ${agentId}
            or (${events.payload}->>'agentId' = ${agentId} and ${events.type} <> 'agent.created')) as found
    `);
    if (history.found) {
      const now = new Date();
      await tx.update(agents).set({ active: false, archivedAt: now }).where(eq(agents.id, agentId));
      await tx.update(apiTokens).set({ revokedAt: now })
        .where(and(eq(apiTokens.agentId, agentId), isNull(apiTokens.revokedAt)));
    } else {
      await tx.delete(agents).where(eq(agents.id, agentId));
    }
    await tx.insert(events).values({ actorUserId: actor.id, type: history.found ? "agent.archived" : "agent.deleted", payload: { agentId } });
  });
}
