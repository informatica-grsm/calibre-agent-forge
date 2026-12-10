import "server-only";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { and, asc, desc, eq, exists, inArray, isNull, notExists, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { activities, activityAssignees, columns, EVIDENCE_TYPES, events, idempotencyKeys, PHASES, PRIORITIES, projects, runs, user, type Phase } from "@/db/schema";
import { listProjects, createActivity, createSubtask, getBoard } from "@/core/board";
import { DomainError, isAdminOrAbove, seesEverything } from "@/core/permissions";
import type { AgentContext } from "@/core/tokens";
import { addComment, addEvidence, getActivityDetail, heartbeat, LEASE_MINUTES, phaseColumn, transition } from "@/core/workflow";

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
        "Usa referencias legibles como WEB-12. Si un error trae next_step, haz eso a continuación. Usa el prompt work_on_next_task para instrucciones completas.",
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
        canCreateActivities: isAdminOrAbove(ctx.actor),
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
        "Sugiere la siguiente actividad a trabajar. Primero devuelve la que ya tienes en Proceso (p. ej. devuelta para corregir); si no hay, la disponible de mayor prioridad. No la toma: después llama a claim_activity.",
      scope: "read",
      readOnly: true,
      input: { project: z.string().optional().describe("Clave del proyecto para limitar la búsqueda") },
    },
    async (a) => {
      const p = a.project ? await resolveProject(ctx, a.project) : null;
      // 1) Trabajo en curso de este agente (o devuelto a Proceso)
      const conds = [...visibleFilter(ctx), eq(columns.phase, "PROCESO"), eq(runs.status, "running"), eq(runs.agentId, ctx.agent.id)];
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
      description: `Renueva la reserva (${LEASE_MINUTES} min) de una actividad en PROCESO e informa progreso. Llámala cada pocos minutos mientras trabajas. Si dejas de hacerlo, la actividad vuelve a INICIO.`,
      scope: "work",
      input: {
        activity: z.string().describe(ACTIVITY_REF),
        progress: z.number().int().min(0).max(100).optional().describe("Porcentaje estimado"),
        note: z.string().max(500).optional().describe("Qué estás haciendo ahora (se muestra a los humanos)"),
      },
    },
    async (a) => ({ ok: true, ...(await heartbeat(ctx.actor, await resolveActivity(ctx, a.activity), ctx.agent.id, { progress: a.progress, note: a.note })) }),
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
      description: "Aprueba (REVISION → FIN) o devuelve (REVISION → PROCESO) una actividad. Solo si el responsable de este agente es Admin o Super Admin. Devolver exige motivo.",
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
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "create_subtask", a.idempotency_key, async () => {
        const parentId = await resolveActivity(ctx, a.parent);
        const sub = await createSubtask(
          ctx.actor,
          parentId,
          { title: a.title, description: a.description, acceptanceCriteria: a.acceptance_criteria, priority: a.priority },
          { via: "mcp", agentId: ctx.agent.id },
        );
        return { ok: true, activity: sub.ref, phase: "INICIO" };
      }),
  );

  /* create_activity */
  tool(
    "create_activity",
    {
      title: "Crear actividad",
      description: "Crea una actividad nueva en INICIO. Solo si el responsable de este agente es Admin o Super Admin (para dividir trabajo propio usa create_subtask).",
      scope: "work",
      input: {
        project: z.string().describe("Clave del proyecto, p. ej. WEB"),
        title: z.string().min(3).max(200),
        description: z.string().max(10000).optional(),
        acceptance_criteria: z.string().max(10000).optional(),
        priority: z.enum(PRIORITIES).optional(),
        assignee_emails: z.array(z.string().email()).max(20).optional().describe("Correos de las personas asignadas"),
        idempotency_key: idemKey,
      },
    },
    async (a) =>
      idempotent(ctx, "create_activity", a.idempotency_key, async () => {
        const p = await resolveProject(ctx, a.project);
        const emails = (a.assignee_emails ?? []).map((e) => e.toLowerCase());
        const people = emails.length ? await db.select({ id: user.id, email: user.email }).from(user).where(and(inArray(user.email, emails), eq(user.active, true))) : [];
        const missing = emails.filter((e) => !people.some((x) => x.email.toLowerCase() === e));
        if (missing.length) throw new DomainError("UNKNOWN_USER", `No hay usuarios activos con: ${missing.join(", ")}`);
        const act = await createActivity(
          ctx.actor,
          p.id,
          { title: a.title, description: a.description, acceptanceCriteria: a.acceptance_criteria, priority: a.priority, assigneeIds: people.map((x) => x.id) },
          { via: "mcp", agentId: ctx.agent.id },
        );
        return { ok: true, activity: act.ref, phase: "INICIO" };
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
5. Trabaja. Cada ~${Math.max(1, Math.floor(LEASE_MINUTES / 3))} minutos llama a heartbeat con progress y una nota breve; si no, la reserva (${LEASE_MINUTES} min) vence y la actividad vuelve a INICIO.
6. Si la tarea es grande, divídela con create_subtask. Si te bloqueas o falta información, usa add_comment; si no puedes continuar, release_activity con el motivo.
7. Sube evidencias verificables con upload_evidence: salida de tests (test), logs (log), enlace al PR (pr), capturas (image).
8. submit_for_review con un resumen claro (qué hiciste, cómo lo verificaste, qué queda) y, si los conoces, tokens_in, tokens_out y cost_usd.
9. Nunca intentes aprobar tu propio trabajo. Usa idempotency_key en las acciones para poder reintentar sin duplicar.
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
          agent: d.activeRun.agentName,
          isMine: run?.agentId === ctx.agent.id,
          model: d.activeRun.model,
          startedAt: d.activeRun.startedAt,
          leaseExpiresAt: run?.leaseExpiresAt ?? null,
          progress: run?.progress ?? null,
          progressNote: run?.progressNote ?? null,
        }
      : null,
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
