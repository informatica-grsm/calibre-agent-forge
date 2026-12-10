"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ProjectOverview } from "@/core/board";
import { PHASES } from "@/db/schema";
import { DialRing, Gear, PHASE_COLOR, PHASE_LABEL, Screws } from "@/components/ui";

const PAGE_SIZE = 12;

type Filter = "all" | "mine" | "running" | "review" | "alerts" | "empty";
type Sort = "recent" | "name" | "size" | "progress";

const FILTERS: [Filter, string][] = [
  ["all", "Todos"],
  ["mine", "Donde participo"],
  ["running", "Con agentes trabajando"],
  ["review", "Esperando revisión"],
  ["alerts", "Con alertas"],
  ["empty", "Sin actividades"],
];

const total = (p: ProjectOverview) => PHASES.reduce((s, ph) => s + p.byPhase[ph], 0);
const progress = (p: ProjectOverview) => (total(p) ? p.byPhase.FIN / total(p) : 0);
const initials = (n: string) => n.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

function ago(iso: string | null) {
  if (!iso) return "sin movimiento";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "ahora";
  if (m < 60) return `hace ${m} min`;
  if (m < 1440) return `hace ${Math.round(m / 60)} h`;
  const d = Math.round(m / 1440);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

export function ProjectsExplorer({ projects, createCard }: { projects: ProjectOverview[]; createCard?: React.ReactNode }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [page, setPage] = useState(1);

  const counts = useMemo(
    () => ({
      all: projects.length,
      mine: projects.filter((p) => p.involved).length,
      running: projects.filter((p) => p.running > 0).length,
      review: projects.filter((p) => p.byPhase.REVISION > 0).length,
      alerts: projects.filter((p) => p.overdue + p.returned > 0).length,
      empty: projects.filter((p) => total(p) === 0).length,
    }),
    [projects],
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const match = (p: ProjectOverview) =>
      !needle || [p.key, p.name, p.description ?? "", p.ownerName, ...p.members.map((m) => m.name)].join(" ").toLowerCase().includes(needle);
    const pass: Record<Filter, (p: ProjectOverview) => boolean> = {
      all: () => true,
      mine: (p) => p.involved,
      running: (p) => p.running > 0,
      review: (p) => p.byPhase.REVISION > 0,
      alerts: (p) => p.overdue + p.returned > 0,
      empty: (p) => total(p) === 0,
    };
    const order: Record<Sort, (a: ProjectOverview, b: ProjectOverview) => number> = {
      recent: (a, b) => (b.lastAt ?? b.createdAt).localeCompare(a.lastAt ?? a.createdAt),
      name: (a, b) => a.name.localeCompare(b.name, "es"),
      size: (a, b) => total(b) - total(a),
      progress: (a, b) => progress(b) - progress(a),
    };
    return projects.filter((p) => match(p) && pass[filter](p)).sort(order[sort]);
  }, [projects, q, filter, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const slice = shown.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const update = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  // Resumen global
  const acts = projects.reduce((s, p) => s + total(p), 0);
  const done = projects.reduce((s, p) => s + p.byPhase.FIN, 0);
  const running = projects.reduce((s, p) => s + p.running, 0);
  const review = projects.reduce((s, p) => s + p.byPhase.REVISION, 0);
  const alerts = projects.reduce((s, p) => s + p.overdue + p.returned, 0);

  return (
    <div className="space-y-6">
      {/* Franja de resumen */}
      <dl className="plate grid grid-cols-2 divide-line-soft overflow-hidden sm:grid-cols-3 lg:grid-cols-5 lg:divide-x">
        {(
          [
            ["Proyectos", projects.length, null, "var(--steel)"],
            ["Actividades", acts, null, "var(--ink-3)"],
            ["Agentes trabajando", running, null, "var(--lume)"],
            ["En revisión", review, null, "var(--gold)"],
            ["Avance global", done, acts, "var(--ok)"],
          ] as const
        ).map(([label, v, of, color]) => (
          <div key={label} className="flex items-center gap-3 p-4 last:col-span-2 sm:last:col-span-1">
            {of !== null ? (
              <DialRing value={v} total={Math.max(1, of)} color={color} size={42} />
            ) : (
              <span className="h-8 w-1 rounded-full" style={{ background: color }} aria-hidden />
            )}
            <div>
              <dd className="font-mono text-2xl leading-none">{of !== null ? `${Math.round((v / Math.max(1, of)) * 100)}%` : v}</dd>
              <dt className="engraved mt-1.5 !text-[.6rem]">{label}</dt>
            </div>
          </div>
        ))}
      </dl>
      {alerts > 0 && (
        <p className="-mt-3 text-xs text-warn">
          ⚠ {alerts} {alerts === 1 ? "actividad vencida o devuelta" : "actividades vencidas o devueltas"} en curso.{" "}
          <button type="button" className="underline" onClick={() => update(setFilter)("alerts")}>
            Ver proyectos afectados
          </button>
        </p>
      )}

      {/* Barra de herramientas */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative w-full min-w-0 sm:w-auto sm:max-w-sm sm:flex-1">
            <span className="sr-only">Buscar proyectos</span>
            <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" width="15" height="15" viewBox="0 0 24 24" aria-hidden>
              <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="m20 20-3.5-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <input type="search" value={q} onChange={(e) => update(setQ)(e.target.value)} placeholder="Buscar por clave, nombre o persona…" className="field w-full pl-9" />
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <span className="hidden sm:inline">Ordenar</span>
            <select value={sort} onChange={(e) => update(setSort)(e.target.value as Sort)} className="field py-1.5 text-sm" aria-label="Ordenar proyectos">
              <option value="recent">Actividad reciente</option>
              <option value="name">Nombre</option>
              <option value="size">Más actividades</option>
              <option value="progress">Más avanzados</option>
            </select>
          </label>
          <p className="ml-auto text-xs text-ink-3" role="status">
            {shown.length === projects.length ? `${projects.length} ${projects.length === 1 ? "proyecto" : "proyectos"}` : `${shown.length} de ${projects.length}`}
          </p>
        </div>
        <div role="group" aria-label="Filtrar proyectos" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {FILTERS.map(([f, label]) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => update(setFilter)(f)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${filter === f ? "border-lume bg-lume-soft text-ink" : "border-line text-ink-2 hover:text-ink"}`}
            >
              {label}
              <span className="font-mono text-[.65rem] text-ink-3">{counts[f]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tarjetas */}
      {slice.length === 0 ? (
        <div className="plate grid place-items-center gap-3 py-14 text-center">
          <Gear size={36} className="text-ink-3" />
          <p className="font-medium">Ningún proyecto coincide</p>
          <button
            type="button"
            className="text-sm text-lume hover:underline"
            onClick={() => {
              setQ("");
              setFilter("all");
            }}
          >
            Quitar filtros
          </button>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {slice.map((p) => (
            <li key={p.id}>
              <ProjectCard p={p} />
            </li>
          ))}
          {createCard && current === pages && !q && filter === "all" && <li>{createCard}</li>}
        </ul>
      )}

      {/* Paginación: solo cuando no caben en una página */}
      {pages > 1 && (
        <nav aria-label="Páginas de proyectos" className="flex flex-wrap items-center justify-center gap-1.5">
          <button type="button" className="btn h-9 text-sm" disabled={current === 1} onClick={() => setPage(current - 1)}>
            ‹ Anterior
          </button>
          {Array.from({ length: pages }, (_, i) => i + 1)
            .filter((n) => n === 1 || n === pages || Math.abs(n - current) <= 1)
            .map((n, i, arr) => (
              <span key={n} className="flex items-center gap-1.5">
                {i > 0 && n - arr[i - 1] > 1 && <span className="text-ink-3">…</span>}
                <button
                  type="button"
                  aria-current={n === current ? "page" : undefined}
                  onClick={() => setPage(n)}
                  className={`h-9 min-w-9 rounded-lg border px-2 font-mono text-sm ${n === current ? "border-gold bg-plate text-ink shadow-sm" : "border-line text-ink-2 hover:text-ink"}`}
                >
                  {n}
                </button>
              </span>
            ))}
          <button type="button" className="btn h-9 text-sm" disabled={current === pages} onClick={() => setPage(current + 1)}>
            Siguiente ›
          </button>
        </nav>
      )}
    </div>
  );
}

function ProjectCard({ p }: { p: ProjectOverview }) {
  const n = total(p);
  const pct = Math.round(progress(p) * 100);
  const max = Math.max(1, ...p.pulse);
  const people = [{ id: "owner", name: p.ownerName }, ...p.members.filter((m) => m.name !== p.ownerName)];
  const status = p.overdue + p.returned > 0 ? { c: "var(--ruby)", t: "Con alertas" } : p.running > 0 ? { c: "var(--lume)", t: "En marcha" } : n === 0 ? { c: "var(--ink-3)", t: "Sin actividades" } : { c: "var(--steel)", t: "En reposo" };

  return (
    <Link href={`/projects/${p.id}`} className="plate group relative flex h-full flex-col p-5 pt-6 transition-all hover:-translate-y-0.5 hover:shadow-lift">
      <Screws />
      <div className="mb-1 flex items-center gap-2">
        <span className="font-mono text-xs tracking-widest text-gold">{p.key}</span>
        <span className="flex items-center gap-1 text-[.65rem] text-ink-3">
          <span className="h-1.5 w-1.5 rotate-45" style={{ background: status.c }} aria-hidden />
          {status.t}
        </span>
        <span className="engraved ml-auto">{n} act.</span>
      </div>
      <h2 className="text-lg font-medium group-hover:underline">{p.name}</h2>
      <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-sm text-ink-2">{p.description || "Sin descripción"}</p>

      {/* Avance por fase: barra segmentada */}
      <div className="mt-4">
        <div className="flex items-baseline justify-between text-xs">
          <span className="engraved !text-[.6rem]">Avance</span>
          <span className="font-mono">{pct}%</span>
        </div>
        <div className="mt-1.5 flex h-2 gap-[2px] overflow-hidden rounded-full bg-line-soft" role="img" aria-label={PHASES.map((ph) => `${PHASE_LABEL[ph]} ${p.byPhase[ph]}`).join(", ")}>
          {n > 0 &&
            PHASES.map((ph) =>
              p.byPhase[ph] ? <span key={ph} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.byPhase[ph] / n) * 100}%`, background: PHASE_COLOR[ph] }} /> : null,
            )}
        </div>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {PHASES.map((ph) => (
            <div key={ph} className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: PHASE_COLOR[ph] }} aria-hidden />
              <span className="font-mono text-sm">{p.byPhase[ph]}</span>
              <span className="engraved truncate !text-[.55rem]">{PHASE_LABEL[ph]}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Pulso: eventos por día, últimos 14 días */}
      <div className="mt-4 flex items-end gap-3">
        <div className="flex h-7 flex-1 items-end gap-[3px]" role="img" aria-label={`Actividad de los últimos 14 días: ${p.pulse.reduce((a, b) => a + b, 0)} eventos`}>
          {p.pulse.map((v, i) => (
            <span
              key={i}
              title={`${v} ${v === 1 ? "evento" : "eventos"} · ${i === 13 ? "hoy" : `hace ${13 - i} d`}`}
              className="flex-1 rounded-t-[2px]"
              style={{ height: v ? `${Math.max(14, (v / max) * 100)}%` : "2px", background: v ? "var(--lume)" : "var(--line)", opacity: v ? 0.35 + 0.65 * (v / max) : 1 }}
            />
          ))}
        </div>
        <span className="engraved shrink-0 !text-[.55rem]">14 d</span>
      </div>

      {/* Pie: personas, señales y última actividad */}
      <div className="mt-4 flex items-center gap-3 border-t border-line-soft pt-3">
        <div className="flex -space-x-2" title={people.map((x) => x.name).join(", ")}>
          {people.slice(0, 4).map((m, i) => (
            <span key={m.id} className={`grid h-7 w-7 place-items-center rounded-full border-2 border-plate font-mono text-[.6rem] ${i === 0 ? "bg-gold-soft text-ink" : "bg-plate-2 text-ink-2"}`}>
              {initials(m.name)}
            </span>
          ))}
          {people.length > 4 && <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-plate bg-plate-2 font-mono text-[.6rem] text-ink-3">+{people.length - 4}</span>}
        </div>
        <div className="flex flex-wrap gap-2 text-[.7rem]">
          {p.running > 0 && (
            <span className="flex items-center gap-1 text-lume" title="Actividades en ejecución">
              <Gear size={12} className="anim-spin-slow" />
              {p.running}
            </span>
          )}
          {p.overdue > 0 && <span className="text-warn" title="Vencidas">⚠ {p.overdue}</span>}
          {p.returned > 0 && <span className="text-ruby" title="Devueltas para corregir">↺ {p.returned}</span>}
        </div>
        <span className="ml-auto text-[.7rem] text-ink-3" suppressHydrationWarning>
          {ago(p.lastAt)}
        </span>
      </div>
    </Link>
  );
}
