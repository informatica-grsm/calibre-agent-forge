/**
 * Única fuente de verdad de permisos. La usan la web (server actions)
 * y, en la fase 4, el servidor MCP. Nunca se confía solo en la interfaz.
 */
import type { Phase, Role } from "@/db/schema";

export type Actor = { id: string; name: string; email: string; role: Role; mustChangePassword?: boolean };

export class DomainError extends Error {
  constructor(
    public code: string,
    message: string,
    public nextStep?: string,
  ) {
    super(message);
  }
}

export const isSuperAdmin = (a: Actor) => a.role === "SUPER_ADMIN";
export const isAdminOrAbove = (a: Actor) => a.role === "SUPER_ADMIN" || a.role === "ADMIN";
/** Super Admin, Admin y Visor ven todos los proyectos; el trabajador solo los suyos. */
export const seesEverything = (a: Actor) => a.role !== "WORKER";

export const can = {
  manageUsers: isSuperAdmin,
  /** Supervisión general («quién está trabajando en qué»): los mismos roles que ven todo. */
  supervise: seesEverything,
  createProject: isAdminOrAbove,
  editProject: isAdminOrAbove,
  configureColumns: isAdminOrAbove,
  createActivity: isAdminOrAbove,
  editActivity: isAdminOrAbove,
  deleteActivity: isAdminOrAbove,
};

/* ───────────────────── Máquina de estados ───────────────────── */

/**
 * Transiciones válidas entre fases. Cualquier otro cambio de fase está prohibido,
 * también para Admin: así la trazabilidad (ejecuciones y evidencias) siempre es completa.
 *
 *   INICIO ──claim──▶ PROCESO ──submit──▶ REVISION ──approve──▶ FIN
 *      ▲───release────┘  ▲─────reject──────┘                    │
 *      └───────────────── reopen (Admin) ───────────────────────┘
 */
export type TransitionType = "claim" | "release" | "submit" | "approve" | "reject" | "reopen";

const TRANSITIONS: Record<string, TransitionType> = {
  "INICIO>PROCESO": "claim",
  "PROCESO>INICIO": "release",
  "PROCESO>REVISION": "submit",
  "REVISION>FIN": "approve",
  "REVISION>PROCESO": "reject",
  "FIN>INICIO": "reopen",
  "FIN>PROCESO": "reopen",
};

export const TRANSITION_LABEL: Record<TransitionType, string> = {
  claim: "Tomar (pasar a Proceso)",
  release: "Liberar (volver a Inicio)",
  submit: "Enviar a Revisión",
  approve: "Aprobar",
  reject: "Devolver a Proceso",
  reopen: "Reabrir",
};

export function resolveTransition(from: Phase, to: Phase): TransitionType | null {
  return TRANSITIONS[`${from}>${to}`] ?? null;
}

type Check = { ok: true } | { ok: false; reason: string };

/** ¿Puede el actor reordenar o cambiar de columna dentro de la misma fase? */
export function canReorder(actor: Actor, isAssignee: boolean): Check {
  if (actor.role === "VIEWER") return { ok: false, reason: "El rol Visor es de solo lectura" };
  if (isAdminOrAbove(actor) || isAssignee) return { ok: true };
  return { ok: false, reason: "Solo puedes mover actividades asignadas a ti" };
}

/** ¿Puede el actor ejecutar un cambio de fase? */
export function canChangePhase(actor: Actor, isAssignee: boolean, from: Phase, to: Phase): Check {
  if (actor.role === "VIEWER") return { ok: false, reason: "El rol Visor es de solo lectura" };
  const t = resolveTransition(from, to);
  if (!t) return { ok: false, reason: `No se puede pasar de ${from} a ${to} directamente` };
  if (t === "approve" || t === "reject")
    return isAdminOrAbove(actor) ? { ok: true } : { ok: false, reason: "Solo un Admin puede aprobar o devolver una actividad en Revisión" };
  if (t === "reopen")
    return isAdminOrAbove(actor) ? { ok: true } : { ok: false, reason: "Solo un Admin puede reabrir actividades terminadas" };
  if (isAdminOrAbove(actor) || isAssignee) return { ok: true };
  return { ok: false, reason: "Solo puedes mover actividades asignadas a ti" };
}

/** Comentar: todos menos el Visor, si pueden ver la actividad. */
export const canComment = (actor: Actor) => actor.role !== "VIEWER";

/** Adjuntar evidencias: asignados o Admin, con la actividad en Proceso o Revisión. */
export function canAddEvidence(actor: Actor, isAssignee: boolean, phase: Phase): Check {
  if (actor.role === "VIEWER") return { ok: false, reason: "El rol Visor es de solo lectura" };
  if (!isAdminOrAbove(actor) && !isAssignee) return { ok: false, reason: "Solo los asignados pueden adjuntar evidencias" };
  if (phase !== "PROCESO" && phase !== "REVISION")
    return { ok: false, reason: "Las evidencias se adjuntan con la actividad en Proceso o Revisión" };
  return { ok: true };
}

export function assert(cond: boolean, message = "No tienes permiso para esta acción"): asserts cond {
  if (!cond) throw new DomainError("FORBIDDEN", message);
}
