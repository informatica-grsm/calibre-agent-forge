import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { PHASES, type Phase } from "@/db/schema";
import { type Actor } from "./permissions";

/**
 * Reportes. Todo se calcula a partir de `events` (historial inmutable) y `runs`,
 * así que cualquier periodo pasado se puede recalcular.
 */

export const REPORT_TZ = process.env.REPORT_TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

const day = (d: Date) => d.toISOString().slice(0, 10);

export const reportFilters = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  project: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  agent: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  person: z.string().max(64).optional().or(z.literal("").transform(() => undefined)),
});
export type ReportFilters = z.infer<typeof reportFilters>;

/** Normaliza filtros: rango por defecto de 30 días; el trabajador solo ve lo suyo. */
export function resolveFilters(actor: Actor, raw: Record<string, string | string[] | undefined>) {
  const pick = (k: string) => (Array.isArray(raw[k]) ? raw[k]![0] : raw[k]) as string | undefined;
  const f = reportFilters.parse({ from: pick("from"), to: pick("to"), project: pick("project"), agent: pick("agent"), person: pick("person") });
  const to = f.to ?? day(new Date());
  const from = f.from ?? day(new Date(Date.now() - 29 * 86_400_000));
  const [a, b] = from <= to ? [from, to] : [to, from];
  return { ...f, from: a, to: b, person: actor.role === "WORKER" ? actor.id : f.person };
}
export type ResolvedFilters = ReturnType<typeof resolveFilters>;

type Row = Record<string, unknown>;
async function q<T = Row>(query: SQL): Promise<T[]> {
  const r = await db.execute(query);
  return r.rows as T[];
}

const num = (v: unknown) => (v == null ? null : Number(v));

export async function getReport(actor: Actor, f: ResolvedFilters) {
  // Límites del rango en la zona horaria del reporte: [from 00:00, to+1 00:00)
  const start = sql`(${f.from}::date)::timestamp at time zone ${REPORT_TZ}`;
  const end = sql`((${f.to}::date + 1))::timestamp at time zone ${REPORT_TZ}`;

  // Actividades en alcance (proyecto / persona / agente)
  const scoped = sql`
    select a.id, a.project_id, a.number, a.title, a.priority, a.created_at, a.due_at, a.reject_count,
           p.key as project_key, p.name as project_name, c.phase
    from activities a
    join projects p on p.id = a.project_id
    join columns c on c.id = a.column_id
    where p.archived_at is null
      and (${f.project ?? null}::uuid is null or a.project_id = ${f.project ?? null}::uuid)
      and (${f.person ?? null}::text is null or exists (select 1 from activity_assignees aa where aa.activity_id = a.id and aa.user_id = ${f.person ?? null}::text))
      and (${f.agent ?? null}::uuid is null or exists (select 1 from runs r where r.activity_id = a.id and r.agent_id = ${f.agent ?? null}::uuid))`;

  // Actividades terminadas en el rango (última aprobación dentro del periodo)
  const completedCte = sql`
    completed as (
      select s.*, ap.approved_at,
        (select min(e.created_at) from events e where e.activity_id = s.id and e.type = 'activity.claim') as first_claim_at,
        (select r.agent_id from runs r where r.activity_id = s.id and r.status = 'approved' order by r.started_at desc limit 1) as agent_id
      from scoped s
      join lateral (
        select max(e.created_at) as approved_at from events e
        where e.activity_id = s.id and e.type = 'activity.approve' and e.created_at >= ${start} and e.created_at < ${end}
      ) ap on ap.approved_at is not null
    )`;

  const [kpiRows, series, phaseTimes, agentsRows, peopleRows, projectRows, detail, reasons] = await Promise.all([
    // KPIs del periodo
    q(sql`with scoped as (${scoped}), ${completedCte},
      decisions as (
        select e.type, e.created_at,
          (select max(s2.created_at) from events s2 where s2.activity_id = e.activity_id and s2.type = 'activity.submit' and s2.created_at <= e.created_at) as submitted_at
        from events e join scoped s on s.id = e.activity_id
        where e.type in ('activity.approve', 'activity.reject') and e.created_at >= ${start} and e.created_at < ${end}
      ),
      period_runs as (
        select r.* from runs r join scoped s on s.id = r.activity_id
        where r.started_at >= ${start} and r.started_at < ${end} and (${f.agent ?? null}::uuid is null or r.agent_id = ${f.agent ?? null}::uuid)
      )
      select
        (select count(*) from scoped where created_at >= ${start} and created_at < ${end})::int as created,
        (select count(*) from completed)::int as completed,
        (select count(*) from scoped where phase in ('PROCESO', 'REVISION'))::int as wip,
        (select count(*) from scoped where phase = 'REVISION')::int as in_review,
        (select avg(extract(epoch from approved_at - created_at)) from completed) as lead_secs,
        (select avg(extract(epoch from approved_at - first_claim_at)) from completed where first_claim_at is not null) as cycle_secs,
        (select avg(extract(epoch from created_at - submitted_at)) from decisions where submitted_at is not null) as review_wait_secs,
        (select count(*) from decisions where type = 'activity.approve')::int as approvals,
        (select count(*) from decisions where type = 'activity.reject')::int as rejections,
        (select count(*) from completed where reject_count = 0)::int as first_pass,
        (select count(*) from completed where due_at is not null)::int as with_due,
        (select count(*) from completed where due_at is not null and approved_at <= due_at)::int as on_time,
        (select count(*) from scoped where phase <> 'FIN' and due_at < now())::int as overdue,
        (select count(*) from events e join scoped s on s.id = e.activity_id
           where e.type = 'activity.release' and e.via = 'system' and e.created_at >= ${start} and e.created_at < ${end})::int as expired_leases,
        (select count(*) from period_runs)::int as runs,
        (select coalesce(sum(coalesce(tokens_in, 0)), 0) from period_runs)::bigint as tokens_in,
        (select coalesce(sum(coalesce(tokens_out, 0)), 0) from period_runs)::bigint as tokens_out,
        (select coalesce(sum(cost_usd), 0) from period_runs) as cost_usd`),

    // Serie diaria: creadas y terminadas
    q(sql`with scoped as (${scoped}), ${completedCte},
      days as (select generate_series(${f.from}::date, ${f.to}::date, interval '1 day')::date as d)
      select to_char(d, 'YYYY-MM-DD') as day,
        (select count(*) from scoped where (created_at at time zone ${REPORT_TZ})::date = d)::int as created,
        (select count(*) from completed where (approved_at at time zone ${REPORT_TZ})::date = d)::int as completed
      from days order by d`),

    // Tiempo medio en cada fase (tramos que empezaron en el periodo)
    q(sql`with scoped as (${scoped})
      select phase, avg(secs) as avg_secs, count(*)::int as n from (
        select e.to_phase as phase, e.created_at,
          extract(epoch from coalesce(lead(e.created_at) over (partition by e.activity_id order by e.created_at), now()) - e.created_at) as secs
        from events e join scoped s on s.id = e.activity_id
        where e.to_phase is not null and e.from_phase is distinct from e.to_phase
      ) x
      where created_at >= ${start} and created_at < ${end} and phase <> 'FIN'
      group by phase`),

    // Por agente
    q(sql`with scoped as (${scoped})
      select ag.id, ag.name, ag.kind, u.name as owner,
        count(r.id)::int as runs,
        count(r.id) filter (where r.status = 'approved')::int as approved,
        count(r.id) filter (where r.status = 'rejected')::int as rejected,
        count(r.id) filter (where r.status = 'running')::int as running,
        (select count(*) from events e join scoped s2 on s2.id = e.activity_id
          where e.actor_agent_id = ag.id and e.type = 'activity.release' and e.via = 'system'
            and e.created_at >= ${start} and e.created_at < ${end})::int as expired_leases,
        avg(extract(epoch from r.ended_at - r.started_at)) filter (where r.status in ('submitted', 'approved', 'rejected')) as avg_run_secs,
        coalesce(sum(coalesce(r.tokens_in, 0) + coalesce(r.tokens_out, 0)), 0)::bigint as tokens,
        coalesce(sum(r.cost_usd), 0) as cost_usd
      from agents ag
      join "user" u on u.id = ag.owner_user_id
      left join runs r on r.agent_id = ag.id and r.started_at >= ${start} and r.started_at < ${end}
        and r.activity_id in (select id from scoped)
      where (${f.agent ?? null}::uuid is null or ag.id = ${f.agent ?? null}::uuid)
        and (${actor.role === "WORKER" ? actor.id : null}::text is null or ag.owner_user_id = ${actor.role === "WORKER" ? actor.id : null}::text)
      group by ag.id, ag.name, ag.kind, u.name
      having count(r.id) > 0 or ag.active
      order by count(r.id) desc, ag.name`),

    // Por persona (asignados)
    q(sql`with scoped as (${scoped}), ${completedCte}
      select u.id, u.name,
        count(distinct s.id)::int as assigned,
        count(distinct s.id) filter (where s.phase <> 'FIN')::int as open,
        count(distinct c.id)::int as completed,
        count(distinct s.id) filter (where s.phase <> 'FIN' and s.due_at < now())::int as overdue,
        count(distinct c.id) filter (where c.due_at is not null and c.approved_at <= c.due_at)::int as on_time,
        count(distinct c.id) filter (where c.due_at is not null)::int as with_due,
        coalesce(sum(s.reject_count), 0)::int as rejections
      from scoped s
      join activity_assignees aa on aa.activity_id = s.id
      join "user" u on u.id = aa.user_id
      left join completed c on c.id = s.id
      group by u.id, u.name
      order by count(distinct c.id) desc, u.name`),

    // Por proyecto
    q(sql`with scoped as (${scoped}), ${completedCte}
      select s.project_id as id, s.project_key as key, s.project_name as name,
        count(*)::int as total,
        count(*) filter (where s.phase = 'FIN')::int as done,
        count(*) filter (where s.phase in ('PROCESO', 'REVISION'))::int as wip,
        count(*) filter (where s.phase <> 'FIN' and s.due_at < now())::int as overdue,
        (select count(*) from completed c where c.project_id = s.project_id)::int as completed_in_period
      from scoped s group by s.project_id, s.project_key, s.project_name order by s.project_key`),

    // Detalle de actividades terminadas
    q(sql`with scoped as (${scoped}), ${completedCte}
      select c.id, c.project_key || '-' || c.number as ref, c.title, c.priority, c.created_at, c.approved_at, c.due_at,
        c.reject_count, ag.name as agent,
        extract(epoch from c.approved_at - c.created_at) as lead_secs,
        extract(epoch from c.approved_at - c.first_claim_at) as cycle_secs,
        (select string_agg(u.name, ', ' order by u.name) from activity_assignees aa join "user" u on u.id = aa.user_id where aa.activity_id = c.id) as assignees,
        (select coalesce(sum(coalesce(r.tokens_in, 0) + coalesce(r.tokens_out, 0)), 0) from runs r where r.activity_id = c.id)::bigint as tokens,
        (select coalesce(sum(r.cost_usd), 0) from runs r where r.activity_id = c.id) as cost_usd
      from completed c left join agents ag on ag.id = c.agent_id
      order by c.approved_at desc
      limit 1000`),

    // Motivos de devolución recientes
    q(sql`with scoped as (${scoped})
      select s.project_key || '-' || s.number as ref, s.title, cm.body, cm.created_at,
        case when ag.name is not null then ag.name || coalesce(' (' || u.name || ')', '') else u.name end as by
      from comments cm join scoped s on s.id = cm.activity_id
      left join "user" u on u.id = cm.author_user_id left join agents ag on ag.id = cm.author_agent_id
      where cm.kind = 'rejection' and cm.created_at >= ${start} and cm.created_at < ${end}
      order by cm.created_at desc limit 15`),
  ]);

  const k = kpiRows[0];
  const decided = Number(k.approvals) + Number(k.rejections);
  const phaseMap = Object.fromEntries(phaseTimes.map((p) => [p.phase as Phase, { avgSecs: num(p.avg_secs), n: Number(p.n) }]));

  return {
    filters: f,
    tz: REPORT_TZ,
    kpis: {
      created: Number(k.created),
      completed: Number(k.completed),
      wip: Number(k.wip),
      inReview: Number(k.in_review),
      leadSecs: num(k.lead_secs),
      cycleSecs: num(k.cycle_secs),
      reviewWaitSecs: num(k.review_wait_secs),
      rejectRate: decided ? Number(k.rejections) / decided : null,
      firstPassRate: Number(k.completed) ? Number(k.first_pass) / Number(k.completed) : null,
      onTimeRate: Number(k.with_due) ? Number(k.on_time) / Number(k.with_due) : null,
      overdue: Number(k.overdue),
      expiredLeases: Number(k.expired_leases),
      runs: Number(k.runs),
      tokensIn: Number(k.tokens_in),
      tokensOut: Number(k.tokens_out),
      costUsd: Number(k.cost_usd),
    },
    series: series.map((s) => ({ day: String(s.day), created: Number(s.created), completed: Number(s.completed) })),
    phaseTimes: PHASES.filter((p) => p !== "FIN").map((p) => ({ phase: p, avgSecs: phaseMap[p]?.avgSecs ?? null, n: phaseMap[p]?.n ?? 0 })),
    agents: agentsRows.map((a) => {
      const decidedRuns = Number(a.approved) + Number(a.rejected);
      return {
        id: String(a.id),
        name: String(a.name),
        kind: String(a.kind),
        owner: String(a.owner),
        runs: Number(a.runs),
        approved: Number(a.approved),
        rejected: Number(a.rejected),
        running: Number(a.running),
        approvalRate: decidedRuns ? Number(a.approved) / decidedRuns : null,
        expiredLeases: Number(a.expired_leases),
        avgRunSecs: num(a.avg_run_secs),
        tokens: Number(a.tokens),
        costUsd: Number(a.cost_usd),
      };
    }),
    people: peopleRows.map((p) => ({
      id: String(p.id),
      name: String(p.name),
      assigned: Number(p.assigned),
      open: Number(p.open),
      completed: Number(p.completed),
      overdue: Number(p.overdue),
      onTimeRate: Number(p.with_due) ? Number(p.on_time) / Number(p.with_due) : null,
      rejections: Number(p.rejections),
    })),
    projects: projectRows.map((p) => ({
      id: String(p.id),
      key: String(p.key),
      name: String(p.name),
      total: Number(p.total),
      done: Number(p.done),
      wip: Number(p.wip),
      overdue: Number(p.overdue),
      completedInPeriod: Number(p.completed_in_period),
      progress: Number(p.total) ? Number(p.done) / Number(p.total) : 0,
    })),
    detail: detail.map((d) => ({
      ref: String(d.ref),
      title: String(d.title),
      priority: String(d.priority),
      assignees: (d.assignees as string | null) ?? "",
      agent: (d.agent as string | null) ?? "",
      createdAt: new Date(d.created_at as string),
      approvedAt: new Date(d.approved_at as string),
      dueAt: d.due_at ? new Date(d.due_at as string) : null,
      rejects: Number(d.reject_count),
      leadSecs: num(d.lead_secs),
      cycleSecs: num(d.cycle_secs),
      tokens: Number(d.tokens),
      costUsd: Number(d.cost_usd),
    })),
    reasons: reasons.map((r) => ({ ref: String(r.ref), title: String(r.title), body: String(r.body), by: (r.by as string | null) ?? "", at: new Date(r.created_at as string) })),
  };
}

export type Report = Awaited<ReturnType<typeof getReport>>;

/** Duración legible: 2 d 4 h, 3 h 10 min, 12 min. */
export function fmtDuration(secs: number | null | undefined) {
  if (secs == null || !isFinite(secs)) return "—";
  const m = Math.round(secs / 60);
  if (secs < 60) return "< 1 min";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
export const fmtPct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)} %`);
export const fmtUsd = (v: number) => `$${v.toFixed(2)}`;
