import "server-only";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { and, asc, desc, eq, gt, ne, sql } from "drizzle-orm";
import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/db";
import { account, activities, activityAssignees, agents, columns, events, ROLES, session, user } from "@/db/schema";
import { assert, can, DomainError, type Actor } from "./permissions";

export async function listUsers(actor: Actor) {
  assert(can.manageUsers(actor));
  return db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      active: user.active,
      mustChangePassword: user.mustChangePassword,
      createdAt: user.createdAt,
      lastSeenAt: sql<Date | null>`(select max(${session.updatedAt}) from ${session} where ${session.userId} = ${user.id})`,
    })
    .from(user)
    .orderBy(asc(user.name));
}

export const userInput = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email("Correo inválido").trim().toLowerCase(),
  password: z.string().min(8, "La clave debe tener al menos 8 caracteres"),
  role: z.enum(ROLES),
});

export async function createUser(actor: Actor, input: z.input<typeof userInput>) {
  assert(can.manageUsers(actor), "Solo el Super Admin gestiona usuarios");
  const data = userInput.parse(input);
  const existing = await db.select({ id: user.id }).from(user).where(eq(user.email, data.email));
  if (existing.length) throw new DomainError("DUPLICATE_EMAIL", "Ya existe un usuario con ese correo");
  const id = randomUUID();
  const hash = await hashPassword(data.password);
  await db.transaction(async (tx) => {
    await tx.insert(user).values({ id, name: data.name, email: data.email, role: data.role, emailVerified: true, mustChangePassword: true });
    await tx.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash });
  });
  return id;
}

export async function updateUser(actor: Actor, userId: string, patch: { role?: (typeof ROLES)[number]; active?: boolean }) {
  assert(can.manageUsers(actor), "Solo el Super Admin gestiona usuarios");
  if (userId === actor.id && (patch.role && patch.role !== "SUPER_ADMIN" || patch.active === false))
    throw new DomainError("SELF_LOCKOUT", "No puedes quitarte tu propio rol de Super Admin ni desactivarte");
  // Desactivar siempre pasa por el traspaso, para no dejar tareas atascadas ni agentes sueltos.
  if (patch.active === false) {
    const { active: _a, ...rest } = patch;
    void _a;
    if (rest.role) await db.update(user).set({ role: rest.role, updatedAt: new Date() }).where(eq(user.id, userId));
    const { deactivateWithHandover } = await import("./offboarding");
    await deactivateWithHandover(actor, userId, { assignTo: null, agentsTo: null, projectsTo: null });
    return;
  }
  await db.update(user).set({ ...patch, updatedAt: new Date() }).where(eq(user.id, userId));
  // Una cuenta desactivada no puede usar sus sesiones (getActor las rechaza) ni abrir nuevas
  // (hook de Better Auth). Al reactivarla se borran las antiguas: debe volver a entrar.
  if (patch.active === true) await db.delete(session).where(eq(session.userId, userId));
}

/* ───────────────────────── Contraseñas ───────────────────────── */

/** Clave temporal legible (sin caracteres ambiguos): «k7Rm-pX4q-W9tz». */
export function temporaryPassword() {
  const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const part = () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join("");
  return `${part()}-${part()}-${part()}`;
}

export const passwordPolicy = z
  .string()
  .min(10, "Al menos 10 caracteres")
  .max(128)
  .refine((v) => /[a-zA-Z]/.test(v) && /\d/.test(v), "Combina letras y números");

/**
 * El Super Admin restablece la clave de otra persona: se genera una temporal (se muestra una sola vez),
 * se cierran sus sesiones y deberá cambiarla al entrar.
 */
export async function resetPassword(actor: Actor, userId: string) {
  assert(can.manageUsers(actor), "Solo el Super Admin puede restablecer contraseñas");
  if (userId === actor.id) throw new DomainError("SELF_RESET", "Para tu propia clave usa «Cambiar contraseña» en tu perfil");
  const target = await db.query.user.findFirst({ where: eq(user.id, userId), columns: { id: true, name: true } });
  if (!target) throw new DomainError("NOT_FOUND", "Usuario no encontrado");
  const temp = temporaryPassword();
  const hash = await hashPassword(temp);
  await db.transaction(async (tx) => {
    const upd = await tx
      .update(account)
      .set({ password: hash, updatedAt: new Date() })
      .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
      .returning({ id: account.id });
    if (!upd.length) await tx.insert(account).values({ id: randomUUID(), accountId: userId, providerId: "credential", userId, password: hash });
    await tx.update(user).set({ mustChangePassword: true, updatedAt: new Date() }).where(eq(user.id, userId));
    await tx.delete(session).where(eq(session.userId, userId));
    await tx.insert(events).values({ actorUserId: actor.id, type: "user.password_reset", payload: { userId, userName: target.name } });
  });
  return { name: target.name, password: temp };
}

/** La propia persona cambia su clave: verifica la actual y cierra sus otras sesiones. */
export async function changeOwnPassword(actor: Actor, currentSessionId: string, input: { current: string; next: string; confirm: string }) {
  const next = passwordPolicy.parse(input.next);
  if (next !== input.confirm) throw new DomainError("MISMATCH", "La confirmación no coincide");
  if (next === input.current) throw new DomainError("SAME_PASSWORD", "La nueva clave debe ser distinta de la actual");
  const acc = await db.query.account.findFirst({ where: and(eq(account.userId, actor.id), eq(account.providerId, "credential")) });
  if (!acc?.password || !(await verifyPassword({ hash: acc.password, password: input.current })))
    throw new DomainError("BAD_PASSWORD", "La clave actual no es correcta");
  const hash = await hashPassword(next);
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(account).set({ password: hash, updatedAt: now }).where(eq(account.id, acc.id));
    await tx.update(user).set({ mustChangePassword: false, passwordChangedAt: now, updatedAt: now }).where(eq(user.id, actor.id));
    await tx.delete(session).where(and(eq(session.userId, actor.id), ne(session.id, currentSessionId)));
    await tx.insert(events).values({ actorUserId: actor.id, type: "user.password_changed", payload: {} });
  });
}

/* ───────────────────────── Perfil ───────────────────────── */

export async function updateProfile(actor: Actor, input: { name: string }) {
  const name = z.string().trim().min(2, "Mínimo 2 caracteres").max(80).parse(input.name);
  await db.update(user).set({ name, updatedAt: new Date() }).where(eq(user.id, actor.id));
}

export async function getProfile(actor: Actor, currentSessionId: string) {
  const [me] = await db
    .select({ createdAt: user.createdAt, passwordChangedAt: user.passwordChangedAt })
    .from(user)
    .where(eq(user.id, actor.id));
  const mine = db.select({ id: activityAssignees.activityId }).from(activityAssignees).where(eq(activityAssignees.userId, actor.id));
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [[stats], myAgents, sessions] = await Promise.all([
    db
      .select({
        open: sql<number>`count(*) filter (where ${columns.phase} <> 'FIN')::int`,
        review: sql<number>`count(*) filter (where ${columns.phase} = 'REVISION')::int`,
        done30: sql<number>`(select count(distinct ${events.activityId}) from ${events} where ${events.type} = 'activity.approve' and ${events.createdAt} >= ${since} and ${events.activityId} in ${mine})::int`,
      })
      .from(activities)
      .innerJoin(columns, eq(columns.id, activities.columnId))
      .where(sql`${activities.id} in ${mine}`),
    db
      .select({ id: agents.id, name: agents.name, kind: agents.kind, model: agents.defaultModel, active: agents.active })
      .from(agents)
      .where(eq(agents.ownerUserId, actor.id))
      .orderBy(asc(agents.name)),
    db
      .select({ id: session.id, userAgent: session.userAgent, ipAddress: session.ipAddress, createdAt: session.createdAt, updatedAt: session.updatedAt })
      .from(session)
      .where(and(eq(session.userId, actor.id), gt(session.expiresAt, new Date())))
      .orderBy(desc(session.updatedAt)),
  ]);
  return {
    ...me,
    stats,
    agents: myAgents,
    sessions: sessions.map((x) => ({ ...x, current: x.id === currentSessionId })),
  };
}

export async function revokeOtherSessions(actor: Actor, currentSessionId: string) {
  await db.delete(session).where(and(eq(session.userId, actor.id), ne(session.id, currentSessionId)));
}
