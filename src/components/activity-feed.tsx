"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { activityFeedAction } from "@/app/actions";
import type { LiveEvent } from "@/core/realtime";
import { describeEvent, useLive } from "./live";

type Kind = "" | "moves" | "reviews" | "comments" | "evidence" | "edits" | "progress";
type Filters = { q: string; projectId: string; kind: Kind; via: "" | "web" | "mcp" | "system" };

const KINDS: [Kind, string][] = [
  ["", "Todo"],
  ["moves", "Movimientos"],
  ["reviews", "Revisiones"],
  ["comments", "Comentarios"],
  ["evidence", "Evidencias"],
  ["edits", "Ediciones"],
  ["progress", "Progreso"],
];
const DOT: Record<string, string> = { INICIO: "steel", PROCESO: "lume", REVISION: "gold", FIN: "ok" };
const EMPTY: Filters = { q: "", projectId: "", kind: "", via: "" };

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Hoy";
  if (d.toDateString() === y.toDateString()) return "Ayer";
  return d.toLocaleDateString("es", { weekday: "short", day: "2-digit", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

/**
 * Actividad reciente del panel: búsqueda (ref «WEB-12», título, persona o agente), filtros
 * por proyecto, tipo y origen, paginación por cursor («Cargar más») y eventos en vivo.
 */
export function ActivityFeed({
  initial,
  initialCursor,
  projects,
}: {
  initial: LiveEvent[];
  initialCursor: string | null;
  projects: { id: string; key: string; name: string }[];
}) {
  const { recent } = useLive();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [items, setItems] = useState(initial);
  const [cursor, setCursor] = useState(initialCursor);
  const [loading, startLoading] = useTransition();
  const [error, setError] = useState(false);
  // Marca del último evento ya cargado: lo que llegue en vivo después es «nuevo».
  const [seenAt, setSeenAt] = useState(initial[0]?.createdAt ?? "");
  const reqId = useRef(0);
  const filtered = filters.q !== "" || filters.projectId !== "" || filters.kind !== "" || filters.via !== "";

  const fetchPage = (f: Filters, after: string | null) => {
    const id = ++reqId.current;
    startLoading(async () => {
      const r = await activityFeedAction({
        q: f.q.trim() || undefined,
        projectId: f.projectId || undefined,
        kind: f.kind || undefined,
        via: f.via || undefined,
        cursor: after ?? undefined,
      });
      if (id !== reqId.current) return; // respuesta de una búsqueda ya superada
      setError(false);
      setItems((prev) => (after ? [...prev, ...r.items.filter((x) => !prev.some((p) => p.id === x.id))] : r.items));
      setCursor(r.nextCursor);
      if (!after) setSeenAt(new Date().toISOString());
    });
  };

  // Al cambiar los filtros, primera página (con espera breve mientras se escribe)
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => fetchPage(filters, null), filters.q ? 250 : 0);
    return () => clearTimeout(t);
  }, [filters]);

  // En vivo: sin filtros, los eventos nuevos entran arriba; con filtros, se avisa para no mover la lista.
  const fresh = recent.filter((e) => e.activityId && !items.some((i) => i.id === e.id) && e.createdAt > seenAt);
  const shown = filtered ? items : [...fresh, ...items];
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((f) => ({ ...f, [k]: v }));

  const rows = shown.map((ev, i) => ({ ev, day: dayLabel(ev.createdAt), header: i === 0 || dayLabel(shown[i - 1].createdAt) !== dayLabel(ev.createdAt) }));
  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <label className="block">
          <span className="sr-only">Buscar en la actividad</span>
          <input
            type="search"
            value={filters.q}
            onChange={(e) => set("q", e.target.value)}
            placeholder="Buscar WEB-12, título, persona o agente…"
            className="field w-full text-sm"
          />
        </label>
        <div className="flex gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Proyecto</span>
            <select value={filters.projectId} onChange={(e) => set("projectId", e.target.value)} className="field w-full py-1 text-xs">
              <option value="">Todos los proyectos</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.key} · {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Origen</span>
            <select value={filters.via} onChange={(e) => set("via", e.target.value as Filters["via"])} className="field py-1 text-xs">
              <option value="">Web y MCP</option>
              <option value="web">Solo web</option>
              <option value="mcp">Solo MCP</option>
              <option value="system">Sistema</option>
            </select>
          </label>
        </div>
        <div role="group" aria-label="Tipo de evento" className="flex flex-wrap gap-1">
          {KINDS.map(([k, label]) => (
            <button
              key={k || "all"}
              type="button"
              aria-pressed={filters.kind === k}
              onClick={() => set("kind", k)}
              className={`rounded-full border px-2 py-0.5 text-[.7rem] ${filters.kind === k ? "border-lume bg-lume-soft text-ink" : "border-line text-ink-3 hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
          {filtered && (
            <button type="button" onClick={() => setFilters(EMPTY)} className="ml-auto text-[.7rem] text-lume hover:underline">
              Limpiar
            </button>
          )}
        </div>
      </div>

      {filtered && fresh.length > 0 && (
        <button type="button" onClick={() => fetchPage(filters, null)} className="w-full rounded-lg border border-lume/40 bg-lume-soft py-1 text-xs text-ink">
          {fresh.length} {fresh.length === 1 ? "evento nuevo" : "eventos nuevos"} · actualizar
        </button>
      )}

      <div className="max-h-[28rem] overflow-y-auto pr-1" aria-busy={loading}>
        <ol className={`space-y-2.5 transition-opacity ${loading && !cursor ? "opacity-60" : ""}`}>
          {shown.length === 0 && !loading && (
            <li className="py-6 text-center text-sm text-ink-3">{filtered ? "Ningún evento coincide con la búsqueda." : "Sin actividad reciente."}</li>
          )}
          {rows.map(({ ev, day, header }) => {
            return (
              <li key={ev.id}>
                {header && (
                  <p className="engraved sticky top-0 z-[1] -mx-1 mb-1.5 bg-plate px-1 py-0.5 !text-[.6rem]" suppressHydrationWarning>
                    {day}
                  </p>
                )}
                <Link href={`/projects/${ev.projectId}?a=${ev.activityId}`} className="-mx-1 flex gap-2.5 rounded-md px-1 py-0.5 text-sm hover:bg-lume-soft/60">
                  <span
                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: ev.toPhase ? `var(--${DOT[ev.toPhase] ?? "ink-3"})` : "var(--ink-3)" }}
                    aria-hidden
                  />
                  <span className="min-w-0">
                    <span className="block leading-snug">{describeEvent(ev)}</span>
                    <span className="block truncate text-xs text-ink-3" suppressHydrationWarning>
                      {new Date(ev.createdAt).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}
                      {ev.via === "mcp" ? " · MCP" : ev.via === "system" ? " · sistema" : ""}
                      {ev.title ? ` · ${ev.title}` : ""}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>

        {error && <p className="py-2 text-center text-xs text-ruby">No se pudo cargar. Inténtalo de nuevo.</p>}
        {cursor && (
          <button type="button" onClick={() => fetchPage(filters, cursor)} disabled={loading} className="btn btn-ghost mt-3 w-full justify-center text-xs">
            {loading ? "Cargando…" : "Cargar más"}
          </button>
        )}
        {!cursor && shown.length > 0 && <p className="mt-3 text-center text-[.7rem] text-ink-3">No hay más eventos.</p>}
      </div>
      <p role="status" className="sr-only">
        {loading ? "Cargando eventos" : `${shown.length} eventos mostrados`}
      </p>
    </div>
  );
}
