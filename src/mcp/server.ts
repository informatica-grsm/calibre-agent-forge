import "server-only";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { and, asc, desc, eq, exists, inArray, isNull, notExists, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { activities, activityAssignees, columns, EVIDENCE_TYPES, events, idempotencyKeys, PHASES, PRIORITIES, projects, runs, user, type Phase } from "@/db/schema";
import { listProjects, createActivity, createProject, createSubtask, deleteActivity, getBoard, setActivityDueDate, updateActivity } from "@/core/board";
import { DomainError, isAdminOrAbove, isAdminOrQA, seesEverything } from "@/core/permissions";
import { runLeaseExpired } from "@/core/leases";
import type { AgentContext } from "@/core/tokens";
import { addComment, addEvidence, endSession, expireLeases, getActivityDetail, heartbeat, LEASE_MINUTES, phaseColumn, reorderActivity, startSession, transition } from "@/core/workflow";

/**
 * Servidor MCP. Se crea uno por petición (modo sin estado), ligado al token del agente:
 * todas las herramientas actúan como «agente X en nombre de su responsable Y»
 * y pasan por la misma capa de permisos que la web.
 */

const MAX_BASE64_MB = Number(process.env.MCP_MAX_FILE_MB ?? 10);

type Result = { content: { type: "text"; text: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> };
const ok = (data: Record<string, unknown>): Result => ({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data });
const fail = (code: string, message: string, next_step?: string): Result => ({
  content: [{ type: "text", text: JSON.stringify({ error: code, message, ...(next_step ? { next_step } : {}) }) }],
  isError: true,
});

function toError(e: unknown): Result {
  if (e instanceof DomainError) return fail(e.code, e.message, e.nextStep);
  if (e instanceof z.ZodError) return fail("INVALID_INPUT", e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "));
  console.error("[mcp]", e);
  return fail("INTERNAL", "Error interno del servidor");
}

/* ───────────── Referencias legibles (WEB-12) ↔ IDs ───────────── */

const ACTIVITY_REF = "Actividad: referencia legible como «WEB-12» o su UUID";

async function resolveActivity(ctx: AgentContext, ref: string) {
  const m = /^([A-Za-z][A-Za-z0-9]{1,9})-(\d+)$/.exec(ref.trim());
  const [row] = m
    ? await db
        .select({ id: activities.id, projectId: activities.projectId })
        .from(activities)
        .innerJoin(projects, eq(projects.id, activities.projectId))
        .where(and(eq(projects.key, m[1].toUpperCase()), eq(activities.number, Number(m[2]))))
    : /^[0-9a-f-]{36}$/i.test(ref)
      ? await db.select({ id: activities.id, projectId: activities.projectId }).from(activities).where(eq(activities.id, ref))
      : [];
  if (!row) throw new DomainError("NOT_FOUND", `Actividad «${ref}» no encontrada`, "list_activities");
  assertProject(ctx, row.projectId);
  return row.id;
}

async function resolveProject(ctx: AgentContext, ref: string) {
  const [p] = /^[0-9a-f-]{36}$/i.test(ref)
    ? await db.select().from(projects).where(eq(projects.id, ref))
    : await db.select().from(projects).where(eq(projects.key, ref.trim().toUpperCase()));
  if (!p) throw new DomainError("NOT_FOUND", `Proyecto «${ref}» no encontrado`, "list_projects");
  assertProject(ctx, p.id);
  const visible = await listProjects(ctx.actor);
  if (!visible.some((v) => v.id === p.id)) throw new DomainError("NOT_FOUND", `Proyecto «${ref}» no encontrado o sin acceso`, "list_projects");
  return p;
}

/** Correos → usuarios activos. Falla con UNKNOWN_USER si alguno no existe (nada se asigna a medias). */
async function resolveUsers(emails: string[]) {
  const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()))];
  if (!wanted.length) return [];
  const people = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(and(inArray(sql`lower(${user.email})`, wanted), eq(user.active, true)));
  const missing = wanted.filter((e) => !people.some((x) => x.email.toLowerCase() === e));
  if (missing.length) throw new DomainError("UNKNOWN_USER", `No hay usuarios activos con: ${missing.join(", ")}`, "list_users");
  return people;
}

const dueAtField = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), "Fecha no válida; usa el formato 2026-12-31")
  .describe("Fecha límite, p. ej. 2026-12-31");

/** Columna del proyecto por UUID o por nombre (sin distinguir mayúsculas). Los tableros pueden tener columnas propias, p. ej. «QA». */
async function resolveColumn(projectId: string, ref: string) {
  const cols = await db.select().from(columns).where(eq(columns.projectId, projectId)).orderBy(asc(columns.position));
  const wanted = ref.trim().toLowerCase();
  const hits = cols.filter((c) => c.id === ref.trim() || c.name.trim().toLowerCase() === wanted);
  if (hits.length === 1) return hits[0];
  const names = cols.map((c) => `«${c.name}» (${c.phase})`).join(", ");
  if (hits.length > 1) throw new DomainError("AMBIGUOUS_COLUMN", `Hay varias columnas llamadas «${ref}»; usa su id`, "list_columns");
  throw new DomainError("NOT_FOUND", `Columna «${ref}» no encontrada. Columnas del proyecto: ${names}`, "list_columns");
}

function assertProject(ctx: AgentContext, projectId: string) {
  if (ctx.projectIds && !ctx.projectIds.includes(projectId))
    throw new DomainError("TOKEN_PROJECT", "Este token no tiene acceso a ese proyecto", "whoami");
}

function requireScope(ctx: AgentContext, scope: "read" | "work" | "comment") {
  if (!ctx.scopes.includes(scope)) throw new DomainError("TOKEN_SCOPE", `El token no tiene el permiso «${scope}»`, "whoami");
}

/* ───────────── Idempotencia ───────────── */

async function idempotent(ctx: AgentContext, tool: string, key: string | undefined, run: () => Promise<Record<string, unknown>>) {
  if (!key) return run();
  const [hit] = await db
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.tokenId, ctx.tokenId), eq(idempotencyKeys.key, key)));
  if (hit) {
    if (hit.tool !== tool) throw new DomainError("IDEMPOTENCY_CONFLICT", `La clave ya se usó con «${hit.tool}»`);
    return { ...(hit.response as Record<string, unknown>), replayed: true };
  }
  const res = await run();
  await db.insert(idempotencyKeys).values({ tokenId: ctx.tokenId, key, tool, response: res }).onConflictDoNothing();
  return res;
}

const idemKey = z.string().min(8).max(100).optional().describe("Clave única por intento lógico. Si reintentas con la misma clave no se repite la acción.");

/* ───────────── Consultas compactas ───────────── */

function visibleFilter(ctx: AgentContext) {
  const conds = [isNull(projects.archivedAt)];
  if (ctx.projectIds) conds.push(inArray(activities.projectId, ctx.projectIds));
  if (!seesEverything(ctx.actor))
    conds.push(
      inArray(activities.id, db.select({ id: activityAssignees.activityId }).from(activityAssignees).where(eq(activityAssignees.userId, ctx.actor.id))),
    );
  return conds;
}

const assignedToMe = (userId: string) =>
  exists(db.select({ x: sql`1` }).from(activityAssignees).where(and(eq(activityAssignees.activityId, activities.id), eq(activityAssignees.userId, userId))));
const noAssignees = notExists(db.select({ x: sql`1` }).from(activityAssignees).where(eq(activityAssignees.activityId, activities.id)));

const activityRow = {
  id: activities.id,
  ref: sql<string>`${projects.key} || '-' || ${activities.number}`,
  title: activities.title,
  priority: activities.priority,
  phase: columns.phase,
  column: columns.name,
  rejectCount: activities.rejectCount,
  parentId: activities.parentId,
  dueAt: activities.dueAt,
  updatedAt: activities.updatedAt,
};

async function queryActivities(ctx: AgentContext, f: { projectId?: string; phase?: Phase; mine?: boolean; available?: boolean; limit: number }) {
  const conds = visibleFilter(ctx);
  if (f.projectId) conds.push(eq(activities.projectId, f.projectId));
  if (f.phase) conds.push(eq(columns.phase, f.phase));
  if (f.mine) conds.push(assignedToMe(ctx.actor.id));
  if (f.available) {
    conds.push(eq(columns.phase, "INICIO"));
    // Disponible: asignada a mi responsable o, si es Admin, también sin asignar.
    conds.push(isAdminOrAbove(ctx.actor) ? sql`(${assignedToMe(ctx.actor.id)} or ${noAssignees})` : assignedToMe(ctx.actor.id));
  }
  return db
    .select(activityRow)
    .from(activities)
    .innerJoin(columns, eq(columns.id, activities.columnId))
    .innerJoin(projects, eq(projects.id, activities.projectId))
    .where(and(...conds))
    .orderBy(asc(activities.priority), asc(activities.dueAt), asc(activities.number))
    .limit(f.limit);
}

/* ───────────── Servidor ───────────── */

export function buildMcpServer(ctx: AgentContext) {
  const server = new McpServer(
    { name: "calibre-kanban", version: "1.0.0" },
    {
      instructions:
        "Tablero Kanban para agentes. Flujo: whoami → get_next_activity → claim_activity → (heartbeat cada pocos minutos) → upload_evidence → submit_for_review. " +
        "Una reserva vencida deja de ser una ejecución activa. Ante LEASE_EXPIRED, sigue next_step y vuelve a reservar antes de continuar. " +
        "Usa referencias legibles como WEB-12. Si un error trae next_step, haz eso a continuación. Usa el prompt work_on_next_task para instrucciones completas. " +
        "Si whoami indica rol QA: puedes crear y editar actividades, mover, comentar, evidenciar y devolver (review_activity reject) cualquier actividad, pero no aprobar ni eliminar; para probar sin mover la tarjeta usa start_session con kind qa. " +
        "Elimina actividades solo ante una instrucción explícita: delete_activity es irreversible, requiere Admin o Super Admin y registra cada actividad eliminada, incluso subtareas, con datos del actor y de la actividad.",
    },
  );

  const tool = <S extends z.ZodRawShape>(
    name: string,
    cfg: { title: string; description: string; scope: "read" | "work" | "comment"; readOnly?: boolean; destructive?: boolean; input: S },
    handler: (args: z.infer<z.ZodObject<S>>) => Promise<Record<string, unknown>>,
  ) =>
    server.registerTool(
      name,
      {
        title: cfg.title,
        description: cfg.description,
        inputSchema: cfg.input,
        annotations: { readOnlyHint: !!cfg.readOnly, destructiveHint: !!cfg.destructive, idempotentHint: !!cfg.readOnly, openWorldHint: false },
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (async (args: any) => {
        try {
          requireScope(ctx, cfg.scope);
          return ok(await handler(args));
        } catch (e) {
          return toError(e);
        }
      }) as never,
    );

  /* whoami */
  tool(
    "whoami",
    {
      title: "Quién soy",
      description: "Devuelve este agente, su responsable humano, su rol, los permisos del token y los proyectos accesibles. Llámala al empezar.",
      scope: "read",
      readOnly: true,
      input: {},
    },
    async () => {
      const list = (await listProjects(ctx.actor)).filter((p) => !ctx.projectIds || ctx.projectIds.includes(p.id));
      return {
        agent: ctx.agent,
        actingFor: { name: ctx.actor.name, role: ctx.actor.role },
        token: { scopes: ctx.scopes, restrictedToProjects: !!ctx.projectIds },
        leaseMinutes: LEASE_MINUTES,
        projects: list.map((p) => ({ key: p.key, name: p.name })),
        canReview: isAdminOrAbove(ctx.actor),
        canReject: isAdminOrQA(ctx.actor),
        canEditActivities: isAdminOrQA(ctx.actor),
        canCreateActivities: isAdminOrQA(ctx.actor),
        canCreateProjects: isAdminOrAbove(ctx.actor) && !ctx.projectIds,
        canListUsers: isAdminOrQA(ctx.actor),
        canCreateSubtasks: ctx.actor.role !== "VIEWER",
      };
    },
  );

  /* list_projects */
  tool(
    "list_projects",
    { title: "Listar proyectos", description: "Proyectos visibles con el número de actividades por fase.", scope: "read", readOnly: true, input: {} },
    async () => ({
      projects: (await listProjects(ctx.actor))
        .filter((p) => !ctx.projectIds || ctx.projectIds.includes(p.id))
        .map((p) => ({ key: p.key, name: p.name, description: p.description, byPhase: p.byPhase })),
    }),
  );

  /* list_users */
  tool(
    "list_users",
    {
      title: "Listar usuarios",
      description: "Personas activas con su nombre, correo y rol. Úsalo para obtener los correos que piden create_activity, update_activity y create_project. Solo si el responsable de este agente es Admin, QA o Super Admin.",
      scope: "read",
      readOnly: true,
      input: {},
    },
    async () => {
      if (!isAdminOrQA(ctx.actor)) throw new DomainError("FORBIDDEN", "Solo Admin, QA o Super Admin pueden listar usuarios");
      const rows = await db.select({ name: user.name, email: user.email, role: user.role }).from(user).where(eq(user.active, true)).orderBy(asc(user.name));
      return { count: rows.length, users: rows.map((u) => ({ ...u, canBeAssigned: u.role !== "VIEWER" })) };
    },
  );

  /* list_activities */
  tool(
    "list_activities",
    {
      title: "Listar actividades",
      description: "Busca actividades. Filtros opcionales: proyecto, fase, solo asignadas a mi responsable, o solo disponibles para tomar (fase INICIO).",
      scope: "read",
      readOnly: true,
      input: {
        project: z.string().optional().describe("Clave del proyecto, p. ej. WEB"),
        phase: z.enum(PHASES).optional(),
        assigned_to_me: z.boolean().optional(),
        available: z.boolean().optional().describe("Solo actividades en INICIO que este agente puede tomar"),
        limit: z.number().int().min(1).max(100).default(30),
      },
    },
    async (a) => {
      const p = a.project ? await resolveProject(ctx, a.project) : null;
      const rows = await queryActivities(ctx, { projectId: p?.id, phase: a.phase, mine: a.assigned_to_me, available: a.available, limit: a.limit });
      return { count: rows.length, activities: rows.map(({ id: _id, ...r }) => (void _id, r)) };
    },
  );

  /* get_next_activity */
  tool(
    "get_next_activity",
    {
      title: "Siguiente actividad",
      description:
        "Sugiere la siguiente actividad a trabajar después de recuperar las reservas vencidas. Primero devuelve tu ejecución vigente en Proceso (p. ej. devuelta para corregir); si no hay, la disponible de mayor prioridad. No la toma: después llama a claim_activity.",
      scope: "read",
      input: { project: z.string().optional().describe("Clave del proyecto para limitar la búsqueda") },
    },
    async (a) => {
      const p = a.project ? await resolveProject(ctx, a.project) : null;
      // Completa el mantenimiento pendiente antes de ofrecer trabajo disponible.
      await expireLeases();
      // 1) Trabajo en curso de este agente (o devuelto a Proceso)
      const conds = [...visibleFilter(ctx), eq(columns.phase, "PROCESO"), eq(runs.status, "running"), eq(runs.agentId, ctx.agent.id), sql`not (${runLeaseExpired()})`];
      if (p) conds.push(eq(activities.projectId, p.id));
      const [mine] = await db
        .select(activityRow)
        .from(activities)
        .innerJoin(columns, eq(columns.id, activities.columnId))
        .innerJoin(projects, eq(projects.id, activities.projectId))
        .innerJoin(runs, eq(runs.activityId, activities.id))
        .where(and(...conds))
        .orderBy(desc(activities.rejectCount), asc(activities.priority))
        .limit(1);
      if (mine)
        return {
          activity: mine.ref,
          title: mine.title,
          reason: mine.rejectCount > 0 ? "returned_for_changes" : "already_in_progress",
          next_step: mine.rejectCount > 0 ? "get_activity (lee el motivo de la devolución) y corrige" : "get_activity y continúa; envía heartbeat",
        };
      const [next] = await queryActivities(ctx, { projectId: p?.id, available: true, limit: 1 });
      if (!next) return { activity: null, message: "No hay actividades disponibles para este agente." };
      return { activity: next.ref, title: next.title, priority: next.priority, reason: "available", next_step: `claim_activity ${next.ref}` };
    },
  );

  /* get_activity */
  tool(
    "get_activity",
    {
      title: "Detalle de actividad",
      description:
        "Todo lo necesario para trabajar una actividad: descripción, criterios de aceptación, fase, ejecución en curso, evidencias, comentarios (incluido el motivo de la última devolución), subtareas e historial reciente.",
      scope: "read",
      readOnly: true,
      input: { activity: z.string().describe(ACTIVITY_REF) },
    },
    async (a) => activityDoc(ctx, await resolveActivity(ctx, a.activity)),
  );

  /* claim_activity */
  tool(
    "claim_activity",
    {
      title: "Tomar actividad",
      description: `Toma una actividad de INICIO y la pasa a PROCESO a nombre de este agente, con una reserva de ${LEASE_MINUTES} min. Mantén la reserva con heartbeat o se liberará sola. Solo un agente puede ganarla.`,
      scope: "work",
      input: { activity: z.string().describe(ACTIVITY_REF), model: z.string().max(80).optional().describe("Modelo usado, p. ej. claude-opus-5-5"), idempotency_key: idemKey },
    },
    async (a) =>
      idempotent(ctx, "claim_activity", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        const [act] = await db.select({ projectId: activities.projectId }).from(activities).where(eq(activities.id, id));
        const to = await phaseColumn(act.projectId, "PROCESO");
        const r = await transition(ctx.actor, id, { toColumnId: to.id, index: 0, model: a.model ?? null }, "mcp", ctx.agent.id);
        return { ok: true, activity: r.ref, phase: "PROCESO", leaseMinutes: LEASE_MINUTES, next_step: "get_activity, trabaja, heartbeat periódico, upload_evidence y submit_for_review" };
      }),
  );

  /* heartbeat */
  tool(
    "heartbeat",
    {
      title: "Latido",
      description: `Renueva la reserva (${LEASE_MINUTES} min) de tu ejecución (PROCESO) o de tu sesión de revisión/QA (INICIO, REVISION) e informa progreso. Llámala antes del vencimiento, incluso si el avance no cambia. Una reserva vencida responde LEASE_EXPIRED. Si dejas de hacerlo, una ejecución en PROCESO vuelve a INICIO y una sesión de revisión/QA se cierra sin mover la actividad.`,
      scope: "work",
      input: {
        activity: z.string().describe(ACTIVITY_REF),
        progress: z.number().int().min(0).max(100).optional().describe("Porcentaje estimado"),
        note: z.string().max(500).optional().describe("Qué estás haciendo ahora (se muestra a los humanos)"),
      },
    },
    async (a) => ({ ok: true, ...(await heartbeat(ctx.actor, await resolveActivity(ctx, a.activity), ctx.agent.id, { progress: a.progress, note: a.note })) }),
  );

  /* start_session / end_session */
  tool(
    "start_session",
    {
      title: "Empezar a revisar o probar",
      description: `Declara que estás revisando (review) o probando (qa) una actividad en INICIO o REVISION, para que el tablero muestre que alguien trabaja en ella. No cambia de columna. Solo una sesión a la vez; mantén la reserva (${LEASE_MINUTES} min) con heartbeat y ciérrala con end_session. En PROCESO usa claim_activity.`,
      scope: "work",
      input: {
        activity: z.string().describe(ACTIVITY_REF),
        kind: z.enum(["review", "qa"]).describe("review = revisando; qa = probando"),
        model: z.string().max(80).optional().describe("Modelo usado, p. ej. claude-opus-5-5"),
        note: z.string().max(500).optional().describe("Qué vas a revisar o probar"),
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "start_session", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        const r = await startSession(ctx.actor, id, { kind: a.kind, model: a.model ?? null, note: a.note }, "mcp", ctx.agent.id);
        return { ok: true, kind: r.kind, leaseMinutes: LEASE_MINUTES, next_step: "heartbeat periódico mientras trabajas y end_session al terminar" };
      }),
  );

  tool(
    "end_session",
    {
      title: "Terminar de revisar o probar",
      description: "Cierra tu sesión de revisión/QA en la actividad. No cambia de columna: para aprobar o devolver usa review_activity.",
      scope: "work",
      input: { activity: z.string().describe(ACTIVITY_REF), idempotency_key: idemKey },
    },
    async (a) =>
      idempotent(ctx, "end_session", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        const r = await endSession(ctx.actor, id, "mcp", ctx.agent.id);
        return { ok: true, kind: r.kind };
      }),
  );

  /* add_comment */
  tool(
    "add_comment",
    {
      title: "Comentar",
      description: "Añade un comentario a la actividad: dudas, bloqueos o avisos para los humanos. Úsalo antes de liberar si necesitas información.",
      scope: "comment",
      input: { activity: z.string().describe(ACTIVITY_REF), body: z.string().min(1).max(10000), idempotency_key: idemKey },
    },
    async (a) =>
      idempotent(ctx, "add_comment", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        await addComment(ctx.actor, id, a.body, "mcp", ctx.agent.id);
        return { ok: true };
      }),
  );

  /* upload_evidence */
  tool(
    "upload_evidence",
    {
      title: "Subir evidencia",
      description:
        `Adjunta una evidencia a la ejecución en curso (PROCESO) o a la enviada (REVISION). Tipos: text/log/test (usa content), link/pr (usa url), image/file (usa file_base64 + file_name + mime, máx. ${MAX_BASE64_MB} MB). Se necesita al menos una para enviar a revisión.`,
      scope: "work",
      input: {
        activity: z.string().describe(ACTIVITY_REF),
        type: z.enum(EVIDENCE_TYPES),
        title: z.string().min(1).max(200),
        content: z.string().max(200_000).optional().describe("Texto, log o salida de tests"),
        url: z.string().max(2000).optional().describe("Enlace o PR"),
        file_base64: z.string().optional(),
        file_name: z.string().max(200).optional(),
        mime: z.string().max(100).optional().describe("p. ej. image/png, application/pdf"),
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "upload_evidence", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        let file: File | null = null;
        if (a.file_base64) {
          if (a.file_base64.length > MAX_BASE64_MB * 1024 * 1024 * 1.37) throw new DomainError("FILE_TOO_LARGE", `El archivo supera ${MAX_BASE64_MB} MB`);
          if (!a.file_name || !a.mime) throw new DomainError("INVALID_INPUT", "Con file_base64 indica también file_name y mime");
          file = new File([Buffer.from(a.file_base64, "base64")], a.file_name, { type: a.mime });
        }
        const ev = await addEvidence(ctx.actor, id, { type: a.type, title: a.title, content: a.content, url: a.url }, file, "mcp", ctx.agent.id);
        return { ok: true, evidenceId: ev.id, next_step: "submit_for_review cuando termines" };
      }),
  );

  /* submit_for_review */
  tool(
    "submit_for_review",
    {
      title: "Enviar a revisión",
      description:
        "Pasa la actividad de PROCESO a REVISION. Exige un resumen y al menos 1 evidencia de esta ejecución. Informa aquí los tokens y el coste consumidos si los conoces.",
      scope: "work",
      input: {
        activity: z.string().describe(ACTIVITY_REF),
        summary: z.string().min(3).max(20000).describe("Qué se hizo, cómo se verificó y qué queda pendiente"),
        tokens_in: z.number().int().min(0).optional(),
        tokens_out: z.number().int().min(0).optional(),
        cost_usd: z.number().min(0).optional(),
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "submit_for_review", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        const [act] = await db.select({ projectId: activities.projectId }).from(activities).where(eq(activities.id, id));
        const to = await phaseColumn(act.projectId, "REVISION");
        const r = await transition(
          ctx.actor,
          id,
          { toColumnId: to.id, index: 0, summary: a.summary, tokensIn: a.tokens_in ?? null, tokensOut: a.tokens_out ?? null, costUsd: a.cost_usd ?? null },
          "mcp",
          ctx.agent.id,
        );
        return { ok: true, activity: r.ref, phase: "REVISION", next_step: "Espera la revisión humana; mientras tanto, get_next_activity" };
      }),
  );

  /* release_activity */
  tool(
    "release_activity",
    {
      title: "Liberar actividad",
      description: "Devuelve una actividad de PROCESO a INICIO porque no puedes o no debes continuar. Explica el motivo.",
      scope: "work",
      destructive: true,
      input: { activity: z.string().describe(ACTIVITY_REF), reason: z.string().min(3).max(5000), idempotency_key: idemKey },
    },
    async (a) =>
      idempotent(ctx, "release_activity", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        const [act] = await db.select({ projectId: activities.projectId }).from(activities).where(eq(activities.id, id));
        const to = await phaseColumn(act.projectId, "INICIO");
        const r = await transition(ctx.actor, id, { toColumnId: to.id, index: 0, reason: a.reason }, "mcp", ctx.agent.id);
        return { ok: true, activity: r.ref, phase: "INICIO" };
      }),
  );

  /* review_activity */
  tool(
    "review_activity",
    {
      title: "Revisar actividad",
      description: "Aprueba (REVISION → FIN) o devuelve (REVISION → PROCESO) una actividad. Aprobar solo si el responsable de este agente es Admin o Super Admin; devolver también si es QA. Devolver exige motivo.",
      scope: "work",
      input: {
        activity: z.string().describe(ACTIVITY_REF),
        decision: z.enum(["approve", "reject"]),
        reason: z.string().max(10000).optional().describe("Obligatorio al devolver"),
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "review_activity", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        const [act] = await db.select({ projectId: activities.projectId }).from(activities).where(eq(activities.id, id));
        const to = await phaseColumn(act.projectId, a.decision === "approve" ? "FIN" : "PROCESO");
        const r = await transition(ctx.actor, id, { toColumnId: to.id, index: 0, reason: a.reason }, "mcp", ctx.agent.id);
        return { ok: true, activity: r.ref, phase: a.decision === "approve" ? "FIN" : "PROCESO" };
      }),
  );

  /* create_subtask */
  tool(
    "create_subtask",
    {
      title: "Crear subtarea",
      description: "Divide una actividad que estás trabajando en subtareas. La subtarea nace en INICIO con los mismos asignados que la actividad padre.",
      scope: "work",
      input: {
        parent: z.string().describe("Actividad padre, p. ej. WEB-12"),
        title: z.string().min(3).max(200),
        description: z.string().max(10000).optional(),
        acceptance_criteria: z.string().max(10000).optional(),
        priority: z.enum(PRIORITIES).optional(),
        due_at: dueAtField.optional(),
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "create_subtask", a.idempotency_key, async () => {
        const parentId = await resolveActivity(ctx, a.parent);
        const sub = await createSubtask(
          ctx.actor,
          parentId,
          { title: a.title, description: a.description, acceptanceCriteria: a.acceptance_criteria, priority: a.priority, dueAt: a.due_at },
          { via: "mcp", agentId: ctx.agent.id },
        );
        return { ok: true, activity: sub.ref, phase: "INICIO" };
      }),
  );

  /* list_columns */
  tool(
    "list_columns",
    {
      title: "Listar columnas",
      description: "Columnas de un proyecto, en orden, con su fase y límite WIP. Los tableros pueden tener columnas propias (p. ej. «QA» dentro de la fase REVISION). Úsala antes de move_activity.",
      scope: "read",
      readOnly: true,
      input: { project: z.string().describe("Clave del proyecto, p. ej. WEB") },
    },
    async (a) => {
      const p = await resolveProject(ctx, a.project);
      const cols = await db.select().from(columns).where(eq(columns.projectId, p.id)).orderBy(asc(columns.position));
      return { project: p.key, columns: cols.map((c) => ({ id: c.id, name: c.name, phase: c.phase, wipLimit: c.wipLimit })) };
    },
  );

  /* move_activity */
  tool(
    "move_activity",
    {
      title: "Mover a otra columna",
      description:
        "Mueve una actividad a otra columna de la MISMA fase (p. ej. de «Revisión» a «QA», ambas de la fase REVISION). Pueden hacerlo los asignados de la actividad, los Admin y los QA. Para cambiar de fase usa claim_activity, submit_for_review, review_activity o release_activity.",
      scope: "work",
      input: {
        activity: z.string().describe(ACTIVITY_REF),
        column: z.string().describe("Nombre de la columna destino (p. ej. «QA») o su id; ver list_columns"),
        position: z.number().int().min(0).optional().describe("Posición dentro de la columna (0 = arriba). Por defecto, al final"),
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "move_activity", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        const [act] = await db.select({ projectId: activities.projectId, phase: columns.phase }).from(activities).innerJoin(columns, eq(columns.id, activities.columnId)).where(eq(activities.id, id));
        const to = await resolveColumn(act.projectId, a.column);
        if (to.phase !== act.phase)
          throw new DomainError(
            "PHASE_CHANGE",
            `«${to.name}» es de la fase ${to.phase} y la actividad está en ${act.phase}. move_activity solo mueve dentro de la misma fase`,
            "claim_activity, submit_for_review, review_activity o release_activity según corresponda",
          );
        const r = await reorderActivity(ctx.actor, id, to.id, a.position ?? 1_000_000, "mcp", ctx.agent.id);
        return { ok: true, activity: a.activity, from: r.from, column: r.to, moved: r.moved };
      }),
  );

  /* set_due_date */
  tool(
    "set_due_date",
    {
      title: "Fijar fecha límite",
      description: "Pone o cambia la fecha límite de una actividad (due_at: null la quita). La puede fijar quien la tiene asignada, un Admin o un QA; no hace falta ser Admin.",
      scope: "work",
      input: { activity: z.string().describe(ACTIVITY_REF), due_at: dueAtField.nullable(), idempotency_key: idemKey },
    },
    async (a) =>
      idempotent(ctx, "set_due_date", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        await setActivityDueDate(ctx.actor, id, a.due_at);
        return { ok: true, activity: a.activity, due_at: a.due_at };
      }),
  );

  /* create_activity */
  tool(
    "create_activity",
    {
      title: "Crear actividad",
      description: "Crea una actividad nueva en INICIO. Solo si el responsable de este agente es Admin, QA o Super Admin (para dividir trabajo propio usa create_subtask). Los correos de los asignados salen de list_users.",
      scope: "work",
      input: {
        project: z.string().describe("Clave del proyecto, p. ej. WEB"),
        title: z.string().min(3).max(200),
        description: z.string().max(10000).optional(),
        acceptance_criteria: z.string().max(10000).optional(),
        priority: z.enum(PRIORITIES).optional(),
        due_at: dueAtField.optional(),
        assignee_emails: z.array(z.string().email()).max(20).optional().describe("Correos de las personas asignadas"),
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "create_activity", a.idempotency_key, async () => {
        const p = await resolveProject(ctx, a.project);
        const people = await resolveUsers(a.assignee_emails ?? []);
        const act = await createActivity(
          ctx.actor,
          p.id,
          { title: a.title, description: a.description, acceptanceCriteria: a.acceptance_criteria, priority: a.priority, dueAt: a.due_at, assigneeIds: people.map((x) => x.id) },
          { via: "mcp", agentId: ctx.agent.id },
        );
        return { ok: true, activity: act.ref, phase: "INICIO" };
      }),
  );

  /* update_activity */
  tool(
    "update_activity",
    {
      title: "Editar actividad",
      description:
        "Edita una actividad existente: solo cambia los campos que envías, el resto se conserva. due_at: null quita la fecha límite; assignee_emails reemplaza a todos los asignados. Solo si el responsable de este agente es Admin, QA o Super Admin.",
      scope: "work",
      input: {
        activity: z.string().describe(ACTIVITY_REF),
        title: z.string().min(3).max(200).optional(),
        description: z.string().max(10000).optional(),
        acceptance_criteria: z.string().max(10000).optional(),
        priority: z.enum(PRIORITIES).optional(),
        due_at: dueAtField.nullable().optional(),
        assignee_emails: z.array(z.string().email()).max(20).optional().describe("Reemplaza la lista completa de asignados"),
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "update_activity", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        const [cur] = await db.select().from(activities).where(eq(activities.id, id));
        const assigneeIds =
          a.assignee_emails === undefined
            ? (await db.select({ userId: activityAssignees.userId }).from(activityAssignees).where(eq(activityAssignees.activityId, id))).map((x) => x.userId)
            : (await resolveUsers(a.assignee_emails)).map((x) => x.id);
        await updateActivity(ctx.actor, id, {
          title: a.title ?? cur.title,
          description: a.description ?? cur.description,
          acceptanceCriteria: a.acceptance_criteria ?? cur.acceptanceCriteria,
          priority: a.priority ?? cur.priority,
          dueAt: a.due_at === undefined ? (cur.dueAt ? cur.dueAt.toISOString() : null) : a.due_at,
          assigneeIds,
        });
        return { ok: true, activity: a.activity };
      }),
  );

  /* delete_activity */
  tool(
    "delete_activity",
    {
      title: "Eliminar actividad",
      description:
        "Elimina permanentemente una actividad y sus subtareas. Úsala solo ante una instrucción explícita; requiere rol Admin o Super Admin. La autorización se valida en backend y registra un evento inmutable activity.deleted por cada actividad eliminada, con actor, actividad y fecha. No se puede deshacer.",
      scope: "work",
      destructive: true,
      input: { activity: z.string().describe(ACTIVITY_REF), idempotency_key: idemKey },
    },
    async (a) =>
      idempotent(ctx, "delete_activity", a.idempotency_key, async () => {
        const id = await resolveActivity(ctx, a.activity);
        const deletedCount = await deleteActivity(ctx.actor, id, { via: "mcp", agentId: ctx.agent.id });
        return { ok: true, activity: a.activity, activity_id: id, deleted_count: deletedCount, audit_event: "activity.deleted" };
      }),
  );
  /* create_project */
  tool(
    "create_project",
    {
      title: "Crear proyecto",
      description:
        "Crea un proyecto con sus columnas por defecto (Inicio, Proceso, Revisión, Terminado). Solo si el responsable de este agente es Admin o Super Admin y el token no está limitado a proyectos. Sin owner_email, el encargado es el responsable de este agente. Los correos salen de list_users.",
      scope: "work",
      input: {
        key: z.string().describe("Clave corta, 2-10 caracteres, letras y números, empieza por letra. P. ej. WEB"),
        name: z.string().min(2).max(120),
        description: z.string().max(2000).optional(),
        owner_email: z.string().email().optional().describe("Correo del encargado del proyecto"),
        member_emails: z.array(z.string().email()).max(50).optional().describe("Correos de las personas asignadas al proyecto"),
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "create_project", a.idempotency_key, async () => {
        if (ctx.projectIds) throw new DomainError("TOKEN_PROJECT", "Este token está limitado a proyectos y no puede crear proyectos nuevos", "whoami");
        const [owner] = a.owner_email ? await resolveUsers([a.owner_email]) : [{ id: ctx.actor.id }];
        const members = await resolveUsers(a.member_emails ?? []);
        const p = await createProject(ctx.actor, {
          key: a.key,
          name: a.name,
          description: a.description,
          ownerId: owner.id,
          memberIds: members.map((m) => m.id),
        });
        return { ok: true, project: p.key, name: p.name, next_step: `create_activity con project="${p.key}"` };
      }),
  );

  /* get_report */
  tool(
    "get_report",
    {
      title: "Resumen",
      description: "Métricas resumidas: actividades por fase de un proyecto (o de todos los visibles) y el rendimiento de este agente (ejecuciones, aprobadas al primer intento, tokens y coste).",
      scope: "read",
      readOnly: true,
      input: { project: z.string().optional() },
    },
    async (a) => {
      const p = a.project ? await resolveProject(ctx, a.project) : null;
      const conds = visibleFilter(ctx);
      if (p) conds.push(eq(activities.projectId, p.id));
      const byPhase = await db
        .select({ phase: columns.phase, n: sql<number>`count(*)::int` })
        .from(activities)
        .innerJoin(columns, eq(columns.id, activities.columnId))
        .innerJoin(projects, eq(projects.id, activities.projectId))
        .where(and(...conds))
        .groupBy(columns.phase);
      const [mine] = await db
        .select({
          runs: sql<number>`count(*)::int`,
          approved: sql<number>`count(*) filter (where ${runs.status} = 'approved')::int`,
          rejected: sql<number>`count(*) filter (where ${runs.status} = 'rejected')::int`,
          released: sql<number>`count(*) filter (where ${runs.status} = 'released')::int`,
          tokens: sql<number>`coalesce(sum(coalesce(${runs.tokensIn},0) + coalesce(${runs.tokensOut},0)),0)::bigint`,
          costUsd: sql<string>`coalesce(sum(${runs.costUsd}),0)`,
        })
        .from(runs)
        .where(eq(runs.agentId, ctx.agent.id));
      return { project: p?.key ?? "todos", byPhase: Object.fromEntries(byPhase.map((r) => [r.phase, r.n])), agent: { name: ctx.agent.name, ...mine } };
    },
  );

  /* Recursos: la actividad y el tablero como documentos */
  server.registerResource(
    "activity",
    new ResourceTemplate("activity://{ref}", { list: undefined }),
    { title: "Actividad", description: "Detalle completo de una actividad (p. ej. activity://WEB-12)", mimeType: "application/json" },
    async (uri, vars) => {
      requireScope(ctx, "read");
      const doc = await activityDoc(ctx, await resolveActivity(ctx, String(vars.ref)));
      return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(doc) }] };
    },
  );
  server.registerResource(
    "board",
    new ResourceTemplate("project://{key}/board", { list: undefined }),
    { title: "Tablero", description: "Columnas y actividades de un proyecto (p. ej. project://WEB/board)", mimeType: "application/json" },
    async (uri, vars) => {
      requireScope(ctx, "read");
      const p = await resolveProject(ctx, String(vars.key));
      const b = await getBoard(ctx.actor, p.id);
      const doc = {
        project: { key: p.key, name: p.name },
        columns: b.columns.map((c) => ({
          name: c.name,
          phase: c.phase,
          activities: b.activities
            .filter((x) => x.columnId === c.id)
            .map((x) => ({ ref: `${p.key}-${x.number}`, title: x.title, priority: x.priority, assignees: x.assignees.map((s) => s.name), running: x.running?.agentName ?? null })),
        })),
      };
      return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(doc) }] };
    },
  );

  /* Prompt con el flujo completo */
  server.registerPrompt(
    "work_on_next_task",
    { title: "Trabajar en la siguiente tarea", description: "Instrucciones paso a paso para trabajar una actividad del tablero de principio a fin.", argsSchema: { project: z.string().optional() } },
    ({ project }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Trabaja en la siguiente actividad del tablero Kanban${project ? ` del proyecto ${project}` : ""}. Sigue este flujo:

1. whoami: comprueba tu agente, tu responsable y tus permisos.
2. get_next_activity${project ? ` con project=${project}` : ""}. Si devuelve null, informa de que no hay trabajo y termina.
3. Si la razón es "available": claim_activity con su referencia (indica tu modelo). Si falla con ALREADY_CLAIMED, vuelve al paso 2.
4. get_activity: lee la descripción y los CRITERIOS DE ACEPTACIÓN. Si fue devuelta, el último comentario "rejection" explica qué corregir.
5. Trabaja. Aunque el progreso no cambie, cada ~${Math.max(1, Math.floor(LEASE_MINUTES / 3))} minutos llama a heartbeat con progress y una nota breve; si no, la reserva (${LEASE_MINUTES} min) vence y la actividad vuelve a INICIO.
6. Si la tarea es grande, divídela con create_subtask. Si te bloqueas o falta información, usa add_comment; si no puedes continuar, release_activity con el motivo.
7. Sube evidencias verificables con upload_evidence: salida de tests (test), logs (log), enlace al PR (pr), capturas (image).
8. submit_for_review con un resumen claro (qué hiciste, cómo lo verificaste, qué queda) y, si los conoces, tokens_in, tokens_out y cost_usd.
9. Nunca intentes aprobar tu propio trabajo. Usa idempotency_key en las acciones para poder reintentar sin duplicar.
Si recibes LEASE_EXPIRED, detén el trabajo de esa ejecución y sigue next_step antes de continuar. Si vence una sesión de revisión o QA, la tarjeta conserva su fase. Antes de seguir una actividad recuperada, tómala o abre una nueva sesión según su fase.
Si una herramienta devuelve un error con next_step, haz eso a continuación.`,
          },
        },
      ],
    }),
  );

  return server;
}

/** Documento compacto de una actividad para el agente. */
async function activityDoc(ctx: AgentContext, id: string) {
  const d = await getActivityDetail(ctx.actor, id);
  const a = d.activity;
  const lastRejection = [...d.comments].reverse().find((c) => c.kind === "rejection");
  const [run] = d.activeRun
    ? await db.select({ leaseExpiresAt: runs.leaseExpiresAt, progress: runs.progress, progressNote: runs.progressNote, agentId: runs.agentId }).from(runs).where(eq(runs.id, d.activeRun.id))
    : [];
  const [ev] = await db.select({ n: sql<number>`count(*)::int` }).from(events).where(eq(events.activityId, id));
  return {
    ref: `${d.projectKey}-${a.number}`,
    title: a.title,
    phase: d.column.phase,
    column: d.column.name,
    priority: a.priority,
    dueAt: a.dueAt,
    description: a.description,
    acceptanceCriteria: a.acceptanceCriteria,
    context: a.context,
    assignees: a.assignees.map((x) => x.name),
    rejectCount: a.rejectCount,
    lastRejectionReason: lastRejection?.body ?? null,
    parent: a.parentId,
    activeRun: d.activeRun
      ? {
          kind: d.activeRun.kind,
          agent: d.activeRun.agentName,
          isMine: run?.agentId === ctx.agent.id,
          model: d.activeRun.model,
          startedAt: d.activeRun.startedAt,
          leaseExpiresAt: run?.leaseExpiresAt ?? null,
          heartbeatAt: d.activeRun.heartbeatAt,
          progress: run?.progress ?? null,
          progressNote: run?.progressNote ?? null,
        }
      : null,
    leaseExpired: d.runs.some((r) => r.status === "running" && r.leaseExpired),
    evidences: d.evidences.map((e) => ({
      id: e.id,
      type: e.type,
      title: e.title,
      url: e.url,
      content: e.content && e.content.length > 2000 ? e.content.slice(0, 2000) + "…" : e.content,
      fileName: e.fileName,
      currentRun: e.runId === d.activeRun?.id,
    })),
    comments: d.comments.slice(-20).map((c) => ({ kind: c.kind, by: c.agentName ?? c.authorName, body: c.body, at: c.createdAt })),
    subtasks: d.subtasks.map((s) => ({ ref: `${d.projectKey}-${s.number}`, title: s.title, phase: s.phase })),
    history: d.events.slice(0, 10).map((e) => ({ type: e.type, by: e.agentName ?? e.actorName, via: e.via, at: e.createdAt })),
    totalEvents: ev.n,
  };
}
