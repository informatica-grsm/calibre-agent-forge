"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { auth } from "@/lib/auth";
import * as board from "@/core/board";
import { getActivityFeed } from "@/core/dashboard";
import * as users from "@/core/users";
import * as offboarding from "@/core/offboarding";
import * as workflow from "@/core/workflow";
import * as agentsCore from "@/core/agents";
import * as tokens from "@/core/tokens";
import { DomainError } from "@/core/permissions";
// Todas las acciones exigen haber cambiado la clave temporal (salvo las de contraseña, abajo).
import { currentSessionId, requireActor as requireSignedIn, requireReadyActor as requireActor } from "@/core/session";
import type { AgentKind, Phase, Priority, Role } from "@/db/schema";

export type ActionState = { error?: string; code?: string; ok?: boolean } | undefined;

function toMessage(e: unknown): string {
  if (e instanceof DomainError) return e.message;
  if (e instanceof Error && e.message.includes("violates foreign key")) return "Referencia inválida";
  if (e instanceof z.ZodError) return e.issues.map((i) => i.message).join(" · ");
  console.error(e);
  return "Error inesperado";
}

async function run(fn: () => Promise<unknown>, path?: string): Promise<ActionState> {
  try {
    await fn();
  } catch (e) {
    return { error: toMessage(e), code: e instanceof DomainError ? e.code : undefined };
  }
  if (path) revalidatePath(path);
  return { ok: true };
}

const str = (f: FormData, k: string) => (f.get(k) as string | null) ?? "";
const list = (f: FormData, k: string) => f.getAll(k).map(String).filter(Boolean);

/* ── Sesión ── */

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}

/* ── Proyectos ── */

export async function createProjectAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireActor();
  let id = "";
  const r = await run(async () => {
    const p = await board.createProject(actor, {
      key: str(f, "key"),
      name: str(f, "name"),
      description: str(f, "description"),
      ownerId: str(f, "ownerId"),
      memberIds: list(f, "memberIds"),
    });
    id = p.id;
  }, "/projects");
  if (r?.error) return r;
  redirect(`/projects/${id}`);
}

export async function setProjectMembersAction(projectId: string, memberIds: string[]) {
  const actor = await requireActor();
  return run(() => board.setProjectMembers(actor, projectId, memberIds), `/projects/${projectId}`);
}

/* ── Columnas ── */

export async function addColumnAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = str(f, "projectId");
  return run(
    () =>
      board.addColumn(actor, {
        projectId,
        name: str(f, "name"),
        phase: str(f, "phase") as Phase,
        wipLimit: str(f, "wipLimit") ? Number(str(f, "wipLimit")) : null,
      }),
    `/projects/${projectId}`,
  );
}

export async function updateColumnAction(projectId: string, columnId: string, name: string, wipLimit: number | null) {
  const actor = await requireActor();
  return run(() => board.updateColumn(actor, columnId, { name, wipLimit }), `/projects/${projectId}`);
}

export async function deleteColumnAction(projectId: string, columnId: string) {
  const actor = await requireActor();
  return run(() => board.deleteColumn(actor, columnId), `/projects/${projectId}`);
}

/* ── Actividades ── */

function activityFromForm(f: FormData) {
  return {
    title: str(f, "title"),
    description: str(f, "description"),
    acceptanceCriteria: str(f, "acceptanceCriteria"),
    priority: (str(f, "priority") || "P2") as Priority,
    assigneeIds: list(f, "assigneeIds"),
    parentId: str(f, "parentId") || null,
    dueAt: str(f, "dueAt") || null,
  };
}

export async function saveActivityAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const projectId = str(f, "projectId");
  const id = str(f, "id");
  return run(
    () => (id ? board.updateActivity(actor, id, activityFromForm(f)) : board.createActivity(actor, projectId, activityFromForm(f))),
    `/projects/${projectId}`,
  );
}

export async function deleteActivityAction(projectId: string, activityId: string) {
  const actor = await requireActor();
  return run(() => board.deleteActivity(actor, activityId), `/projects/${projectId}`);
}

/** Reordenar o cambiar de columna dentro de la misma fase. */
export async function reorderActivityAction(projectId: string, activityId: string, toColumnId: string, toIndex: number) {
  const actor = await requireActor();
  return run(() => workflow.reorderActivity(actor, activityId, toColumnId, toIndex), `/projects/${projectId}`);
}

/** Cambio de fase: tomar, liberar, enviar a revisión, aprobar, devolver, reabrir. */
export async function transitionAction(projectId: string, activityId: string, input: workflow.TransitionInput) {
  const actor = await requireActor();
  return run(() => workflow.transition(actor, activityId, input), `/projects/${projectId}`);
}

export async function addCommentAction(projectId: string, activityId: string, body: string) {
  const actor = await requireActor();
  return run(() => workflow.addComment(actor, activityId, body), `/projects/${projectId}`);
}

export async function deleteEvidenceAction(projectId: string, evidenceId: string) {
  const actor = await requireActor();
  return run(() => workflow.deleteEvidence(actor, evidenceId), `/projects/${projectId}`);
}

/* ── Agentes ── */

export async function createAgentAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireActor();
  return run(
    () =>
      agentsCore.createAgent(actor, {
        name: str(f, "name"),
        kind: str(f, "kind") as AgentKind,
        defaultModel: str(f, "defaultModel"),
        ownerUserId: str(f, "ownerUserId") || actor.id,
      }),
    "/agents",
  );
}

export async function setAgentActiveAction(agentId: string, active: boolean) {
  const actor = await requireActor();
  return run(() => agentsCore.setAgentActive(actor, agentId, active), "/agents");
}

export async function removeAgentAction(agentId: string) {
  const actor = await requireActor();
  return run(() => agentsCore.removeAgent(actor, agentId), "/agents");
}

/* ── Tokens MCP ── */

export type TokenState = { error?: string; secret?: string } | undefined;

export async function createTokenAction(_: TokenState, f: FormData): Promise<TokenState> {
  const actor = await requireActor();
  try {
    const t = await tokens.createToken(actor, {
      agentId: str(f, "agentId"),
      name: str(f, "name"),
      scopes: list(f, "scopes") as ("read" | "work" | "comment")[],
      projectIds: list(f, "projectIds"),
      expiresInDays: Number(str(f, "expiresInDays") || 90),
    });
    revalidatePath("/agents");
    return { secret: t.secret };
  } catch (e) {
    return { error: toMessage(e) };
  }
}

export async function revokeTokenAction(tokenId: string) {
  const actor = await requireActor();
  return run(() => tokens.revokeToken(actor, tokenId), "/agents");
}

/* ── Usuarios ── */

export async function createUserAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireActor();
  return run(
    () =>
      users.createUser(actor, {
        name: str(f, "name"),
        email: str(f, "email"),
        password: str(f, "password"),
        role: str(f, "role") as Role,
      }),
    "/users",
  );
}

export async function offboardingSummaryAction(userId: string) {
  const actor = await requireActor();
  try {
    return { ok: true as const, summary: await offboarding.getOffboardingSummary(actor, userId) };
  } catch (e) {
    return { ok: false as const, error: toMessage(e) };
  }
}

export async function deactivateUserAction(userId: string, input: { assignTo: string | null; agentsTo: string | null; projectsTo: string | null; note?: string }) {
  const actor = await requireActor();
  try {
    const result = await offboarding.deactivateWithHandover(actor, userId, input);
    revalidatePath("/users");
    revalidatePath("/");
    return { ok: true as const, result };
  } catch (e) {
    return { ok: false as const, error: toMessage(e) };
  }
}

export async function updateUserAction(userId: string, patch: { role?: Role; active?: boolean }) {
  const actor = await requireActor();
  return run(() => users.updateUser(actor, userId, patch), "/users");
}

export async function updateUserDetailsAction(userId: string, details: { name: string; email: string }) {
  const actor = await requireActor();
  return run(async () => {
    await users.updateUserDetails(actor, userId, details);
    revalidatePath("/agents");
  }, "/users");
}

export async function removeUserAction(userId: string) {
  const actor = await requireActor();
  return run(async () => {
    await offboarding.removeUser(actor, userId);
    revalidatePath("/", "layout");
  }, "/users");
}

/** Datos que necesita el diálogo de transición (agentes disponibles y evidencias de la ejecución actual). */
export async function getTransitionContextAction(activityId: string) {
  const actor = await requireActor();
  try {
    const d = await workflow.getActivityDetail(actor, activityId);
    const runId = d.activeRun?.id;
    return {
      agents: d.agents.map(({ id, name, kind, defaultModel }) => ({ id, name, kind, defaultModel })),
      runEvidences: d.evidences
        .filter((e) => runId && e.runId === runId)
        .map(({ id, title, type }) => ({ id, title, type })),
    };
  } catch (e) {
    return { error: toMessage(e) };
  }
}

/* ── Paleta de comandos ── */

export async function paletteSearchAction(q: string) {
  const actor = await requireActor();
  return board.searchEverything(actor, String(q ?? ""));
}

/* ── Feed de actividad del panel ── */

export async function activityFeedAction(query: import("@/core/dashboard").FeedQuery) {
  const actor = await requireActor();
  try {
    return await getActivityFeed(actor, query);
  } catch {
    return { items: [], nextCursor: null };
  }
}

/* ── Contraseñas y perfil ── */

export type PasswordState = ActionState & { password?: string; name?: string };

export async function resetPasswordAction(userId: string): Promise<PasswordState> {
  const actor = await requireActor();
  try {
    const r = await users.resetPassword(actor, userId);
    revalidatePath("/users");
    return { ok: true, password: r.password, name: r.name };
  } catch (e) {
    return { error: toMessage(e) };
  }
}

export async function changePasswordAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireSignedIn();
  const sid = await currentSessionId();
  if (!sid) redirect("/login");
  const forced = actor.mustChangePassword === true;
  const r = await run(() => users.changeOwnPassword(actor, sid, { current: str(f, "current"), next: str(f, "next"), confirm: str(f, "confirm") }), "/", );
  if (r?.ok && forced) redirect("/?bienvenida=1");
  return r;
}

export async function updateProfileAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireActor();
  return run(() => users.updateProfile(actor, { name: str(f, "name") }), "/profile");
}

export async function revokeOtherSessionsAction(): Promise<ActionState> {
  const actor = await requireActor();
  const sid = await currentSessionId();
  if (!sid) redirect("/login");
  return run(() => users.revokeOtherSessions(actor, sid), "/profile");
}

export async function revokeOwnSessionAction(id: string): Promise<ActionState> {
  const actor = await requireActor();
  const sid = await currentSessionId();
  if (!sid) redirect("/login");
  return run(() => users.revokeOwnSession(actor, sid, z.string().min(1).max(200).parse(id)), "/profile");
}
