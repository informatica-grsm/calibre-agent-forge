"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { addCommentAction } from "@/app/actions";
import {
  canAddEvidence,
  canChangePhase,
  canComment,
  isAdminOrAbove,
  isAdminOrQA,
  resolveTransition,
  TRANSITION_LABEL,
  type Actor,
  type TransitionType,
} from "@/core/permissions";
import type { ActivityDetail } from "@/core/workflow";
import { PHASES, type Phase } from "@/db/schema";
import { EvidenceUploader } from "@/components/evidence-uploader";
import { EvidenceList } from "@/components/evidence-list";
import { TransitionDialog, type PendingTransition } from "@/components/transition-dialog";
import { usePauseLive } from "@/components/live";
import { Gear, PHASE_COLOR, PHASE_LABEL, PriorityJewel, RUN_KIND_BY } from "@/components/ui";
import { ActivityDialog } from "./activity-dialog";
import type { BoardColumn } from "./board";

type Tab = "detalle" | "evidencias" | "comentarios" | "ejecuciones" | "historial";

const noViewportSubscription = () => () => {};
const subscribeToVisualViewport = (onChange: () => void) => {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  viewport.addEventListener("resize", onChange);
  viewport.addEventListener("scroll", onChange);
  return () => {
    viewport.removeEventListener("resize", onChange);
    viewport.removeEventListener("scroll", onChange);
  };
};
const getVisualViewportSnapshot = () => {
  const viewport = window.visualViewport;
  return viewport ? `${viewport.offsetTop}:${viewport.height}` : "";
};
const getServerVisualViewportSnapshot = () => "";

const fmt = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("es", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

function duration(a: Date | string, b: Date | string | null) {
  const ms = (b ? new Date(b) : new Date()).getTime() - new Date(a).getTime();
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`;
}

const EVENT_LABEL: Record<string, string> = {
  "activity.created": "creó la actividad",
  "activity.updated": "editó la actividad",
  "activity.handover": "traspasó la actividad (usuario desactivado)",
  "activity.column_changed": "cambió de columna",
  "activity.phase_changed": "cambió de fase",
  "activity.claim": "tomó la actividad",
  "activity.release": "liberó la actividad",
  "activity.progress": "informó progreso",
  "activity.session_started": "empezó a revisar o probar",
  "activity.session_ended": "terminó de revisar o probar",
  "activity.submit": "envió a Revisión",
  "activity.approve": "aprobó",
  "activity.reject": "devolvió a Proceso",
  "activity.reopen": "reabrió",
  "comment.created": "comentó",
  "evidence.added": "adjuntó evidencia",
  "evidence.removed": "quitó una evidencia",
};

const RUN_STATUS: Record<string, { label: string; color: string }> = {
  running: { label: "En curso", color: "var(--lume)" },
  submitted: { label: "En revisión", color: "var(--gold)" },
  approved: { label: "Aprobada", color: "var(--ok)" },
  rejected: { label: "Devuelta", color: "var(--ruby)" },
  released: { label: "Liberada", color: "var(--ink-3)" },
};

export function ActivityPanel({
  projectId,
  detail,
  columns,
  people,
  actor,
}: {
  projectId: string;
  detail: ActivityDetail;
  columns: BoardColumn[];
  people: { id: string; name: string }[];
  actor: Actor;
}) {
  const router = useRouter();
  const { activity: a, column, projectKey, isAssignee, activeRun } = detail;
  const ref = `${projectKey}-${a.number}`;
  const [tab, setTab] = useState<Tab>("detalle");
  const [editing, setEditing] = useState(false);
  const [pendingT, setPendingT] = useState<PendingTransition | null>(null);
  const visualViewportSnapshot = useSyncExternalStore(
    tab === "comentarios" ? subscribeToVisualViewport : noViewportSubscription,
    getVisualViewportSnapshot,
    getServerVisualViewportSnapshot,
  );
  const [viewportTop, viewportHeight] = visualViewportSnapshot.split(":").map(Number);
  const visualViewportBounds = visualViewportSnapshot ? { top: viewportTop, height: viewportHeight } : null;
  const currentViewportHeight = visualViewportBounds?.height ?? Number.POSITIVE_INFINITY;
  const compactCommentsPanel = tab === "comentarios" && currentViewportHeight < 520;
  const minimalCommentsPanel = compactCommentsPanel && currentViewportHeight < 360;

  usePauseLive(pendingT !== null || editing);
  const close = () => router.push(`/projects/${projectId}`, { scroll: false });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !editing && !pendingT && router.push(`/projects/${projectId}`, { scroll: false });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, pendingT, projectId, router]);

  // Transiciones disponibles desde la fase actual (alternativa accesible al arrastrar).
  const actions = PHASES.flatMap((to) => {
    const type = resolveTransition(column.phase, to);
    if (!type || !canChangePhase(actor, isAssignee, column.phase, to).ok) return [];
    const target = columns.find((c) => c.phase === to);
    return target ? [{ type, target }] : [];
  });
  const runId = activeRun?.id;
  const startTransitionDialog = (type: TransitionType, target: BoardColumn) =>
    setPendingT({
      type,
      activityId: a.id,
      ref,
      title: a.title,
      toColumnId: target.id,
      toColumnName: target.name,
      index: 9999,
      ctx: {
        agents: detail.agents.map(({ id, name, kind, defaultModel }) => ({ id, name, kind, defaultModel })),
        runEvidences: detail.evidences.filter((e) => runId && e.runId === runId).map(({ id, title, type }) => ({ id, title, type })),
      },
    });

  const evidenceCheck = canAddEvidence(actor, isAssignee, column.phase);
  const tabs: { id: Tab; label: string; n?: number }[] = [
    { id: "detalle", label: "Detalle" },
    { id: "evidencias", label: "Evidencias", n: detail.evidences.length },
    { id: "comentarios", label: "Comentarios", n: detail.comments.length },
    { id: "ejecuciones", label: "Ejecuciones", n: detail.runs.length },
    { id: "historial", label: "Historial" },
  ];

  return (
    <div
      className="fixed inset-x-0 top-0 z-50 flex h-dvh justify-end"
      style={tab === "comentarios" && visualViewportBounds ? { top: visualViewportBounds.top, height: visualViewportBounds.height } : undefined}
      role="dialog"
      aria-modal="true"
      aria-labelledby="panel-title"
    >
      <button className="absolute inset-0 cursor-default bg-black/40 backdrop-blur-[2px]" aria-label="Cerrar panel" onClick={close} />
      <aside className="plate relative flex h-full w-full max-w-3xl flex-col overflow-hidden !rounded-none !rounded-l-2xl">
        {/* Cabecera */}
        <header className={`shrink-0 border-b border-line-soft ${compactCommentsPanel ? "px-4 pb-2 pt-2" : "px-6 pb-4 pt-5"}`}>
          <div className="flex items-center gap-3">
            {!compactCommentsPanel && <PriorityJewel priority={a.priority} withLabel />}
            <CopyRef value={ref} />
            {!compactCommentsPanel && (
              <>
                <span className="rounded-full border px-2 py-0.5 text-xs" style={{ color: PHASE_COLOR[column.phase], borderColor: PHASE_COLOR[column.phase] }}>
                  {column.name}
                  {column.name !== PHASE_LABEL[column.phase] && ` · ${PHASE_LABEL[column.phase]}`}
                </span>
                {a.rejectCount > 0 && <span className="font-mono text-xs text-ruby">↺ {a.rejectCount} devoluciones</span>}
              </>
            )}
            <button onClick={close} className="btn btn-ghost ml-auto h-8 w-8 justify-center p-0" aria-label="Cerrar">
              ✕
            </button>
          </div>
          <h2 id="panel-title" className={compactCommentsPanel ? "mt-1 truncate text-base font-semibold leading-tight tracking-tight" : "mt-3 text-2xl font-semibold leading-tight tracking-tight"}>
            {a.title}
          </h2>
          {!compactCommentsPanel && (
            <>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
                <span>Asignados: {a.assignees.length ? a.assignees.map((x) => x.name).join(", ") : "sin asignar"}</span>
                {a.dueAt && (
                  <span suppressHydrationWarning>
                    Fecha límite: <time dateTime={new Date(a.dueAt).toISOString()}>{new Date(a.dueAt).toLocaleDateString("es")}</time>
                  </span>
                )}
              </div>

              {activeRun && (
                <div className="mt-4 flex items-center gap-3 rounded-xl border border-line-soft bg-bg/60 px-3 py-2.5">
                  <Gear size={26} className="anim-spin-slow text-lume" />
                  <div className="text-sm">
                    <p>
                      {RUN_KIND_BY[activeRun.kind]} <strong>{activeRun.agentName ?? "trabajo humano"}</strong>
                      {activeRun.agentName && <> · responsable {activeRun.userName}</>}
                      {activeRun.model && <span className="ml-1 font-mono text-xs text-ink-3">({activeRun.model})</span>}
                    </p>
                    <p className="text-xs text-ink-3" suppressHydrationWarning>
                      Desde {fmt(activeRun.startedAt)} · {duration(activeRun.startedAt, null)}
                      {activeRun.leaseExpiresAt && <> · reserva hasta {new Date(activeRun.leaseExpiresAt).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}</>}
                    </p>
                    {activeRun.progress != null && (
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 w-28 overflow-hidden rounded-full bg-line-soft" aria-hidden>
                          <div className="h-full rounded-full bg-lume" style={{ width: `${activeRun.progress}%` }} />
                        </div>
                        <span className="text-xs">
                          {activeRun.progress}%{activeRun.progressNote ? ` · ${activeRun.progressNote}` : ""}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                {actions.map(({ type, target }) => (
                  <button
                    key={type + target.id}
                    className={`btn ${type === "reject" ? "btn-danger" : type === "approve" || type === "submit" || type === "claim" ? "btn-primary" : ""}`}
                    onClick={() => startTransitionDialog(type, target)}
                  >
                    {type === "reopen" ? `Reabrir en ${target.name}` : TRANSITION_LABEL[type]}
                  </button>
                ))}
                {isAdminOrQA(actor) && (
                  <button className="btn btn-ghost ml-auto" onClick={() => setEditing(true)}>
                    Editar
                  </button>
                )}
              </div>
            </>
          )}
        </header>

        {/* Pestañas */}
        <div role="tablist" aria-label="Secciones de la actividad" className={`flex shrink-0 gap-1 overflow-x-auto border-b border-line-soft ${minimalCommentsPanel ? "px-2" : "px-4"}`}>
          {tabs.filter((t) => !minimalCommentsPanel || t.id === tab).map((t) => (
            <button
              key={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`tabpanel-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`relative whitespace-nowrap px-3 ${compactCommentsPanel ? "py-1" : "py-3"} text-sm ${tab === t.id ? "text-ink" : "text-ink-3 hover:text-ink"}`}
            >
              {t.label}
              {t.n != null && <span className="ml-1.5 font-mono text-xs text-ink-3">{t.n}</span>}
              {tab === t.id && <span className="absolute inset-x-2 bottom-0 h-[2px] rounded bg-gold" aria-hidden />}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id={`tabpanel-${tab}`}
          aria-labelledby={`tab-${tab}`}
          className={tab === "comentarios" ? `flex min-h-0 flex-1 flex-col overflow-hidden ${minimalCommentsPanel ? "px-2 py-1" : compactCommentsPanel ? "px-4 py-2" : "px-6 py-5"}` : "flex-1 overflow-y-auto px-6 py-5"}
        >
          {tab === "detalle" && (
            <div className="space-y-6">
              <Block label="Descripción / contexto" text={a.description} />
              <Block label="Criterios de aceptación" text={a.acceptanceCriteria} mono />
              {detail.subtasks.length > 0 && (
                <div>
                  <p className="engraved mb-2">Subtareas</p>
                  <ul className="space-y-1">
                    {detail.subtasks.map((s) => (
                      <li key={s.id}>
                        <button className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-lume-soft" onClick={() => router.push(`/projects/${projectId}?a=${s.id}`, { scroll: false })}>
                          <span className="h-2 w-2 rounded-full" style={{ background: PHASE_COLOR[s.phase as Phase] }} aria-hidden />
                          <span className="font-mono text-xs text-ink-3">
                            {projectKey}-{s.number}
                          </span>
                          {s.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {tab === "evidencias" && (
            <div className="space-y-4">
              {evidenceCheck.ok ? (
                <EvidenceUploader activityId={a.id} onUploaded={() => router.refresh()} />
              ) : (
                <p className="text-xs text-ink-3">{evidenceCheck.reason}</p>
              )}
              {detail.evidences.length === 0 ? (
                <p className="py-6 text-center text-sm text-ink-3">Sin evidencias todavía.</p>
              ) : (
                <EvidenceList
                  evidences={detail.evidences}
                  currentRunId={runId ?? null}
                  runs={detail.runs.map((run) => ({ id: run.id, startedAt: run.startedAt, agentName: run.agentName }))}
                  projectId={projectId}
                  canDelete={(evidence) => column.phase === "PROCESO" && (isAdminOrAbove(actor) || (isAssignee && evidence.createdByUserId === actor.id))}
                  onChanged={() => router.refresh()}
                />
              )}
            </div>
          )}

          {tab === "comentarios" && <Comments projectId={projectId} activityId={a.id} items={detail.comments} canWrite={canComment(actor)} compact={compactCommentsPanel} minimal={minimalCommentsPanel} />}

          {tab === "ejecuciones" && (
            <div className="space-y-3">
              {detail.runs.length === 0 && <p className="py-6 text-center text-sm text-ink-3">Nadie ha tomado esta actividad todavía.</p>}
              {detail.runs.map((r) => (
                <article key={r.id} className="rounded-xl border border-line-soft p-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="font-medium">{r.agentName ?? "Trabajo humano"}</span>
                    {r.agentKind && <span className="engraved">{r.agentKind}</span>}
                    {r.model && <span className="font-mono text-xs text-ink-3">{r.model}</span>}
                    <span className="ml-auto text-xs" style={{ color: r.status === "running" && r.leaseExpired ? "var(--warn)" : RUN_STATUS[r.status].color }}>
                      ● {r.status === "running" && r.leaseExpired ? "Reserva vencida" : RUN_STATUS[r.status].label}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink-3" suppressHydrationWarning>
                    Responsable {r.userName ?? "—"} · {fmt(r.startedAt)} → {r.endedAt ? fmt(r.endedAt) : "en curso"} · {duration(r.startedAt, r.endedAt)}
                  </p>
                  {(r.tokensIn != null || r.tokensOut != null || r.costUsd != null) && (
                    <dl className="mt-2 flex gap-5 font-mono text-xs">
                      <div><dt className="engraved">Tokens in</dt><dd>{r.tokensIn?.toLocaleString("es") ?? "—"}</dd></div>
                      <div><dt className="engraved">Tokens out</dt><dd>{r.tokensOut?.toLocaleString("es") ?? "—"}</dd></div>
                      <div><dt className="engraved">Coste</dt><dd>{r.costUsd != null ? `$${Number(r.costUsd).toFixed(4)}` : "—"}</dd></div>
                    </dl>
                  )}
                  {r.summary && <p className="mt-3 whitespace-pre-wrap border-t border-line-soft pt-3 text-sm text-ink-2">{r.summary}</p>}
                </article>
              ))}
            </div>
          )}

          {tab === "historial" && (
            <ol className="relative space-y-3 border-l border-line pl-5">
              {detail.events.map((ev) => (
                <li key={ev.id} className="relative text-sm">
                  <span className="absolute -left-[25px] top-1.5 h-2 w-2 rounded-full border border-line bg-plate" style={ev.toPhase ? { background: PHASE_COLOR[ev.toPhase] } : undefined} aria-hidden />
                  <span className="font-medium">{ev.agentName ? `${ev.agentName} (${ev.actorName ?? "—"})` : (ev.actorName ?? "Sistema")}</span>{" "}
                  <span className="text-ink-2">{EVENT_LABEL[ev.type] ?? ev.type}</span>
                  {ev.fromPhase && ev.toPhase && ev.fromPhase !== ev.toPhase && (
                    <span className="text-ink-3"> · {PHASE_LABEL[ev.fromPhase]} → {PHASE_LABEL[ev.toPhase]}</span>
                  )}
                  {typeof ev.payload?.agentName === "string" && <span className="text-ink-3"> · agente {ev.payload.agentName}</span>}
                  <div className="text-xs text-ink-3" suppressHydrationWarning>
                    {fmt(ev.createdAt)} · vía {ev.via}
                  </div>
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer text-ink-3 hover:text-ink">JSON del evento</summary>
                    <pre className="mt-1 max-h-48 overflow-auto rounded-md border border-line-soft bg-bg/60 p-2 font-mono text-[.7rem]">
                      {JSON.stringify({ id: ev.id, type: ev.type, via: ev.via, actor: ev.actorName, agent: ev.agentName, fromPhase: ev.fromPhase, toPhase: ev.toPhase, payload: ev.payload, createdAt: ev.createdAt }, null, 2)}
                    </pre>
                  </details>
                </li>
              ))}
            </ol>
          )}
        </div>
      </aside>

      {editing && (
        <ActivityDialog
          projectId={projectId}
          projectKey={projectKey}
          activity={{
            ...a,
            columnEnteredAt: a.createdAt.toISOString(),
            dueAt: a.dueAt ? new Date(a.dueAt).toISOString() : null,
            updatedAt: new Date(a.updatedAt).toISOString(),
          }}
          column={column}
          people={people}
          canEdit
          canDelete={isAdminOrAbove(actor)}
          onClose={() => setEditing(false)}
          onDeleted={close}
        />
      )}
      {pendingT && (
        <TransitionDialog
          projectId={projectId}
          pending={pendingT}
          onClose={() => setPendingT(null)}
          onDone={() => {
            setPendingT(null);
            if (pendingT.type === "approve") close();
          }}
        />
      )}
    </div>
  );
}

function Block({ label, text, mono = false }: { label: string; text: string; mono?: boolean }) {
  return (
    <div>
      <p className="engraved mb-1.5">{label}</p>
      <p className={`whitespace-pre-wrap text-sm leading-relaxed text-ink-2 ${mono ? "font-mono text-[.8rem]" : ""}`}>{text || "—"}</p>
    </div>
  );
}

const COMMENT_STYLE: Record<string, { label: string; color: string } | undefined> = {
  rejection: { label: "Devolución", color: "var(--ruby)" },
  approval: { label: "Aprobación", color: "var(--ok)" },
  release: { label: "Liberación", color: "var(--ink-3)" },
  reopen: { label: "Reapertura", color: "var(--warn)" },
};

function Comments({
  projectId,
  activityId,
  items,
  canWrite,
  compact,
  minimal,
}: {
  projectId: string;
  activityId: string;
  items: ActivityDetail["comments"];
  canWrite: boolean;
  compact: boolean;
  minimal: boolean;
}) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {items.length === 0 && <p className="py-4 text-center text-sm text-ink-3">Sin comentarios.</p>}
        <ul className="space-y-3">
          {items.map((c) => {
            const style = COMMENT_STYLE[c.kind];
            return (
              <li key={c.id} className="rounded-xl border border-line-soft p-3" style={style ? { borderLeft: `3px solid ${style.color}` } : undefined}>
                <div className="mb-1 flex items-center gap-2 text-xs">
                  <span className="font-medium text-ink">{c.agentName ? `${c.agentName} (${c.authorName})` : c.authorName}</span>
                  {style && <span style={{ color: style.color }}>{style.label}</span>}
                  <span className="ml-auto text-ink-3" suppressHydrationWarning>
                    {fmt(c.createdAt)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-sm text-ink-2">{c.body}</p>
              </li>
            );
          })}
        </ul>
      </div>
      {canWrite && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await addCommentAction(projectId, activityId, body);
              if (r?.error) setError(r.error);
              else {
                setBody("");
                setError(null);
              }
            });
          }}
          className={`shrink-0 border-t border-line-soft ${minimal ? "space-y-1 pt-1" : compact ? "space-y-1 pt-2" : "space-y-2 pt-4"}`}
        >
          <label className="sr-only" htmlFor="new-comment">Nuevo comentario</label>
          <textarea id="new-comment" value={body} onChange={(e) => setBody(e.target.value)} rows={minimal ? 1 : compact ? 2 : 3} placeholder="Escribe un comentario o una pregunta para el equipo / agente…" className="field" />
          {error && <p role="alert" className="text-sm text-ruby">{error}</p>}
          <div className="flex justify-end">
            <button className="btn btn-primary" disabled={pending || !body.trim()}>
              {pending ? "Enviando…" : "Comentar"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Referencia copiable (p. ej. para citarla a un agente: «trabaja en WEB-12»). */
function CopyRef({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="font-mono text-xs tracking-widest text-gold hover:underline"
      title="Copiar referencia"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? "Copiado ✓" : value}
      <span className="sr-only" role="status">{copied ? "Referencia copiada" : ""}</span>
    </button>
  );
}
