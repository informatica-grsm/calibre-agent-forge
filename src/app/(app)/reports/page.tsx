import Link from "next/link";
import { requireActor } from "@/core/session";
import { withBase } from "@/lib/base-path";
import { listAgents } from "@/core/agents";
import { listAssignableUsers, listProjects } from "@/core/board";
import { fmtDuration, fmtPct, fmtUsd, getReport, resolveFilters } from "@/core/reports";
import { PHASE_LABEL, PriorityJewel } from "@/components/ui";
import { PhaseBars, ThroughputChart } from "./charts";
import type { Priority } from "@/db/schema";

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const actor = await requireActor();
  const f = resolveFilters(actor, await searchParams);
  const worker = actor.role === "WORKER";
  const [r, projects, agents, people] = await Promise.all([
    getReport(actor, f),
    listProjects(actor),
    listAgents(actor),
    worker ? Promise.resolve([]) : listAssignableUsers(),
  ]);

  const qs = new URLSearchParams(Object.entries({ from: f.from, to: f.to, project: f.project ?? "", agent: f.agent ?? "", person: worker ? "" : (f.person ?? "") }).filter(([, v]) => v));
  const exportHref = (format: string) => withBase(`/api/reports/export?${qs.toString()}&format=${format}`);
  const k = r.kpis;
  const presets = [
    { label: "7 días", days: 7 },
    { label: "30 días", days: 30 },
    { label: "90 días", days: 90 },
  ];
  const preset = (days: number) => presetHref(qs, days);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="engraved">Reportes</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Cronometraje del movimiento</h1>
          <p className="mt-1 text-sm text-ink-2">
            {worker ? "Tus actividades" : "Todas las actividades visibles"} · del {f.from} al {f.to} · zona horaria {r.tz}
          </p>
        </div>
        <div className="flex gap-2" aria-label="Descargar reporte">
          <a className="btn" href={exportHref("csv")} download>
            CSV
          </a>
          <a className="btn" href={exportHref("xlsx")} download>
            Excel
          </a>
          <a className="btn btn-primary" href={exportHref("pdf")} download>
            PDF
          </a>
        </div>
      </div>

      {/* Filtros: una sola fila sobre los gráficos */}
      <form className="plate flex flex-wrap items-end gap-3 p-4" method="get">
        <Field label="Desde">
          <input type="date" name="from" defaultValue={f.from} className="field h-9 py-1" />
        </Field>
        <Field label="Hasta">
          <input type="date" name="to" defaultValue={f.to} className="field h-9 py-1" />
        </Field>
        <Field label="Proyecto">
          <select name="project" defaultValue={f.project ?? ""} className="field h-9 py-1">
            <option value="">Todos</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.key} · {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Agente">
          <select name="agent" defaultValue={f.agent ?? ""} className="field h-9 py-1">
            <option value="">Todos</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        {!worker && (
          <Field label="Persona">
            <select name="person" defaultValue={f.person ?? ""} className="field h-9 py-1">
              <option value="">Todas</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <button className="btn btn-primary h-9">Aplicar</button>
        <div className="ml-auto flex gap-1 text-xs">
          {presets.map((p) => (
            <Link key={p.days} href={preset(p.days)} className="rounded-md px-2 py-1 text-ink-2 hover:bg-lume-soft">
              {p.label}
            </Link>
          ))}
        </div>
      </form>

      {/* Indicadores */}
      <section aria-label="Indicadores del periodo" className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Kpi label="Terminadas" value={k.completed} hint={`${k.created} creadas`} />
        <Kpi label="En curso (WIP)" value={k.wip} hint={`${k.inReview} en revisión`} />
        <Kpi label="Lead time" value={fmtDuration(k.leadSecs)} hint="creación → fin" />
        <Kpi label="Cycle time" value={fmtDuration(k.cycleSecs)} hint="toma → fin" />
        <Kpi label="Espera de revisión" value={fmtDuration(k.reviewWaitSecs)} hint="envío → decisión" />
        <Kpi label="Tasa de rechazo" value={fmtPct(k.rejectRate)} hint={`1ª aprob. ${fmtPct(k.firstPassRate)}`} />
        <Kpi label="A tiempo" value={fmtPct(k.onTimeRate)} hint={`${k.overdue} vencidas abiertas`} />
        <Kpi label="Coste" value={fmtUsd(k.costUsd)} hint={`${(k.tokensIn + k.tokensOut).toLocaleString("es")} tokens · ${k.runs} ejec.`} />
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="plate p-5 xl:col-span-2">
          <h2 className="mb-3 font-medium">Actividades creadas y terminadas por día</h2>
          <ThroughputChart data={r.series} />
        </section>
        <section className="plate p-5">
          <h2 className="mb-1 font-medium">Tiempo medio en cada fase</h2>
          <p className="mb-4 text-xs text-ink-3">Tramos iniciados en el periodo. Revisión = espera de un humano.</p>
          <PhaseBars rows={r.phaseTimes.map((p) => ({ label: PHASE_LABEL[p.phase], value: p.avgSecs, text: fmtDuration(p.avgSecs), n: p.n }))} />
          {k.expiredLeases > 0 && <p className="mt-4 text-xs text-warn">⚠ {k.expiredLeases} reserva(s) de agente vencida(s) en el periodo (tareas abandonadas).</p>}
        </section>
      </div>

      <Table
        title="Por agente"
        empty="Sin ejecuciones de agentes en el periodo."
        head={["Agente", "Responsable", "Ejec.", "Aprob.", "Devueltas", "% aprob.", "Abandonos", "Duración media", "Tokens", "Coste"]}
        rows={r.agents.map((a) => [
          <span key="n">
            {a.name} <span className="engraved !text-[.6rem]">{a.kind}</span>
          </span>,
          a.owner,
          a.runs,
          a.approved,
          a.rejected,
          fmtPct(a.approvalRate),
          a.expiredLeases,
          fmtDuration(a.avgRunSecs),
          a.tokens.toLocaleString("es"),
          fmtUsd(a.costUsd),
        ])}
      />

      <div className="grid gap-6 xl:grid-cols-2">
        {!worker && (
          <Table
            title="Por persona"
            empty="Sin asignaciones."
            head={["Persona", "Asignadas", "Abiertas", "Terminadas", "Vencidas", "A tiempo", "Devoluciones"]}
            rows={r.people.map((p) => [p.name, p.assigned, p.open, p.completed, p.overdue, fmtPct(p.onTimeRate), p.rejections])}
          />
        )}
        <Table
          title="Por proyecto"
          empty="Sin proyectos."
          head={["Proyecto", "Avance", "Total", "En curso", "Vencidas", "Terminadas en periodo"]}
          rows={r.projects.map((p) => [
            <span key="p">
              <span className="mr-1.5 font-mono text-xs text-gold">{p.key}</span>
              {p.name}
            </span>,
            <span key="a" className="flex items-center gap-2">
              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-line-soft">
                <span className="block h-full bg-[var(--series-1)]" style={{ width: `${p.progress * 100}%` }} />
              </span>
              {fmtPct(p.progress)}
            </span>,
            p.total,
            p.wip,
            p.overdue,
            p.completedInPeriod,
          ])}
        />
      </div>

      <section className="plate p-5">
        <h2 className="mb-3 font-medium">Motivos de devolución recientes</h2>
        {r.reasons.length === 0 ? (
          <p className="py-4 text-center text-sm text-ink-3">Sin devoluciones en el periodo.</p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {r.reasons.map((x, i) => (
              <li key={i} className="py-2.5 text-sm">
                <p>
                  <span className="mr-2 font-mono text-xs text-ink-3">{x.ref}</span>
                  {x.body}
                </p>
                <p className="text-xs text-ink-3">
                  {x.by} · {x.at.toLocaleDateString("es", { day: "2-digit", month: "short" })} · {x.title}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Table
        title={`Actividades terminadas (${r.detail.length})`}
        empty="Ninguna actividad terminada en el periodo."
        head={["Ref.", "Título", "Prioridad", "Asignados", "Agente", "Lead time", "Cycle time", "Devol.", "Coste", "Terminada"]}
        rows={r.detail.map((d) => [
          <span key="r" className="font-mono text-xs">
            {d.ref}
          </span>,
          d.title,
          <PriorityJewel key="p" priority={d.priority as Priority} />,
          d.assignees,
          d.agent || "—",
          fmtDuration(d.leadSecs),
          fmtDuration(d.cycleSecs),
          d.rejects,
          fmtUsd(d.costUsd),
          d.approvedAt.toLocaleDateString("es", { day: "2-digit", month: "short" }),
        ])}
      />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="engraved">{label}</span>
      {children}
    </label>
  );
}

function Kpi({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="plate p-4">
      <p className="engraved !text-[.6rem]">{label}</p>
      <p className="mt-1 font-mono text-xl">{value}</p>
      {hint && <p className="mt-0.5 truncate text-[.7rem] text-ink-3">{hint}</p>}
    </div>
  );
}

function Table({ title, head, rows, empty }: { title: string; head: string[]; rows: React.ReactNode[][]; empty: string }) {
  return (
    <section className="plate overflow-hidden">
      <h2 className="px-5 pt-5 font-medium">{title}</h2>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-3">{empty}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-line-soft text-left">
                {head.map((h, i) => (
                  <th key={h} className={`engraved whitespace-nowrap px-4 py-2 !text-[.6rem] font-normal ${i > 1 ? "text-right" : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-b border-line-soft last:border-0 hover:bg-lume-soft/50">
                  {r.map((c, j) => (
                    <td key={j} className={`px-4 py-2 ${j > 1 ? "whitespace-nowrap text-right font-mono text-xs" : j === 0 ? "whitespace-nowrap" : ""}`}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Enlace a los últimos N días conservando el resto de filtros. */
function presetHref(qs: URLSearchParams, days: number) {
  const p = new URLSearchParams(qs);
  const now = new Date();
  p.set("to", now.toISOString().slice(0, 10));
  p.set("from", new Date(now.getTime() - (days - 1) * 86_400_000).toISOString().slice(0, 10));
  return `/reports?${p}`;
}
