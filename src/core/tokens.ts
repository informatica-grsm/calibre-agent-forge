import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { agents, apiTokens, events, TOKEN_SCOPES, user, type Role, type TokenScope } from "@/db/schema";
import { DomainError, isAdminOrAbove, type Actor } from "./permissions";

/**
 * Tokens de agentes para el MCP. Formato: `kbn_<43 caracteres base64url>` (256 bits).
 * Solo se guarda el SHA-256: con esa entropía no hace falta un hash lento.
 */
const hashToken = (raw: string) => createHash("sha256").update(raw).digest("hex");

export const tokenInput = z.object({
  agentId: z.uuid(),
  name: z.string().trim().min(2, "Ponle un nombre (p. ej. «portátil de Ana»)").max(80),
  scopes: z.array(z.enum(TOKEN_SCOPES)).min(1, "Elige al menos un permiso"),
  projectIds: z.array(z.uuid()).default([]),
  expiresInDays: z.coerce.number().int().min(0).max(3650).default(90),
});

async function loadOwnedAgent(actor: Actor, agentId: string) {
  const [ag] = await db.select().from(agents).where(eq(agents.id, agentId));
  if (!ag) throw new DomainError("NOT_FOUND", "Agente no encontrado");
  if (ag.ownerUserId !== actor.id && !isAdminOrAbove(actor))
    throw new DomainError("FORBIDDEN", "Solo el responsable del agente o un Admin gestiona sus tokens");
  return ag;
}

/** Crea un token y devuelve su valor en claro (única vez). */
export async function createToken(actor: Actor, raw: z.input<typeof tokenInput>) {
  if (actor.role === "VIEWER") throw new DomainError("FORBIDDEN", "El Visor no puede crear tokens");
  const input = tokenInput.parse(raw);
  return db.transaction(async (tx) => {
    const [ag] = await tx.select().from(agents).where(eq(agents.id, input.agentId)).for("key share");
    if (!ag) throw new DomainError("NOT_FOUND", "Agente no encontrado");
    if (ag.ownerUserId !== actor.id && !isAdminOrAbove(actor))
      throw new DomainError("FORBIDDEN", "Solo el responsable del agente o un Admin gestiona sus tokens");
    if (ag.archivedAt) throw new DomainError("ARCHIVED", "No puedes crear tokens para un agente archivado");
    const secret = `kbn_${randomBytes(32).toString("base64url")}`;
    const [t] = await tx.insert(apiTokens).values({
      agentId: ag.id,
      name: input.name,
      prefix: secret.slice(0, 10),
      hash: hashToken(secret),
      scopes: input.scopes,
      projectIds: input.projectIds.length ? input.projectIds : null,
      expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
      createdById: actor.id,
    }).returning({ id: apiTokens.id });
    await tx.insert(events).values({ actorUserId: actor.id, type: "token.created", payload: { tokenId: t.id, agentId: ag.id, scopes: input.scopes } });
    return { id: t.id, secret };
  });
}

export async function revokeToken(actor: Actor, tokenId: string) {
  const [t] = await db.select().from(apiTokens).where(eq(apiTokens.id, tokenId));
  if (!t) throw new DomainError("NOT_FOUND", "Token no encontrado");
  await loadOwnedAgent(actor, t.agentId);
  await db.update(apiTokens).set({ revokedAt: new Date() }).where(eq(apiTokens.id, tokenId));
  await db.insert(events).values({ actorUserId: actor.id, type: "token.revoked", payload: { tokenId, agentId: t.agentId } });
}

export async function listTokens(agentIds: string[]) {
  if (!agentIds.length) return [];
  return db
    .select({
      id: apiTokens.id,
      agentId: apiTokens.agentId,
      name: apiTokens.name,
      prefix: apiTokens.prefix,
      scopes: apiTokens.scopes,
      projectIds: apiTokens.projectIds,
      expiresAt: apiTokens.expiresAt,
      revokedAt: apiTokens.revokedAt,
      lastUsedAt: apiTokens.lastUsedAt,
      createdAt: apiTokens.createdAt,
    })
    .from(apiTokens)
    .where(inArray(apiTokens.agentId, agentIds))
    .orderBy(desc(apiTokens.createdAt));
}

/** Contexto de una llamada MCP: el agente actúa en nombre de su responsable humano. */
export type AgentContext = {
  tokenId: string;
  scopes: TokenScope[];
  /** Null = sin restricción adicional de proyectos. */
  projectIds: string[] | null;
  agent: { id: string; name: string; kind: string; defaultModel: string | null };
  actor: Actor;
};

export async function authenticateToken(raw: string | null | undefined): Promise<AgentContext> {
  if (!raw || !raw.startsWith("kbn_")) throw new DomainError("UNAUTHORIZED", "Falta el token. Envía «Authorization: Bearer kbn_…»");
  const [row] = await db
    .select({ t: apiTokens, ag: agents, u: { id: user.id, name: user.name, email: user.email, role: user.role, active: user.active } })
    .from(apiTokens)
    .innerJoin(agents, eq(agents.id, apiTokens.agentId))
    .innerJoin(user, eq(user.id, agents.ownerUserId))
    .where(eq(apiTokens.hash, hashToken(raw)));
  if (!row) throw new DomainError("UNAUTHORIZED", "Token inválido");
  if (row.t.revokedAt) throw new DomainError("UNAUTHORIZED", "Token revocado");
  if (row.t.expiresAt && row.t.expiresAt < new Date()) throw new DomainError("UNAUTHORIZED", "Token caducado");
  if (!row.ag.active) throw new DomainError("UNAUTHORIZED", "El agente está desactivado");
  if (!row.u.active) throw new DomainError("UNAUTHORIZED", "El responsable del agente está desactivado");

  // Marca de último uso (como mucho una escritura por minuto).
  if (!row.t.lastUsedAt || Date.now() - row.t.lastUsedAt.getTime() > 60_000)
    void db.update(apiTokens).set({ lastUsedAt: new Date() }).where(and(eq(apiTokens.id, row.t.id))).catch(() => {});

  return {
    tokenId: row.t.id,
    scopes: row.t.scopes as TokenScope[],
    projectIds: row.t.projectIds,
    agent: { id: row.ag.id, name: row.ag.name, kind: row.ag.kind, defaultModel: row.ag.defaultModel },
    actor: { id: row.u.id, name: row.u.name, email: row.u.email, role: row.u.role as Role },
  };
}
