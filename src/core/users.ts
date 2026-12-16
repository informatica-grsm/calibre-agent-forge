import "server-only";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { and, asc, count, desc, eq, gt, ilike, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/db";
import { account, activities, activityAssignees, agents, columns, events, ROLES, session, user, type Role } from "@/db/schema";
import { DIRECTORY_PAGE_SIZE, directoryPage, directorySearch, userDetailsInput, type DirectoryQuery } from "@/lib/admin-directories";
import { assert, can, DomainError, type Actor } from "./permissions";

export async function listUsers(actor: Actor, query: DirectoryQuery<Role>) {
  assert(can.manageUsers(actor));
  const pattern = directorySearch(query.q);
  const where = and(
    query.status === "archived" ? isNotNull(user.archivedAt) : isNull(user.archivedAt),
    query.status === "active" || query.status === "inactive" ? eq(user.active, query.status === "active") : undefined,
    query.type ? eq(user.role, query.type) : undefined,
    query.q ? or(ilike(user.name, pattern), ilike(user.email, pattern)) : undefined,
  );
  const [{ total }] = await db.select({ total: count() }).from(user).where(where);
  const page = directoryPage(query.page, total);
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      active: user.active,
      archivedAt: user.archivedAt,
      mustChangePassword: user.mustChangePassword,
      createdAt: user.createdAt,
      lastSeenAt: sql<Date | null>`(select max(${session.updatedAt}) from ${session} where ${session.userId} = ${user.id})`,
    })
    .from(user)
    .where(where)
    .orderBy(asc(user.name), asc(user.id)).limit(DIRECTORY_PAGE_SIZE).offset(page.offset);
  return { ...page, total, rows };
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
  patch = z.strictObject({ role: z.enum(ROLES).optional(), active: z.boolean().optional() }).parse(patch);
  const [target] = await db.select({ archivedAt: user.archivedAt }).from(user).where(eq(user.id, userId));
  if (!target || target.archivedAt) throw new DomainError("NOT_FOUND", "No existe un usuario vigente con ese identificador");
  if (userId === actor.id && (patch.role && patch.role !== "SUPER_ADMIN" || patch.active === false))
    throw new DomainError("SELF_LOCKOUT", "No puedes quitarte tu propio rol de Super Admin ni desactivarte");
  // Desactivar siempre pasa por el traspaso, para no dejar tareas atascadas ni agentes sueltos.
  if (patch.active === false) {
    const { active: _a, ...rest } = patch;
    void _a;
    if (rest.role) await db.update(user).set({ role: rest.role, updatedAt: new Date() }).where(and(eq(user.id, userId), isNull(user.archivedAt)));
    const { deactivateWithHandover } = await import("./offboarding");
    await deactivateWithHandover(actor, userId, { assignTo: null, agentsTo: null, projectsTo: null });
    return;
  }
  const [updated] = await db.update(user).set({ ...patch, updatedAt: new Date() })
    .where(and(eq(user.id, userId), isNull(user.archivedAt))).returning({ id: user.id });
  if (!updated) throw new DomainError("NOT_FOUND", "No existe un usuario vigente con ese identificador");
  // Una cuenta desactivada no puede usar sus sesiones (getActor las rechaza) ni abrir nuevas
  // (hook de Better Auth). Al reactivarla se borran las antiguas: debe volver a entrar.
  if (patch.active === true) await db.delete(session).where(eq(session.userId, userId));
}

export async function updateUserDetails(actor: Actor, userId: string, raw: unknown) {
  assert(can.manageUsers(actor), "Solo el Super Admin gestiona usuarios");
  const details = userDetailsInput.parse(raw);
  try {
    return await db.transaction(async (tx) => {
      const rows = await tx.select().from(user).where(or(eq(user.id, actor.id), eq(user.id, userId))).orderBy(asc(user.id)).for("update");
      const admin = rows.find((row) => row.id === actor.id);
      assert(admin?.active === true && admin.role === "SUPER_ADMIN");
      const target = rows.find((row) => row.id === userId);
      if (!target || target.archivedAt) throw new DomainError("NOT_FOUND", "No existe un usuario vigente con ese identificador");
      const emailChanged = target.email !== details.email;
      if (emailChanged) {
        const [duplicate] = await tx.select({ id: user.id }).from(user)
          .where(and(ne(user.id, userId), sql`lower(${user.email}) = ${details.email}`)).limit(1);
        if (duplicate) throw new DomainError("DUPLICATE_EMAIL", "Ya existe un usuario con ese correo");
      }
      if (details.name === target.name && !emailChanged) return;
      await tx.update(user).set({ ...details, ...(emailChanged ? { emailVerified: false } : {}), updatedAt: new Date() }).where(eq(user.id, userId));
      if (emailChanged) await tx.delete(session).where(eq(session.userId, userId));
      await tx.insert(events).values({ actorUserId: actor.id, type: "user.updated", payload: { userId, emailChanged } });
    });
  } catch (error) {
    if (error instanceof Error && (error.cause as { code?: string } | undefined)?.code === "23505")
      throw new DomainError("DUPLICATE_EMAIL", "Ya existe un usuario con ese correo");
    throw error;
  }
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
  const target = await db.query.user.findFirst({ where: and(eq(user.id, userId), isNull(user.archivedAt)), columns: { id: true, name: true } });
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
      .select({ id: session.id, userAgent: session.userAgent, createdAt: session.createdAt, updatedAt: session.updatedAt, expiresAt: session.expiresAt })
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

export async function revokeOwnSession(actor: Actor, currentSessionId: string, targetId: string) {
  assert(!!currentSessionId && !!targetId && targetId !== currentSessionId, "No puedes cerrar esta sesión");
  const deleted = await db.delete(session)
    .where(and(eq(session.id, targetId), eq(session.userId, actor.id), ne(session.id, currentSessionId)))
    .returning({ id: session.id });
  assert(deleted.length > 0, "Sesión no encontrada");
}

export async function listActiveSessions(actor: Actor, userId?: string) {
  assert(actor.role === "SUPER_ADMIN");
  return db.select({
    id: session.id, userId: user.id, name: user.name, email: user.email,
    userAgent: session.userAgent, createdAt: session.createdAt, updatedAt: session.updatedAt, expiresAt: session.expiresAt,
  }).from(session).innerJoin(user, eq(session.userId, user.id))
    .where(and(gt(session.expiresAt, new Date()), userId ? eq(session.userId, userId) : undefined))
    .orderBy(asc(user.name), desc(session.updatedAt));
}
