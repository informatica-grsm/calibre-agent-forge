"use client";

import { useState } from "react";
import { Gear, PHASE_COLOR, PriorityJewel, RUN_KIND_LABEL } from "@/components/ui";
import { PHASES } from "@/db/schema";
import type { BoardActivity, BoardColumn } from "./board";

type Row = { a: BoardActivity; column: BoardColumn };
type SortKey = "ref" | "priority" | "phase" | "due" | "updated";

const SORTS: Record<SortKey, (x: Row, y: Row) => number> = {
  ref: (x, y) => x.a.number - y.a.number,
  priority: (x, y) => x.a.priority.localeCompare(y.a.priority) || x.a.number - y.a.number,
  phase: (x, y) => PHASES.indexOf(x.column.phase) - PHASES.indexOf(y.column.phase) || x.a.priority.localeCompare(y.a.priority),
  due: (x, y) => (x.a.dueAt ?? "9999").localeCompare(y.a.dueAt ?? "9999"),
  updated: (x, y) => y.a.updatedAt.localeCompare(x.a.updatedAt),
};

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("es", { day: "2-digit", month: "short" }) : "—");

/** Vista de lista: tabla densa, ordenable, misma fuente de datos y filtros que el tablero. */
export function ListView({ rows, projectKey, onOpen }: { rows: Row[]; projectKey: string; onOpen: (id: string) => void }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "phase", dir: 1 });
  const sorted = [...rows].sort((x, y) => SORTS[sort.key](x, y) * sort.dir);
  const th = (key: SortKey | null, label: string, right = false) => (
    <th scope="col" aria-sort={key && sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className={`px-3 py-2 font-normal ${right ? "text-right" : ""}`}>
      {key ? (
        <button type="button" className="engraved !text-[.6rem] hover:text-ink" onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : 1 }))}>
          {label}
          {sort.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
        </button>
      ) : (
        <span className="engraved !text-[.6rem]">{label}</span>
      )}
    </th>
  );

  return (
    <div className="plate mt-4 overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">Actividades del proyecto, {rows.length} visibles</caption>
        <thead>
          <tr className="border-b border-line-soft text-left">
            {th("ref", "Ref.")}
            {th(null, "Título")}
            {th("phase", "Columna")}
            {th("priority", "Prioridad")}
            {th(null, "Asignados")}
            {th(null, "En ejecución")}
            {th(null, "Evid.", true)}
            {th(null, "Devol.", true)}
            {th("due", "Vence", true)}
            {th("updated", "Actualizada", true)}
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 && (
            <tr>
              <td colSpan={10} className="py-10 text-center text-ink-3">
                Ninguna actividad coincide con el filtro.
              </td>
            </tr>
          )}
          {sorted.map(({ a, column }) => {
            const overdue = a.dueAt && column.phase !== "FIN" && new Date(a.dueAt) < new Date();
            return (
              <tr
                key={a.id}
                tabIndex={0}
                onClick={() => onOpen(a.id)}
                onKeyDown={(e) => e.key === "Enter" && onOpen(a.id)}
                className="cursor-pointer border-b border-line-soft last:border-0 hover:bg-lume-soft/60 focus-visible:bg-lume-soft"
                aria-label={`${projectKey}-${a.number}: ${a.title}`}
              >
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-ink-3">
                  {projectKey}-{a.number}
                </td>
                <td className="max-w-[28rem] px-3 py-2">
                  <span className="line-clamp-1">{a.title}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  <span className="inline-flex items-center gap-1.5 text-xs">
                    <span className="h-2 w-2 rounded-full" style={{ background: PHASE_COLOR[column.phase] }} aria-hidden />
                    {column.name}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <PriorityJewel priority={a.priority} />
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-ink-2">{a.assignees.map((x) => x.name).join(", ") || "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-xs">
                  {a.running ? (
                    <span className="inline-flex items-center gap-1 text-lume">
                      <Gear size={12} className="anim-spin-slow" />
                      {a.running.kind !== "work" && <span className="opacity-80">{RUN_KIND_LABEL[a.running.kind]}</span>}
                      {a.running.agentName ?? "humano"}
                      {a.running.progress != null && <span className="text-ink-3"> · {a.running.progress}%</span>}
                    </span>
                  ) : (
                    <span className="text-ink-3">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right font-mono text-xs">{a.evidenceCount ?? 0}</td>
                <td className={`px-3 py-2 text-right font-mono text-xs ${a.rejectCount ? "text-ruby" : "text-ink-3"}`}>{a.rejectCount}</td>
                <td className={`whitespace-nowrap px-3 py-2 text-right font-mono text-xs ${overdue ? "text-warn" : ""}`}>
                  {overdue && <span className="sr-only">Vencida: </span>}
                  {fmt(a.dueAt)}
                  {overdue && " ⚠"}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-xs text-ink-3" suppressHydrationWarning>
                  {fmt(a.updatedAt)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
