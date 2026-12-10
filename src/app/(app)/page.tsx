import Link from "next/link";
import { PHASES, type Phase } from "@/db/schema";
import { requireActor } from "@/core/session";
import { listProjects } from "@/core/board";
import { getDashboard, type Dashboard } from "@/core/dashboard";
import { seesEverything } from "@/core/permissions";
import { DialRing, EmptyState, PHASE_COLOR, PHASE_LABEL, PriorityJewel } from "@/components/ui";
import { Elapsed } from "@/components/elapsed";
import { ActivityFeed } from "@/components/activity-feed";
import { RunningList } from "@/components/running-list";

type Row = Dashboard["returned"][number];

export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  const actor = await requireActor();
  const welcome = (await searchParams).bienvenida === "1";
  const global = seesEverything(actor);
  const [d, list] = await Promise.all([getDashboard(actor), listProjects(actor)]);

  const totals = Object.fromEntries(PHASES.map((p) => [p, 0])) as Record<Phase, number>;
  for (const r of d.byPhase) totals[r.phase] = r.n;
  const total = PHASES.reduce((s, p) => s + totals[p], 0);
  const alerts = d.returned.length + d.overdue.length + d.stuck.length + d.unassigned.length;

  return (
    <div className="space-y-8">
      {welcome && (
        <Link href="/guide" className="plate group flex items-center gap-4 border-gold-soft p-5 transition-shadow hover:shadow-lift">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-gold text-2xl" aria-hidden>
            📘
          </span>
          <span className="flex-1">
            <span className="block font-medium">¡Clave lista, bienvenido a Calibre!</span>
            <span className="block text-sm text-ink-2">Empieza por el manual: en 8 minutos sabrás qué puedes hacer con tu rol y cómo trabajar con agentes.</span>
          </span>
          <span className="text-sm text-lume group-hover:underline">Abrir manual →</span>
        </Link>
      )}
      <div>
        <p className="engraved">{global ? "Vista general" : "Mi trabajo"}</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{global ? "Estado del movimiento" : `Hola, ${actor.name.split(" ")[0]}`}</h1>
        <p className="mt-1 text-sm text-ink-2">
          {global
            ? `${total} actividades · ${d.running.length} en ejecución · ${d.reviewQueue.length} esperando revisión`
            : `${total} actividades asignadas · ${d.running.length} en ejecución`}
        </p>
      </div>

      {/* Esferas por fase */}
      <section aria-label="Actividades por fase" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {PHASES.map((ph) => (
          <div key={ph} className="plate relative flex items-center gap-4 p-5">
            <DialRing value={totals[ph]} total={total || 1} color={PHASE_COLOR[ph]} size={64} label={`${totals[ph]} en ${PHASE_LABEL[ph]}`} />
            <div>
              <div className="engraved">{PHASE_LABEL[ph]}</div>
              <div className="font-mono text-2xl">{totals[ph]}</div>
              <div className="text-xs text-ink-3">{total ? Math.round((totals[ph] / total) * 100) : 0}% del total</div>
            </div>
          </div>
        ))}
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        {/* Columna principal */}
        <div className="min-w-0 space-y-6 xl:col-span-2">
          {global ? (
            <Panel title="Esperando revisión" count={d.reviewQueue.length} hint="Ordenadas por tiempo de espera">
              {d.reviewQueue.length === 0 ? (
                <Empty>No hay actividades pendientes de revisión.</Empty>
              ) : (
                <ul className="divide-y divide-line-soft">
                  {d.reviewQueue.map((a) => (
                    <ActivityRow key={a.id} a={a} right={a.submittedAt ? <span className="text-xs text-gold">espera <Elapsed since={a.submittedAt} /></span> : null} />
                  ))}
                </ul>
              )}
            </Panel>
          ) : (
            <Panel title="Mis actividades abiertas" count={d.mine.length}>
              {d.mine.length === 0 ? (
                <Empty>No tienes actividades abiertas.</Empty>
              ) : (
                <ul className="divide-y divide-line-soft">
                  {d.mine.map((a) => (
                    <ActivityRow key={a.id} a={a} right={<span className="text-xs" style={{ color: PHASE_COLOR[a.phase] }}>{a.columnName}</span>} />
                  ))}
                </ul>
              )}
            </Panel>
          )}

          <Panel title={global ? "Trabajando ahora" : "Mis ejecuciones en curso"} count={d.running.length} live>
            <RunningList runs={d.running} />
          </Panel>

          {/* Alertas */}
          <section aria-label="Alertas" className={`grid gap-4 ${global ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3"}`}>
            <AlertCard title="Devueltas para corregir" tone="var(--ruby)" items={d.returned} extra={(a) => `↺${a.rejectCount}`} />
            <AlertCard title="Vencidas" tone="var(--warn)" items={d.overdue} extra={(a) => (a.dueAt ? new Date(a.dueAt).toLocaleDateString("es", { day: "2-digit", month: "short" }) : "")} />
            <AlertCard title={`Sin cambios > ${d.stuckHours} h`} tone="var(--steel)" items={d.stuck} extra={(a) => <Elapsed since={a.updatedAt} />} />
            {global && <AlertCard title="Sin asignar" tone="var(--gold)" items={d.unassigned} extra={(a) => PHASE_LABEL[a.phase]} />}
          </section>
          {alerts === 0 && <p className="-mt-3 text-center text-xs text-ink-3">Sin alertas: todo el movimiento marcha a tiempo.</p>}
        </div>

        {/* Columna lateral */}
        <div className="min-w-0 space-y-6">
          <Panel title="Actividad reciente" live>
            <ActivityFeed
              initial={d.recentEvents.items}
              initialCursor={d.recentEvents.nextCursor}
              projects={list.map((p) => ({ id: p.id, key: p.key, name: p.name }))}
            />
          </Panel>

          <Panel title="Proyectos" action={<Link href="/projects" className="text-xs text-lume hover:underline">Ver todos →</Link>}>
            {list.length === 0 ? (
              <EmptyState title="Sin proyectos todavía" />
            ) : (
              <ul className="space-y-3">
                {list.slice(0, 6).map((p) => {
                  const n = PHASES.reduce((s, ph) => s + p.byPhase[ph], 0);
                  return (
                    <li key={p.id}>
                      <Link href={`/projects/${p.id}`} className="block rounded-lg px-2 py-2 hover:bg-lume-soft">
                        <div className="mb-1.5 flex items-center justify-between text-sm">
                          <span>
                            <span className="mr-2 font-mono text-xs text-gold">{p.key}</span>
                            {p.name}
                          </span>
                          <span className="font-mono text-xs text-ink-3">
                            {p.byPhase.FIN}/{n}
                          </span>
                        </div>
                        <div className="flex h-1.5 overflow-hidden rounded-full bg-line-soft" aria-hidden>
                          {n > 0 && PHASES.map((ph) => <span key={ph} style={{ width: `${(p.byPhase[ph] / n) * 100}%`, background: PHASE_COLOR[ph] }} />)}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Panel({
  title,
  count,
  hint,
  live,
  action,
  children,
}: {
  title: string;
  count?: number;
  hint?: string;
  live?: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="plate p-5">
      <h2 className="mb-4 flex items-center gap-2">
        <span className="font-medium">{title}</span>
        {count != null && <span className="font-mono text-xs text-ink-3">{count}</span>}
        {live && <span className="h-1.5 w-1.5 rounded-full bg-lume" style={{ animation: "lume-pulse 2s ease-in-out infinite" }} title="Se actualiza en vivo" />}
        {hint && <span className="ml-auto text-xs text-ink-3">{hint}</span>}
        {action && <span className="ml-auto">{action}</span>}
      </h2>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="py-6 text-center text-sm text-ink-3">{children}</p>;

function ActivityRow({ a, right }: { a: Row; right?: React.ReactNode }) {
  return (
    <li>
      <Link href={`/projects/${a.projectId}?a=${a.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-lume-soft">
        <PriorityJewel priority={a.priority} />
        <span className="font-mono text-xs text-ink-3">
          {a.projectKey}-{a.number}
        </span>
        <span className="flex-1 truncate text-sm">{a.title}</span>
        {a.rejectCount > 0 && <span className="font-mono text-xs text-ruby">↺{a.rejectCount}</span>}
        {right}
      </Link>
    </li>
  );
}

function AlertCard({ title, tone, items, extra }: { title: string; tone: string; items: Row[]; extra: (a: Row) => React.ReactNode }) {
  return (
    <div className="plate overflow-hidden p-4" style={{ borderTop: `3px solid ${tone}` }}>
      <p className="mb-2 flex items-center justify-between text-sm font-medium">
        {title}
        <span className="font-mono text-lg" style={{ color: items.length ? tone : "var(--ink-3)" }}>
          {items.length}
        </span>
      </p>
      <ul className="space-y-1">
        {items.slice(0, 4).map((a) => (
          <li key={a.id}>
            <Link href={`/projects/${a.projectId}?a=${a.id}`} className="flex items-center gap-2 rounded px-1 py-0.5 text-xs hover:bg-lume-soft">
              <span className="font-mono text-ink-3">
                {a.projectKey}-{a.number}
              </span>
              <span className="flex-1 truncate">{a.title}</span>
              <span className="shrink-0 font-mono text-ink-3">{extra(a)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
