import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { user } from "@/db/schema";
import type { Role } from "@/db/schema";
import type { Actor } from "./permissions";
import { isActiveSession } from "@/lib/user-session-policy";

type Resolved = { actor: Actor | null; reason: "none" | "inactive" | "expired" };

async function resolveActor(): Promise<Resolved> {
  const s = await auth.api.getSession({ headers: await headers(), query: { disableCookieCache: true } });
  if (!s || !isActiveSession(s.session.expiresAt)) {
    // Hay cookie de sesión pero ya no es válida: venció, se cerró o se restableció la clave.
    const stale = (await cookies()).getAll().some((c) => c.name.endsWith("session_token"));
    return { actor: null, reason: stale ? "expired" : "none" };
  }
  // Rol, estado y clave temporal se leen de la base de datos: así un cambio hecho por el
  // Super Admin (desactivar, restablecer, cambiar rol) aplica en la siguiente petición.
  const [u] = await db
    .select({ id: user.id, name: user.name, email: user.email, role: user.role, active: user.active, mustChangePassword: user.mustChangePassword })
    .from(user)
    .where(eq(user.id, s.user.id));
  if (!u) return { actor: null, reason: "expired" };
  // Cuenta desactivada: la sesión se rechaza siempre (no se borra aquí, para que todas las
  // peticiones en curso den el mismo motivo; se borran al reactivar la cuenta).
  if (!u.active) return { actor: null, reason: "inactive" };
  return { actor: { id: u.id, name: u.name, email: u.email, role: u.role as Role, mustChangePassword: u.mustChangePassword }, reason: "none" };
}

export async function getActor(): Promise<Actor | null> {
  return (await resolveActor()).actor;
}

/** Para páginas y acciones: exige sesión o redirige al login explicando el motivo. */
export async function requireActor(): Promise<Actor> {
  const { actor, reason } = await resolveActor();
  if (!actor) redirect(reason === "inactive" ? "/login?motivo=desactivada" : reason === "expired" ? "/login?motivo=expirada" : "/login");
  return actor;
}

/** Como requireActor, pero además exige haber cambiado la clave temporal. */
export async function requireReadyActor(): Promise<Actor> {
  const a = await requireActor();
  if (a.mustChangePassword) redirect("/change-password");
  return a;
}

/** Id de la sesión actual (para cerrar las demás sin cerrar esta). */
export async function currentSessionId(): Promise<string | null> {
  const s = await auth.api.getSession({ headers: await headers(), query: { disableCookieCache: true } });
  return s && isActiveSession(s.session.expiresAt) ? s.session.id : null;
}
