"use client";

import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { sortActivitiesByColumnWait, type ColumnWaitSort } from "@/core/board-wait-sort";
import { can, canChangePhase, canReorder, resolveTransition, type Actor } from "@/core/permissions";
import type { Phase, Priority } from "@/db/schema";
import { deleteActivityAction, getTransitionContextAction, reorderActivityAction } from "@/app/actions";
import { Modal } from "@/components/modal";
import { TransitionDialog, type PendingTransition } from "@/components/transition-dialog";
import { usePauseLive } from "@/components/live";
import { DialRing, Gear, PHASE_COLOR, PHASE_LABEL, PriorityJewel, RUN_KIND_BY, RUN_KIND_LABEL, type RunKindName } from "@/components/ui";
import { ActivityDialog } from "./activity-dialog";
import { CardActionMenu, type CardMenuAnchor } from "./card-action-menu";
import { AddColumnButton, ColumnMenu } from "./column-controls";
import { ListView } from "./list-view";
import { Elapsed, useNow } from "@/components/elapsed";

export type BoardColumn = { id: string; name: string; phase: Phase; wipLimit: number | null; isDefault: boolean };
export type BoardActivity = {
  id: string;
  number: number;
  title: string;
  description: string;
  acceptanceCriteria: string;
  priority: Priority;
  columnId: string;
  position: number;
  parentId: string | null;
  assignees: { id: string; name: string }[];
  running?: { kind: RunKindName; agentName: string | null; startedAt: string; progress: number | null; progressNote: string | null; heartbeatAt: string | null } | null;
  evidenceCount?: number;
  dueAt: string | null;
  rejectCount: number;
  columnEnteredAt: string;
  updatedAt: string;
};
type Perms = { createActivity: boolean; editActivity: boolean; configureColumns: boolean };
type Items = Record<string, string[]>;

function group(columns: BoardColumn[], acts: BoardActivity[]): Items {
  const g: Items = Object.fromEntries(columns.map((c) => [c.id, []]));
  for (const a of [...acts].sort((x, y) => x.position - y.position || x.number - y.number)) g[a.columnId]?.push(a.id);
  return g;
}

/* ───────── Filtros de texto: «phase:revision agent:codex priority:p0 @ana is:mine texto libre» ───────── */

const PHASE_ALIAS: Record<string, Phase> = {
  inicio: "INICIO", todo: "INICIO", backlog: "INICIO",
  proceso: "PROCESO", progress: "PROCESO", doing: "PROCESO",
  revision: "REVISION", "revisión": "REVISION", review: "REVISION",
  fin: "FIN", done: "FIN", terminado: "FIN",
};
const PRIORITY_ALIAS: Record<string, Priority> = { p0: "P0", critica: "P0", "crítica": "P0", p1: "P1", alta: "P1", high: "P1", p2: "P2", media: "P2", p3: "P3", baja: "P3", low: "P3" };

type ParsedQuery = { text: string[]; phase: Phase[]; priority: Priority[]; agent: string[]; person: string[]; is: string[]; errors: string[] };

export function parseQuery(q: string): ParsedQuery {
  const r: ParsedQuery = { text: [], phase: [], priority: [], agent: [], person: [], is: [], errors: [] };
  for (const raw of q.toLowerCase().match(/(?:[^\s"]+|"[^"]*")+/g) ?? []) {
    const tok = raw.replace(/"/g, "");
    const m = /^(\w+):(.+)$/.exec(tok);
    if (tok.startsWith("@") && tok.length > 1) r.person.push(tok.slice(1));
    else if (!m) r.text.push(tok);
    else {
      const [, key, val] = m;
      if (["phase", "fase"].includes(key) && PHASE_ALIAS[val]) r.phase.push(PHASE_ALIAS[val]);
      else if (["priority", "prioridad", "p"].includes(key) && PRIORITY_ALIAS[val]) r.priority.push(PRIORITY_ALIAS[val]);
      else if (["agent", "agente"].includes(key)) r.agent.push(val);
      else if (["assignee", "asignado", "persona"].includes(key)) r.person.push(val);
      else if (["is", "es"].includes(key)) r.is.push(val);
      else r.errors.push(tok);
    }
  }
  return r;
}

export function Board({
  projectId,
  projectKey,
  columns,
  activities,
  people,
  actor,
  perms,
}: {
  projectId: string;
  projectKey: string;
  columns: BoardColumn[];
  activities: BoardActivity[];
  people: { id: string; name: string }[];
  actor: Actor;
  perms: Perms;
}) {
  const byId = useMemo(() => new Map(activities.map((a) => [a.id, a])), [activities]);
  const colById = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);
  const [items, setItems] = useState<Items>(() => group(columns, activities));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [origin, setOrigin] = useState<{ col: string; snapshot: Items } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [view, setView] = useState<"board" | "list">("board");
  const [columnSort, setColumnSort] = useState<Record<string, ColumnWaitSort>>({});
  const searchRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [menu, setMenu] = useState<CardMenuAnchor | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, startDelete] = useTransition();
  const [pendingT, setPendingT] = useState<(PendingTransition & { snapshot: Items }) | null>(null);
  const router = useRouter();
  const dndId = useId();
  // No refrescar en vivo en mitad de un arrastre o de una transición: se aplica al terminar.
  usePauseLive(activeId !== null || pendingT !== null);
  const openDetail = (id: string) => router.push(`/projects/${projectId}?a=${id}`, { scroll: false });

  // Sincroniza con los datos del servidor tras cada revalidación.
  const [synced, setSynced] = useState({ columns, activities });
  if (synced.columns !== columns || synced.activities !== activities) {
    setSynced({ columns, activities });
    setItems(group(columns, activities));
  }
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(t);
  }, [error]);

  // Atajos: «/» buscar, «n» nueva actividad, «l» tablero/lista (no actúan mientras se escribe).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (e.ctrlKey || e.metaKey || e.altKey || t?.closest("input, textarea, select, [contenteditable], dialog[open], [role=dialog]")) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key.toLowerCase() === "n" && perms.createActivity) {
        e.preventDefault();
        setCreating(true);
      } else if (e.key.toLowerCase() === "l") {
        e.preventDefault();
        setView((v) => (v === "board" ? "list" : "board"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [perms.createActivity]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const findCol = (id: string) => (id in items ? id : Object.keys(items).find((k) => items[k].includes(id)));
  const isMine = (a: BoardActivity) => a.assignees.some((x) => x.id === actor.id);
  const canDrag = (a: BoardActivity) => actor.role !== "VIEWER" && (perms.editActivity || isMine(a));

  const allowed = (activityId: string, fromCol: string, toCol: string) => {
    const a = byId.get(activityId)!;
    const from = colById.get(fromCol)!;
    const to = colById.get(toCol)!;
    const isAssignee = a.assignees.some((x) => x.id === actor.id);
    const r = from.phase === to.phase ? canReorder(actor, isAssignee) : canChangePhase(actor, isAssignee, from.phase, to.phase);
    if (!r.ok) return r;
    if (fromCol !== toCol && to.wipLimit && items[toCol].filter((x) => x !== activityId).length >= to.wipLimit)
      return { ok: false as const, reason: `"${to.name}" alcanzó su límite WIP de ${to.wipLimit}` };
    return { ok: true as const };
  };

  function onDragStart(e: DragStartEvent) {
    const id = String(e.active.id);
    setActiveId(id);
    setOrigin({ col: findCol(id)!, snapshot: items });
  }

  function onDragOver(e: DragOverEvent) {
    if (!e.over || !origin) return;
    const id = String(e.active.id);
    const fromCol = findCol(id);
    const toCol = findCol(String(e.over.id));
    if (!fromCol || !toCol || fromCol === toCol) return;
    // Solo previsualiza el cambio si el movimiento está permitido desde la columna original.
    if (!allowed(id, origin.col, toCol).ok) return;
    setItems((prev) => {
      const overIdx = prev[toCol].indexOf(String(e.over!.id));
      const insertAt = overIdx === -1 ? prev[toCol].length : overIdx;
      return {
        ...prev,
        [fromCol]: prev[fromCol].filter((x) => x !== id),
        [toCol]: [...prev[toCol].slice(0, insertAt), id, ...prev[toCol].slice(insertAt)],
      };
    });
  }

  function onDragEnd(e: DragEndEvent) {
    const id = String(e.active.id);
    const start = origin;
    setActiveId(null);
    setOrigin(null);
    if (!start) return;
    if (!e.over) return setItems(start.snapshot);

    const col = findCol(id)!;
    const overCol = findCol(String(e.over.id));
    let next = items;
    if (overCol && overCol !== col) {
      // El destino final no fue aceptado en onDragOver: explicar por qué.
      const r = allowed(id, start.col, overCol);
      if (!r.ok) setError(r.reason);
    } else if (overCol === col) {
      const sortMode = columnSort[col] ?? "manual";
      const currentOrder =
        sortMode === "manual"
          ? items[col]
          : sortActivitiesByColumnWait(items[col].map((activityId) => byId.get(activityId)!), sortMode).map((activity) => activity.id);
      const from = currentOrder.indexOf(id);
      const to = currentOrder.indexOf(String(e.over.id));
      if (to !== -1 && from !== to) {
        next = { ...items, [col]: arrayMove(currentOrder, from, to) };
        if (sortMode !== "manual") setColumnSort((current) => ({ ...current, [col]: "manual" }));
      }
    }
    setItems(next);

    const index = next[col].indexOf(id);
    const sameColumnOrderChanged =
      col === start.col && next[col].some((activityId, position) => activityId !== start.snapshot[start.col][position]);
    if (col === start.col && !sameColumnOrderChanged) return;

    const fromPhase = colById.get(start.col)!.phase;
    const toCol = colById.get(col)!;
    const type = fromPhase !== toCol.phase ? resolveTransition(fromPhase, toCol.phase) : null;

    startTransition(async () => {
      if (type) {
        // Cambio de fase: se confirma con el diálogo de la transición (agente, evidencias, motivo…).
        const ctx = await getTransitionContextAction(id);
        if ("error" in ctx) {
          setItems(start.snapshot);
          setError(ctx.error ?? "Error");
          return;
        }
        const a = byId.get(id)!;
        setPendingT({ type, activityId: id, ref: `${projectKey}-${a.number}`, title: a.title, toColumnId: col, toColumnName: toCol.name, index, ctx, snapshot: start.snapshot });
        return;
      }
      const r = await reorderActivityAction(projectId, id, col, index);
      if (r?.error) {
        setItems(start.snapshot);
        setError(r.error);
      } else {
        router.refresh();
      }
    });
  }

  const pq = useMemo(() => parseQuery(query), [query]);
  const visible = (a: BoardActivity) => {
    if (onlyMine && !isMine(a)) return false;
    const phase = colById.get(a.columnId)?.phase;
    const hay = `${projectKey}-${a.number} ${a.title} ${a.assignees.map((x) => x.name).join(" ")}`.toLowerCase();
    if (pq.text.some((t) => !hay.includes(t))) return false;
    if (pq.phase.length && (!phase || !pq.phase.includes(phase))) return false;
    if (pq.priority.length && !pq.priority.includes(a.priority)) return false;
    if (pq.person.length && !pq.person.every((p) => a.assignees.some((x) => x.name.toLowerCase().includes(p)))) return false;
    if (pq.agent.length) {
      const name = a.running ? (a.running.agentName ?? "humano").toLowerCase() : "";
      if (!pq.agent.every((g) => (g === "none" || g === "ninguno" ? !a.running : name.includes(g)))) return false;
    }
    for (const f of pq.is) {
      if ((f === "mine" || f === "mia" || f === "mía") && !isMine(a)) return false;
      if ((f === "running" || f === "activa") && !a.running) return false;
      if ((f === "returned" || f === "devuelta") && a.rejectCount === 0) return false;
      if ((f === "overdue" || f === "vencida") && !(a.dueAt && phase !== "FIN" && new Date(a.dueAt) < new Date())) return false;
    }
    return true;
  };

  const active = activeId ? byId.get(activeId) : null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative">
          <span className="sr-only">Buscar actividades</span>
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar: fase:revision agent:codex p:p0 @ana"
            className="field w-80 font-mono text-sm"
            aria-describedby="filter-help"
            title="Filtros: fase:inicio|proceso|revision|fin · p:p0..p3 · agent:nombre|none · @persona · is:mine|running|returned|overdue · texto libre. Atajo: /"
          />
        </label>
        <span id="filter-help" className="sr-only">
          Filtros combinables: fase dos puntos nombre de fase, p dos puntos prioridad, agent dos puntos agente, arroba persona, is dos puntos mine, running, returned u overdue, y texto libre.
        </span>
        {pq.errors.length > 0 && <span className="text-xs text-warn">Filtro desconocido: {pq.errors.join(", ")}</span>}
        <div role="group" aria-label="Vista" className="flex rounded-lg border border-line p-0.5 text-xs">
          {(["board", "list"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded-md px-2.5 py-1 ${view === v ? "bg-lume-soft text-ink" : "text-ink-3"}`} title="Atajo: L">
              {v === "board" ? "Tablero" : "Lista"}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} className="accent-[var(--lume)]" />
          Solo mías
        </label>
        <div className="ml-auto flex gap-2">
          {perms.configureColumns && <AddColumnButton projectId={projectId} />}
          {perms.createActivity && (
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              + Actividad
            </button>
          )}
        </div>
      </div>

      <div role="status" aria-live="polite" className="min-h-0">
        {error && (
          <div className="plate fixed bottom-6 left-1/2 z-50 -translate-x-1/2 px-4 py-3 text-sm text-ruby shadow-lift">{error}</div>
        )}
      </div>

      {view === "list" ? (
        <ListView
          rows={activities.filter(visible).map((a) => ({ a, column: colById.get(a.columnId)! }))}
          projectKey={projectKey}
          onOpen={openDetail}
        />
      ) : (
      <DndContext id={dndId} sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { if (origin) setItems(origin.snapshot); setActiveId(null); setOrigin(null); }}>
        <div className="-mx-5 overflow-x-auto px-5 pb-6">
          <div className="flex min-w-max gap-4">
            {columns.map((c, i) => {
              const ids = items[c.id] ?? [];
              const sortMode = columnSort[c.id] ?? "manual";
              const shown = sortActivitiesByColumnWait(
                ids.filter((id) => visible(byId.get(id)!)).map((id) => byId.get(id)!),
                sortMode,
              ).map((activity) => activity.id);
              const phaseStart = i === 0 || columns[i - 1].phase !== c.phase;
              return (
                <Column
                  key={c.id}
                  column={c}
                  ids={shown}
                  count={ids.length}
                  sortMode={sortMode}
                  onSortModeChange={(mode) => setColumnSort((current) => ({ ...current, [c.id]: mode }))}
                  showPhase={phaseStart}
                  dropBlocked={!!origin && origin.col !== c.id && activeId !== null && !allowed(activeId, origin.col, c.id).ok}
                  menu={perms.configureColumns ? <ColumnMenu projectId={projectId} column={c} /> : null}
                >
                  {shown.map((id) => {
                    const a = byId.get(id)!;
                    return (
                      <Card
                        key={id}
                        a={a}
                        projectKey={projectKey}
                        phase={c.phase}
                        draggable={canDrag(a)}
                        hasActions={perms.editActivity || can.deleteActivity(actor)}
                        onMenu={(anchor, x, y) => setMenu({ activityId: id, anchor, x, y })}
                        onOpen={() => openDetail(id)}
                      />
                    );
                  })}
                </Column>
              );
            })}
          </div>
        </div>
        <DragOverlay>
          {active && (
            <div className="rotate-[1.5deg]">
              <CardBody a={active} projectKey={projectKey} phase={colById.get(findCol(active.id) ?? active.columnId)?.phase ?? "INICIO"} lifted />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      )}

      {creating && (
        <ActivityDialog projectId={projectId} projectKey={projectKey} people={people} canEdit={perms.createActivity} onClose={() => setCreating(false)} />
      )}
      {menu && <CardActionMenu menu={menu} canEdit={perms.editActivity} canDelete={can.deleteActivity(actor)}
        onClose={closeMenu}
        onEdit={() => { menu.anchor.focus(); setEditingId(menu.activityId); setMenu(null); }}
        onDelete={() => { menu.anchor.focus(); setDeletingId(menu.activityId); setDeleteError(""); setMenu(null); }} />}
      {editingId && byId.has(editingId) && (
        <ActivityDialog projectId={projectId} projectKey={projectKey} activity={byId.get(editingId)}
          column={colById.get(byId.get(editingId)!.columnId)} people={people} canEdit
          onClose={() => { setEditingId(null); router.refresh(); }} />
      )}
      {deletingId && byId.has(deletingId) && (
        <Modal open title="Eliminar actividad" onClose={() => { if (!deleting) setDeletingId(null); }}>
          <p className="text-sm text-ink-2">¿Eliminar <strong>{projectKey}-{byId.get(deletingId)!.number}</strong>? Esta acción es irreversible y elimina también sus subtareas.</p>
          {deleteError && <p role="alert" className="mt-3 text-sm text-ruby">{deleteError}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn" disabled={deleting} onClick={() => setDeletingId(null)}>Cancelar</button>
            <button className="btn btn-danger" disabled={deleting} onClick={() => startDelete(async () => {
              const result = await deleteActivityAction(projectId, deletingId);
              if (result?.error) setDeleteError(result.error);
              else { setDeletingId(null); router.refresh(); }
            })}>{deleting ? "Eliminando…" : "Eliminar"}</button>
          </div>
        </Modal>
      )}

      {pendingT && (
        <TransitionDialog
          projectId={projectId}
          pending={pendingT}
          onClose={() => {
            setItems(pendingT.snapshot);
            setPendingT(null);
          }}
          onDone={() => {
            setPendingT(null);
            router.refresh();
          }}
        />
      )}
    </>
  );
}

function Column({
  column,
  ids,
  count,
  sortMode,
  onSortModeChange,
  showPhase,
  dropBlocked,
  menu,
  children,
}: {
  column: BoardColumn;
  ids: string[];
  count: number;
  sortMode: ColumnWaitSort;
  onSortModeChange: (mode: ColumnWaitSort) => void;
  showPhase: boolean;
  dropBlocked: boolean;
  menu: React.ReactNode;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const color = PHASE_COLOR[column.phase];
  const overLimit = column.wipLimit != null && count > column.wipLimit;

  return (
    <section
      aria-label={`Columna ${column.name}`}
      className={`flex w-[300px] shrink-0 flex-col rounded-2xl border transition-colors ${
        dropBlocked ? "border-dashed border-line opacity-60" : isOver ? "border-[var(--lume)]" : "border-line-soft"
      } bg-bg-deep/60`}
    >
      <header className="relative flex items-center gap-3 border-b border-line-soft px-3.5 pb-3 pt-3.5">
        <span className="absolute inset-x-0 top-0 h-[3px] rounded-t-2xl" style={{ background: color }} aria-hidden />
        <DialRing
          value={count}
          total={column.wipLimit ?? Math.max(count, 1)}
          color={overLimit ? "var(--ruby)" : color}
          size={38}
          label={column.wipLimit ? `${count} de ${column.wipLimit} (límite WIP)` : `${count} actividades`}
        />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-medium">{column.name}</h2>
          <p className="engraved !text-[.58rem]">
            {showPhase ? `Fase · ${PHASE_LABEL[column.phase]}` : PHASE_LABEL[column.phase]}
            {column.wipLimit ? ` · WIP ${column.wipLimit}` : ""}
          </p>
          <label className="mt-2 flex min-w-0 items-center gap-1.5 text-[.65rem] text-ink-3">
            <span>Orden</span>
            <select
              aria-label={`Ordenar actividades en ${column.name}`}
              className="field min-w-0 flex-1 !py-1 text-[.65rem]"
              value={sortMode}
              onChange={(event) => onSortModeChange(event.target.value as ColumnWaitSort)}
            >
              <option value="manual">Manual</option>
              <option value="oldest">Espera · antiguas primero</option>
              <option value="newest">Espera · recientes primero</option>
            </select>
          </label>
        </div>
        {menu}
      </header>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="flex min-h-[140px] flex-1 flex-col gap-2.5 p-2.5">
          {children}
          {ids.length === 0 && (
            <li className="grid flex-1 place-items-center rounded-xl border border-dashed border-line-soft text-xs text-ink-3">Vacía</li>
          )}
        </ul>
      </SortableContext>
    </section>
  );
}

function Card({
  a,
  projectKey,
  phase,
  draggable,
  hasActions,
  onMenu,
  onOpen,
}: {
  a: BoardActivity;
  projectKey: string;
  phase: Phase;
  draggable: boolean;
  hasActions: boolean;
  onMenu: (anchor: HTMLElement, x: number, y: number) => void;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: a.id, disabled: !draggable });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`group/card relative ${isDragging ? "opacity-30" : ""}`}
      {...attributes}
      {...listeners}
      aria-roledescription={draggable ? "actividad arrastrable" : "actividad"}
      aria-label={`${projectKey}-${a.number}: ${a.title}`}
      onContextMenu={(e) => {
        if (!hasActions) return;
        e.preventDefault();
        onMenu(e.currentTarget, e.clientX, e.clientY);
      }}
      onKeyDown={(e) => {
        if (hasActions && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          onMenu(e.currentTarget, rect.left + 12, rect.top + 24);
          return;
        }
        if (e.key === "Enter") onOpen();
        listeners?.onKeyDown?.(e);
      }}
    >
      <button type="button" onClick={onOpen} tabIndex={-1} className={`block w-full text-left ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}>
        <CardBody a={a} projectKey={projectKey} phase={phase} hasActions={hasActions} />
      </button>
      {hasActions && <button type="button" aria-label={`Acciones de ${projectKey}-${a.number}`} aria-haspopup="menu"
        className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-lg border border-line bg-plate-2 text-ink-2 opacity-100 transition-opacity hover:border-lume hover:text-lume [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100 focus-visible:opacity-100 group-focus-within/card:opacity-100"
        onPointerDown={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}
        onClick={e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); onMenu(e.currentTarget, r.right - 192, r.bottom + 4); }}>
        <span aria-hidden className="font-mono text-lg leading-none">···</span>
      </button>}
    </li>
  );
}

function CardBody({ a, projectKey, phase, lifted = false, hasActions = false }: { a: BoardActivity; projectKey: string; phase: Phase; lifted?: boolean; hasActions?: boolean }) {
  const overdue = a.dueAt && phase !== "FIN" && new Date(a.dueAt) < new Date();
  return (
    <article
      className={`plate group relative overflow-hidden p-3.5 transition-shadow ${lifted ? "shadow-lift" : "hover:shadow-lift"}`}
      style={{ borderRadius: 12 }}
    >
      <span className="absolute inset-y-3 left-0 w-[3px] rounded-r" style={{ background: PHASE_COLOR[phase] }} aria-hidden />
      <div className={`mb-1.5 flex items-center gap-2 ${hasActions ? "pr-8" : ""}`}>
        <PriorityJewel priority={a.priority} />
        <span className="font-mono text-[.7rem] tracking-wider text-ink-3">
          {projectKey}-{a.number}
        </span>
        {a.running && <RunBadge run={a.running} />}
        {a.rejectCount > 0 && (
          <span className="ml-auto font-mono text-[.65rem] text-ruby" title="Veces devuelta desde Revisión">
            ↺{a.rejectCount}
          </span>
        )}
      </div>
      <h3 className="text-sm leading-snug">{a.title}</h3>
      <p className="mt-1 text-[.68rem] text-gold" title="Tiempo en la columna actual">
        Espera <Elapsed since={a.columnEnteredAt} />
      </p>
      {a.running?.progress != null && (
        <div className="mt-2" title={a.running.progressNote ?? undefined}>
          <div className="h-1 overflow-hidden rounded-full bg-line-soft" role="progressbar" aria-valuenow={a.running.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progreso informado por el agente">
            <div className="h-full rounded-full bg-lume transition-[width] duration-700" style={{ width: `${a.running.progress}%` }} />
          </div>
          {a.running.progressNote && <p className="mt-1 truncate text-[.68rem] text-ink-3">{a.running.progress}% · {a.running.progressNote}</p>}
        </div>
      )}
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-ink-3">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="flex shrink-0 -space-x-1.5" aria-hidden>
            {(a.assignees.length ? a.assignees.slice(0, 3) : [{ id: "-", name: "·" }]).map((x) => (
              <span key={x.id} className="grid h-5 w-5 place-items-center rounded-full border border-line bg-bg font-mono text-[.6rem] text-ink-2">
                {x.name.slice(0, 1).toUpperCase()}
              </span>
            ))}
          </span>
          <span className="truncate">
            {a.assignees.length === 0
              ? "Sin asignar"
              : a.assignees.length === 1
                ? a.assignees[0].name
                : `${a.assignees[0].name} +${a.assignees.length - 1}`}
          </span>
        </span>
        {!!a.evidenceCount && (
          <span className="ml-auto font-mono text-[.65rem]" title={`${a.evidenceCount} ${a.evidenceCount === 1 ? "evidencia" : "evidencias"}`}>
            ◫ {a.evidenceCount}
          </span>
        )}
        {a.dueAt && (
          <time dateTime={a.dueAt} className={`font-mono ${overdue ? "text-ruby" : ""}`}>
            {new Date(a.dueAt).toLocaleDateString("es", { day: "2-digit", month: "short" })}
          </time>
        )}
      </div>
    </article>
  );
}

/** Minutos sin latido para considerar que el agente se ha retrasado (la reserva vence a los 30). */
const STALE_MIN = 10;

/**
 * Volante de la tarjeta: gira mientras el agente envía latidos; se detiene y avisa si se atrasan.
 * El trabajo humano se muestra con el volante quieto.
 */
function RunBadge({ run }: { run: NonNullable<BoardActivity["running"]> }) {
  const now = useNow();
  const agent = !!run.agentName;
  const stale = agent && run.heartbeatAt != null && now - new Date(run.heartbeatAt).getTime() > STALE_MIN * 60_000;
  const label = agent ? (stale ? `${run.agentName}: sin latido desde hace más de ${STALE_MIN} min` : `${RUN_KIND_BY[run.kind]} ${run.agentName}`) : `${RUN_KIND_LABEL[run.kind]} · trabajo humano`;
  return (
    <span className={`ml-auto flex items-center gap-1 text-[.65rem] ${stale ? "text-warn" : "text-lume"}`} title={label}>
      <Gear size={13} className={agent && !stale ? "anim-spin-slow" : ""} />
      <span className="max-w-[110px] truncate">
        {run.kind !== "work" && <span className="mr-1 opacity-80">{RUN_KIND_LABEL[run.kind]}</span>}
        {agent ? run.agentName : "humano"}
      </span>
      {stale && <span aria-hidden>⏸</span>}
      <span className="sr-only">{label}</span>
    </span>
  );
}
