"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { LiveEvent } from "@/core/realtime";
import { withBase } from "@/lib/base-path";
import { shouldNotifyAgentActivity } from "@/lib/agent-activity-notifications";
import { Gear } from "./ui";

type Status = "connecting" | "live" | "reconnecting";
type Ctx = { status: Status; pause: (on: boolean) => void; recent: LiveEvent[] };
const LiveContext = createContext<Ctx>({ status: "connecting", pause: () => {}, recent: [] });

const PHASE: Record<string, string> = { INICIO: "Inicio", PROCESO: "Proceso", REVISION: "Revisión", FIN: "Fin" };
const VERB: Record<string, string> = {
  "activity.created": "creó",
  "activity.updated": "editó",
  "activity.handover": "traspasó",
  "user.deactivated": "desactivó a un usuario",
  "activity.column_changed": "movió",
  "activity.phase_changed": "movió",
  "activity.claim": "empezó a trabajar en",
  "activity.release": "liberó",
  "activity.progress": "sigue trabajando en",
  "activity.session_started": "empezó a revisar o probar",
  "activity.session_ended": "terminó de revisar o probar en",
  "activity.submit": "terminó y envió a Revisión",
  "activity.approve": "aprobó",
  "activity.reject": "devolvió",
  "activity.reopen": "reabrió",
  "comment.created": "comentó en",
  "evidence.added": "adjuntó evidencia en",
  "evidence.removed": "quitó evidencia de",
  "project.created": "creó un proyecto",
  "project.members_changed": "cambió los asignados de un proyecto",
  "column.created": "creó una columna",
};

export function describeEvent(ev: LiveEvent) {
  const who = ev.agentName ? (ev.actorName ? `${ev.agentName} (${ev.actorName})` : ev.agentName) : (ev.actorName ?? "Sistema");
  const verb = VERB[ev.type] ?? ev.type;
  const what = ev.ref ? ` ${ev.ref}` : "";
  const phase = ev.toPhase && ev.fromPhase !== ev.toPhase && ev.type.startsWith("activity.") ? ` → ${PHASE[ev.toPhase] ?? ev.toPhase}` : "";
  return `${who} ${verb}${what}${phase}`;
}

/**
 * Abre una única conexión SSE por pestaña. Cada cambio relevante dispara un refresco
 * de los datos del servidor (agrupado), salvo mientras la interfaz está "en pausa"
 * (p. ej. arrastrando una tarjeta): entonces se aplica al terminar.
 */
export function LiveProvider({ actorId, children }: { actorId: string; children: React.ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>("connecting");
  const [recent, setRecent] = useState<LiveEvent[]>([]);
  const [toasts, setToasts] = useState<LiveEvent[]>([]);
  const paused = useRef(0);
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Cierre de cada toast con su restante: el hover/foco lo pausa y al salir se reanuda.
  const dismissTimers = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; expiresAt: number; remaining: number }>());

  const clearDismiss = useCallback((id: string) => {
    const entry = dismissTimers.current.get(id);
    if (entry) clearTimeout(entry.timer);
    dismissTimers.current.delete(id);
  }, []);

  const scheduleDismiss = useCallback(
    (id: string, delay = 6000) => {
      clearDismiss(id);
      const expiresAt = Date.now() + delay;
      const timerId = setTimeout(() => {
        setToasts((t) => t.filter((x) => x.id !== id));
        dismissTimers.current.delete(id);
      }, delay);
      dismissTimers.current.set(id, { timer: timerId, expiresAt, remaining: delay });
    },
    [clearDismiss],
  );

  const pauseDismiss = useCallback((id: string) => {
    const entry = dismissTimers.current.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.remaining = Math.max(0, entry.expiresAt - Date.now());
  }, []);

  const resumeDismiss = useCallback(
    (id: string) => {
      const entry = dismissTimers.current.get(id);
      if (entry) scheduleDismiss(id, Math.max(entry.remaining, 1000));
    },
    [scheduleDismiss],
  );

  const dismissToast = useCallback(
    (id: string) => {
      clearDismiss(id);
      setToasts((t) => t.filter((x) => x.id !== id));
    },
    [clearDismiss],
  );

  useEffect(
    () => () => {
      dismissTimers.current.forEach((e) => clearTimeout(e.timer));
      dismissTimers.current.clear();
    },
    [],
  );

  const flush = useCallback(() => {
    if (paused.current > 0) {
      pending.current = true;
      return;
    }
    pending.current = false;
    router.refresh();
  }, [router]);

  const pause = useCallback(
    (on: boolean) => {
      paused.current = Math.max(0, paused.current + (on ? 1 : -1));
      if (paused.current === 0 && pending.current) flush();
    },
    [flush],
  );

  useEffect(() => {
    const es = new EventSource(withBase("/api/events"));
    es.addEventListener("ready", () => setStatus("live"));
    es.onerror = () => setStatus("reconnecting");
    es.addEventListener("change", (e) => {
      const ev = JSON.parse((e as MessageEvent).data) as LiveEvent;
      setRecent((r) => [ev, ...r].slice(0, 30));
      if (ev.actorUserId !== actorId || shouldNotifyAgentActivity(ev, actorId)) {
        setToasts((t) => [ev, ...t].slice(0, 3));
        scheduleDismiss(ev.id);
      }
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 250);
    });
    return () => {
      es.close();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [actorId, flush, scheduleDismiss]);

  return (
    <LiveContext.Provider value={{ status, pause, recent }}>
      {children}
      {/* Avisos de cambios hechos por otras personas o agentes. La pila vive POR ENCIMA
          del martillito (widget bottom-20 en movil / bottom-6 en escritorio y 44px de
          alto en where-am-i.tsx) para no taparlo; al abrir su panel, el widget sube
          su z por encima de esta pila. Cada toast es interactivo: hover/foco pausa
          su cierre, el titulo se expande en hover y el clic va al detalle. */}
      <div className="pointer-events-none fixed bottom-44 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 lg:bottom-24 lg:right-6">
        {toasts.map((t) => {
          const target = t.projectId ? (t.activityId ? `/projects/${t.projectId}?a=${t.activityId}` : `/projects/${t.projectId}`) : null;
          const content = (
            <>
              <Gear size={18} className="anim-balance mt-0.5 shrink-0 text-lume" />
              <div className="min-w-0">
                <p className="leading-snug">{describeEvent(t)}</p>
                {t.title && (
                  <p className="line-clamp-1 text-xs text-ink-3 group-hover:line-clamp-none" title={t.title}>
                    {t.title}
                  </p>
                )}
              </div>
            </>
          );
          const props = {
            className: "plate group pointer-events-auto flex items-start gap-2.5 px-3.5 py-3 text-left text-sm shadow-lift",
            style: { animation: "toast-in .35s cubic-bezier(.2,.8,.2,1)" },
            onMouseEnter: () => pauseDismiss(t.id),
            onMouseLeave: () => resumeDismiss(t.id),
            onFocus: () => pauseDismiss(t.id),
            onBlur: () => resumeDismiss(t.id),
          } as const;
          return target ? (
            <Link key={t.id} href={target} onClick={() => dismissToast(t.id)} {...props}>
              {content}
            </Link>
          ) : (
            <div key={t.id} {...props}>
              {content}
            </div>
          );
        })}
      </div>
      {/* Anuncio accesible para lectores de pantalla */}
      <div className="sr-only" role="status" aria-live="polite">
        {toasts[0] ? describeEvent(toasts[0]) : ""}
      </div>
    </LiveContext.Provider>
  );
}

export const useLive = () => useContext(LiveContext);

/** Pausa los refrescos en vivo mientras `on` sea verdadero. */
export function usePauseLive(on: boolean) {
  const { pause } = useLive();
  useEffect(() => {
    if (!on) return;
    pause(true);
    return () => pause(false);
  }, [on, pause]);
}

export function LiveIndicator() {
  const { status } = useLive();
  const live = status === "live";
  return (
    <span
      className={`hidden items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[.6rem] tracking-widest sm:inline-flex ${live ? "border-[var(--lume)] text-lume" : "border-line text-warn"}`}
      title={live ? "Conectado: los cambios aparecen al instante" : "Reconectando con el servidor…"}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-lume" : "bg-warn"}`} style={live ? { animation: "lume-pulse 2s ease-in-out infinite" } : undefined} />
      {live ? "EN VIVO" : status === "connecting" ? "CONECTANDO" : "RECONECTANDO"}
    </span>
  );
}

/** Feed de los últimos cambios recibidos en esta sesión (complementa el historial del servidor). */
export function LiveFeed({ initial }: { initial: LiveEvent[] }) {
  const { recent } = useLive();
  const seen = new Set(recent.map((r) => r.id));
  const items = [...recent, ...initial.filter((i) => !seen.has(i.id))].slice(0, 15);
  return (
    <ol className="space-y-2.5">
      {items.length === 0 && <li className="py-4 text-center text-sm text-ink-3">Sin actividad reciente.</li>}
      {items.map((ev) => (
        <li key={ev.id} className="flex gap-2.5 text-sm">
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: ev.toPhase ? `var(--${{ INICIO: "steel", PROCESO: "lume", REVISION: "gold", FIN: "ok" }[ev.toPhase] ?? "ink-3"})` : "var(--ink-3)" }} aria-hidden />
          <div className="min-w-0">
            <p className="leading-snug">{describeEvent(ev)}</p>
            <p className="text-xs text-ink-3" suppressHydrationWarning>
              {new Date(ev.createdAt).toLocaleString("es", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
              {ev.title ? ` · ${ev.title}` : ""}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
