import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* ───────────────────────── Enums ───────────────────────── */

export const ROLES = ["SUPER_ADMIN", "ADMIN", "QA", "VIEWER", "WORKER"] as const;
export type Role = (typeof ROLES)[number];

export const PHASES = ["INICIO", "PROCESO", "REVISION", "FIN"] as const;
export type Phase = (typeof PHASES)[number];
export const phaseEnum = pgEnum("phase", PHASES);

export const PRIORITIES = ["P0", "P1", "P2", "P3"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const priorityEnum = pgEnum("priority", PRIORITIES);

export const eventViaEnum = pgEnum("event_via", ["web", "mcp", "system"]);

/* ─────────────── Better Auth (users / sessions) ─────────────── */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  // Rol global de la aplicación. Better Auth lo expone como campo adicional (no editable por el usuario).
  role: text("role").$type<Role>().notNull().default("WORKER"),
  active: boolean("active").notNull().default(true),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  // Clave inicial o restablecida por un administrador: debe cambiarse al entrar.
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("user_archived_is_inactive", sql`${t.archivedAt} is null or not ${t.active}`)]);

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ───────────────────────── Agenda del personal ───────────────────────── */

export const agendaEntries = pgTable("agenda_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  personId: text("person_id").notNull().references(() => user.id),
  title: text("title").notNull(),
  kind: text("kind").$type<"activity" | "meeting">().notNull(),
  day: date("day", { mode: "string" }).notNull(),
  time: time("time", { precision: 0 }).notNull(),
  notes: text("notes").notNull().default(""),
  agreements: text("agreements").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("agenda_entry_kind", sql`${t.kind} in ('activity', 'meeting')`),
  index("agenda_entries_day_time_idx").on(t.day, t.time),
  index("agenda_entries_person_day_idx").on(t.personId, t.day),
]);

export const agendaAttachments = pgTable("agenda_attachments", {
  id: uuid("id").primaryKey().defaultRandom(),
  entryId: uuid("entry_id").notNull().references(() => agendaEntries.id),
  name: text("name").notNull(),
  storageKey: text("storage_key").notNull(),
  size: integer("size").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("agenda_attachments_entry_idx").on(t.entryId)]);

export const agendaDispatches = pgTable("agenda_dispatches", {
  id: uuid("id").primaryKey().defaultRandom(),
  entryId: uuid("entry_id").notNull().references(() => agendaEntries.id),
  document: text("document").notNull(),
  recipient: text("recipient").notNull(),
  sentOn: date("sent_on", { mode: "string" }).notNull(),
}, (t) => [index("agenda_dispatches_entry_idx").on(t.entryId)]);

/* ───────────────────────── Dominio ───────────────────────── */

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Clave corta legible, p. ej. "WEB" → actividades WEB-1, WEB-2… */
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  ownerId: text("owner_id")
    .notNull()
    .references(() => user.id),
  activitySeq: integer("activity_seq").notNull().default(0),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] })],
);

export const columns = pgTable(
  "columns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Fase fija a la que pertenece la columna: las reglas y reportes usan la fase. */
    phase: phaseEnum("phase").notNull(),
    position: integer("position").notNull(),
    wipLimit: integer("wip_limit"),
    color: text("color"),
    /** Las 4 columnas por defecto no se pueden borrar. */
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("columns_project_idx").on(t.projectId, t.position)],
);

export const activities = pgTable(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    acceptanceCriteria: text("acceptance_criteria").notNull().default(""),
    /** Contexto para agentes: repo, rama, enlaces… */
    context: jsonb("context").$type<Record<string, unknown>>().notNull().default({}),
    priority: priorityEnum("priority").notNull().default("P2"),
    columnId: uuid("column_id")
      .notNull()
      .references(() => columns.id),
    position: integer("position").notNull().default(0),
    /** Subtareas: actividad padre (los agentes también pueden crearlas). */
    parentId: uuid("parent_id"),
    createdById: text("created_by_id")
      .notNull()
      .references(() => user.id),
    dueAt: timestamp("due_at", { withTimezone: true }),
    rejectCount: integer("reject_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("activities_project_number_uq").on(t.projectId, t.number),
    index("activities_column_idx").on(t.columnId, t.position),
    index("activities_parent_idx").on(t.parentId),
    foreignKey({ columns: [t.parentId], foreignColumns: [t.id] }).onDelete("cascade"),
  ],
);

/** Una actividad puede tener varios asignados. */
export const activityAssignees = pgTable(
  "activity_assignees",
  {
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.activityId, t.userId] }), index("activity_assignees_user_idx").on(t.userId)],
);

/* ───────────────────── Agentes y ejecuciones ───────────────────── */

export const AGENT_KINDS = ["codex", "claude", "opencode", "minimax", "hermes", "other"] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];
export const agentKindEnum = pgEnum("agent_kind", AGENT_KINDS);

/** Identidad de un agente de IA. Siempre actúa en nombre de un usuario responsable. */
export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  kind: agentKindEnum("kind").notNull(),
  defaultModel: text("default_model"),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  active: boolean("active").notNull().default(true),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("agent_archived_is_inactive", sql`${t.archivedAt} is null or not ${t.active}`)]);

export const RUN_STATUSES = ["running", "submitted", "approved", "rejected", "released"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
export const runStatusEnum = pgEnum("run_status", RUN_STATUSES);

/**
 * Tipo de sesión de trabajo. `work` es la ejecución clásica (Proceso); `review` y `qa` son
 * sesiones declaradas por quien revisa o prueba (Inicio / Revisión) y no mueven la actividad.
 */
export const RUN_KINDS = ["work", "review", "qa"] as const;
export type RunKind = (typeof RUN_KINDS)[number];
export const runKindEnum = pgEnum("run_kind", RUN_KINDS);

/**
 * Ejecución: cada vez que alguien (humano o agente) toma una actividad.
 * Una actividad devuelta desde Revisión tendrá varias ejecuciones.
 */
export const runs = pgTable(
  "runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    /** Responsable humano de la ejecución. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    /** Agente que ejecuta (null = trabajo humano). */
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
    model: text("model"),
    status: runStatusEnum("status").notNull().default("running"),
    kind: runKindEnum("kind").notNull().default("work"),
    summary: text("summary"),
    tokensIn: integer("tokens_in"),
    tokensOut: integer("tokens_out"),
    costUsd: numeric("cost_usd", { precision: 12, scale: 4 }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** Reserva (lease) de agentes MCP: si vence sin heartbeat, la actividad se libera sola. Null = sin caducidad (trabajo humano). */
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    /** Progreso informado por el agente (0-100) y nota breve. */
    progress: integer("progress"),
    progressNote: text("progress_note"),
  },
  (t) => [index("runs_activity_idx").on(t.activityId, t.startedAt), index("runs_agent_idx").on(t.agentId)],
);

export const EVIDENCE_TYPES = ["image", "file", "log", "link", "pr", "test", "text"] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];
export const evidenceTypeEnum = pgEnum("evidence_type", EVIDENCE_TYPES);

export const evidences = pgTable(
  "evidences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
    type: evidenceTypeEnum("type").notNull(),
    title: text("title").notNull(),
    /** Para enlaces y PRs. */
    url: text("url"),
    /** Para texto, logs y resultados de tests. */
    content: text("content"),
    /** Para archivos e imágenes. */
    storageKey: text("storage_key"),
    fileName: text("file_name"),
    mime: text("mime"),
    size: integer("size"),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdByAgentId: uuid("created_by_agent_id").references(() => agents.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("evidences_activity_idx").on(t.activityId, t.createdAt), index("evidences_run_idx").on(t.runId)],
);

export const COMMENT_KINDS = ["comment", "rejection", "approval", "release", "reopen"] as const;
export const commentKindEnum = pgEnum("comment_kind", COMMENT_KINDS);

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    authorUserId: text("author_user_id").references(() => user.id, { onDelete: "set null" }),
    authorAgentId: uuid("author_agent_id").references(() => agents.id, { onDelete: "set null" }),
    kind: commentKindEnum("kind").notNull().default("comment"),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("comments_activity_idx").on(t.activityId, t.createdAt)],
);

/** Registro inmutable de eventos: base de la trazabilidad y de los reportes. */
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    activityId: uuid("activity_id").references(() => activities.id, { onDelete: "set null" }),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    actorAgentId: uuid("actor_agent_id").references(() => agents.id, { onDelete: "set null" }),
    via: eventViaEnum("via").notNull().default("web"),
    type: text("type").notNull(),
    fromColumnId: uuid("from_column_id"),
    toColumnId: uuid("to_column_id"),
    fromPhase: phaseEnum("from_phase"),
    toPhase: phaseEnum("to_phase"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    index("events_activity_idx").on(t.activityId, t.createdAt),
    index("events_project_idx").on(t.projectId, t.createdAt),
    // Feed global paginado por cursor (created_at, id)
    index("events_created_idx").on(t.createdAt, t.id),
  ],
);

/* ───────────────────────── Relaciones ───────────────────────── */

export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(user, { fields: [projects.ownerId], references: [user.id] }),
  columns: many(columns),
  activities: many(activities),
  members: many(projectMembers),
}));

export const projectMembersRelations = relations(projectMembers, ({ one }) => ({
  project: one(projects, { fields: [projectMembers.projectId], references: [projects.id] }),
  user: one(user, { fields: [projectMembers.userId], references: [user.id] }),
}));

export const columnsRelations = relations(columns, ({ one, many }) => ({
  project: one(projects, { fields: [columns.projectId], references: [projects.id] }),
  activities: many(activities),
}));

export const activitiesRelations = relations(activities, ({ one, many }) => ({
  project: one(projects, { fields: [activities.projectId], references: [projects.id] }),
  column: one(columns, { fields: [activities.columnId], references: [columns.id] }),
  assignees: many(activityAssignees),
}));

export const activityAssigneesRelations = relations(activityAssignees, ({ one }) => ({
  activity: one(activities, { fields: [activityAssignees.activityId], references: [activities.id] }),
  user: one(user, { fields: [activityAssignees.userId], references: [user.id] }),
}));

/* ───────────────────────── MCP: tokens e idempotencia ───────────────────────── */

export const TOKEN_SCOPES = ["read", "work", "comment"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

/** Token de API de un agente. Solo se guarda el hash (SHA-256); el valor se muestra una vez al crearlo. */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Primeros caracteres del token, para reconocerlo en la interfaz (kbn_ab12…). */
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull(),
    scopes: text("scopes").array().notNull(),
    /** Null = todos los proyectos que el responsable puede ver. */
    projectIds: uuid("project_ids").array(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("api_tokens_hash_idx").on(t.hash), index("api_tokens_agent_idx").on(t.agentId)],
);

/** Respuestas guardadas por idempotency_key: un reintento del agente devuelve lo mismo sin repetir la acción. */
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    tokenId: uuid("token_id")
      .notNull()
      .references(() => apiTokens.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    tool: text("tool").notNull(),
    response: jsonb("response").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tokenId, t.key] })],
);

export const DEFAULT_COLUMNS: { name: string; phase: Phase }[] = [
  { name: "Inicio", phase: "INICIO" },
  { name: "Proceso", phase: "PROCESO" },
  { name: "Revisión", phase: "REVISION" },
  { name: "Terminado", phase: "FIN" },
];
