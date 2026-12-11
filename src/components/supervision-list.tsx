"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { SupervisionRow, SupervisionState } from "@/core/dashboard";
import { Elapsed } from "./elapsed";
import { Gear, ROLE_LABEL } from "./ui";

const STATE_META: Record<SupervisionState, { label: string; color: string }> = {
  trabajando: { label: "Trabajando", color: "var(--lume)" },
  vencida: { label: "Señal vencida", color: "var(--warn)" },
  revision: { label: "En revisión", color: "var(--gold)" },
  pendiente: { label: "Pendiente", color: "var(--steel)" },
  completado: { label: "Completado", color: "var(--ok)" },
  "sin-actividad": { label: "Sin actividad", color: "var(--ink-3)" },
};
const STATE_ORDER = Object.keys(STATE_META) as SupervisionState[];

/**
 * Lista de supervisión: contadores por estado, búsqueda y filtros por proyecto
 * y estado sobre las filas que entrega el servidor. El layout ya refresca con
 * el flujo en vivo, así que las filas se actualizan sin recargar la página y
 * los filtros locales se conservan entre refrescos.
 */
export function SupervisionList({ rows, projects }: { rows: SupervisionRow[]; projects: { id: string; key: string; name: string }[] }) {
  const [query, setQuery] = useState("");
  const [projectId, setProjectId] = useState("");
  const [state, setState] = useState<SupervisionState | "">("");

  const counts = useMemo(() => {
    const c = Object.fromEntries(STATE_ORDER.map((s) => [s, 0])) as Record<SupervisionState, number>;
    for (const r of rows) c[r.state] += 1;
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (state && r.state !== state) return false;
      if (projectId && r.activity?.projectId !== projectId) return false;
      if (!q) return true;
      const haystack = [r.name, r.detail, r.note ?? "", r.activity ? `${r.activity.projectKey}-${r.activity.number}` : "", r.activity?.title ?? ""]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, query, projectId, state]);

  return (
    <div className="space-y-4">
      <section aria-label="Resumen por estado" className="grid grid-cols-3 gap-3 lg:grid-cols-6">
        {STATE_ORDER.map((s) => (
          <div key={s} className="plate p-3 text-center">
            <div className="engraved !text-[.6rem]">{STATE_META[s].label}</div>
            <div className="mt-1 font-mono text-2xl" style={{ color: counts[s] ? STATE_META[s].color : "var(--ink-3)" }}>
              {counts[s]}
            </div>
          </div>
        ))}
      </section>

      <form className="plate flex flex-wrap items-center gap-3 p-4" onSubmit={(e) => e.preventDefault()}>
        <label className="min-w-[200px] flex-1">
          <span className="sr-only">Buscar por agente, persona o actividad</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar agente, persona o actividad…"
            className="field h-9 w-full"
          />
        </label>
        <label>
          <span className="sr-only">Filtrar por proyecto</span>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="field h-9 py-1">
            <option value="">Todos los proyectos</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.key} · {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Filtrar por estado</span>
          <select value={state} onChange={(e) => setState(e.target.value as SupervisionState | "")} className="field h-9 py-1">
            <option value="">Todos los estados</option>
            {STATE_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATE_META[s].label}
              </option>
            ))}
          </select>
        </label>
      </form>

      <section className="plate overflow-hidden" aria-label="Agentes y personas">
        {rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-3">Todavía no hay agentes ni personas en este espacio.</p>
        ) : filtered.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-3">Ningún agente o persona coincide con esos filtros.</p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {filtered.map((r) => {
              const meta = STATE_META[r.state];
              return (
                <li key={`${r.kind}:${r.executorId}`} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    {r.kind === "agent" ? (
                      <Gear size={18} className={`shrink-0 ${r.state === "trabajando" ? "anim-spin-slow text-lume" : "text-ink-3"}`} />
                    ) : (
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: meta.color }} aria-hidden />
                    )}
                    <span className="font-medium">{r.name}</span>
                    <span className="text-xs text-ink-3">
                      {r.kind === "agent" ? `Agente · ${r.detail}` : (ROLE_LABEL as Record<string, string>)[r.detail] ?? r.detail}
                    </span>
                    <span className="ml-auto flex items-center gap-1.5 text-xs font-medium" style={{ color: meta.color }}>
                      {r.state === "trabajando" && (
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: meta.color, animation: "lume-pulse 2s ease-in-out infinite" }} aria-hidden />
                      )}
                      {meta.label}
                    </span>
                  </div>

                  <div className="mt-1.5 min-w-0">
                    {r.activity ? (
                      <Link href={`/projects/${r.activity.projectId}?a=${r.activity.id}`} className="group flex items-baseline gap-2 text-sm">
                        <span className="shrink-0 font-mono text-xs text-gold">
                          {r.activity.projectKey}-{r.activity.number}
                        </span>
                        <span className="min-w-0 flex-1 truncate group-hover:underline">{r.activity.title}</span>
                      </Link>
                    ) : (
                      <p className="text-sm text-ink-3">Sin actividad asignada ni en ejecución.</p>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
                    {r.progress != null && (
                      <span className="flex items-center gap-1.5">
                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-line-soft" aria-hidden>
                          <span className="block h-full rounded-full bg-lume" style={{ width: `${r.progress}%` }} />
                        </span>
                        {r.progress}%
                      </span>
                    )}
                    {r.note && <span className="max-w-full truncate">{r.note}</span>}
                    {r.model && <span className="font-mono">{r.model}</span>}
                    <span className="ml-auto shrink-0">
                      {r.updatedAt ? (
                        <>
                          hace <Elapsed since={r.updatedAt} />
                        </>
                      ) : (
                        "sin señales"
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
