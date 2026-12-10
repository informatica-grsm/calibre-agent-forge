import "server-only";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { AGENT_KINDS, agents, events, user } from "@/db/schema";
import { assert, DomainError, isAdminOrAbove, type Actor } from "./permissions";

/** Admin ve todos los agentes; el resto solo los suyos. */
export async function listAgents(actor: Actor) {
  const q = db
    .select({
      id: agents.id,
      name: agents.name,
      kind: agents.kind,
      defaultModel: agents.defaultModel,
      active: agents.active,
      ownerUserId: agents.ownerUserId,
      ownerName: user.name,
      createdAt: agents.createdAt,
    })
    .from(agents)
    .innerJoin(user, eq(user.id, agents.ownerUserId));
  return (isAdminOrAbove(actor) || actor.role === "VIEWER" ? q : q.where(eq(agents.ownerUserId, actor.id))).orderBy(asc(agents.name));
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
  const [a] = await db.select().from(agents).where(eq(agents.id, agentId));
  if (!a) throw new DomainError("NOT_FOUND", "Agente no encontrado");
  assert(isAdminOrAbove(actor) || a.ownerUserId === actor.id);
  await db.update(agents).set({ active }).where(eq(agents.id, agentId));
  await db.insert(events).values({ actorUserId: actor.id, type: active ? "agent.activated" : "agent.deactivated", payload: { agentId } });
}
