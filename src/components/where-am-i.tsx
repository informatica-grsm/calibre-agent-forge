"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "./icons";

/** Proyecto visible mínimo para ubicarse (lo carga el layout en servidor). */
export type WhereProject = { id: string; key: string; name: string };

/** Actividad mía en ejecución (Proceso), para el acceso directo del panel. */
export type WhereRunning = {
  id: string;
  number: number;
  title: string;
  phase: string;
  projectId: string;
  projectKey: string;
};

const PHASE_LABEL: Record<string, string> = { INICIO: "Inicio", PROCESO: "Proceso", REVISION: "Revisión", FIN: "Fin" };
const AREA_LABEL: Record<string, string> = {
  "/": "Panel",
  "/projects": "Proyectos",
  "/agents": "Agentes",
  "/reports": "Reportes",
  "/guide": "Manual",
  "/profile": "Mi perfil",
  "/users": "Usuarios",
};
const RECENTS_EVENT = "calibre:where-am-i-recents";

const recentKey = (userId: string) => `calibre.recent-projects:${userId}`;

/** Lee los proyectos recientes tolerando ausencia, corrupción o ids ya no visibles. */
function parseRecents(raw: string | null, validIds: Set<string>): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((x): x is string => typeof x === "string" && validIds.has(x)))].slice(0, 5);
  } catch {
    return [];
  }
}

const serverRecentsSnapshot = () => "";

/** Hammer drawn on the same thin-stroke grid as the brand gear; the head is lightly filled. */
function Hammer({ size = 22, animated = false }: { size?: number; animated?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" overflow="visible" aria-hidden>
      {animated && (
        <g className="anim-sparks" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" fill="none">
          <path d="M21.6 11.4l2.2-1.4M22 13.8h2.6M21.6 16.2l2.2 1.4M20.6 9.4l.6-1.8" />
        </g>
      )}
      {/* Rotates around the grip end so the head does the swinging, not the handle. */}
      <g transform="translate(2.4 2.4) scale(.8)">
        <g className={animated ? "anim-hammer" : undefined}>
          <g transform="rotate(38 12 12)" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
            <rect x="6.2" y="3" width="11.6" height="6" rx="1.5" strokeWidth="1.5" fill="currentColor" fillOpacity=".18" />
            <path d="M12 9v12" strokeWidth="2" />
            <path d="M9 6h6" strokeWidth="1" opacity=".6" />
          </g>
        </g>
      </g>
    </svg>
  );
}

/** Dial ring around the trigger: 36 ticks, the 12 main ones longer, like the dashboard dials. */
function DialTicks() {
  return (
    <svg className="pointer-events-none absolute inset-0" viewBox="0 0 48 48" aria-hidden>
      <circle cx="24" cy="24" r="23" fill="none" stroke="var(--gold-soft)" strokeWidth="1" />
      {Array.from({ length: 36 }).map((_, i) => (
        <line
          key={i}
          x1="24"
          y1={i % 3 === 0 ? 2.8 : 3.6}
          x2="24"
          y2="5"
          stroke="var(--ink-3)"
          strokeOpacity={i % 3 === 0 ? 0.65 : 0.3}
          strokeWidth={i % 3 === 0 ? 0.9 : 0.6}
          transform={`rotate(${i * 10} 24 24)`}
        />
      ))}
    </svg>
  );
}

const KEYCAP = "rounded border border-line-soft bg-bg-deep px-1.5 py-px font-mono text-[.65rem] text-ink-2";

/**
 * Widget flotante «¿Dónde estoy?»: botón con martillito siempre visible en las
 * pantallas autenticadas. El martillo golpetea solo si el usuario tiene
 * actividades en Proceso. Los datos (proyectos visibles y ejecuciones propias)
 * llegan por props desde el layout; aquí solo se lee la ruta y localStorage.
 */
export function WhereAmI({ projects, running, userId }: { projects: WhereProject[]; running: WhereRunning[]; userId: string }) {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const panelId = useId().replace(/:/g, "");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Al navegar se cierra (ajuste durante el render, como en MobileDock).
  const navNow = `${pathname}?${searchParams.toString()}`;
  const [seenNav, setSeenNav] = useState(navNow);
  if (seenNav !== navNow) {
    setSeenNav(navNow);
    if (open) setOpen(false);
  }

  // Proyecto actual desde la ruta /projects/[id] (el basePath no se concatena: ya viene aplicado).
  const segments = pathname.split("/").filter(Boolean);
  const projectsIdx = segments.indexOf("projects");
  const currentProjectId = projectsIdx >= 0 ? segments[projectsIdx + 1] : undefined;
  const currentProject = currentProjectId ? projects.find((p) => p.id === currentProjectId) : undefined;

  // Actividad abierta por URL (?a=<id>), si es una de las mías en Proceso.
  const openId = searchParams.get("a");
  const openActivity = openId ? running.find((r) => r.id === openId) : undefined;
  const hasRunning = running.length > 0;

  // Últimos proyectos visitados: se guardan al cambiar el proyecto de la ruta.
  useEffect(() => {
    if (!currentProjectId || !currentProject) return;
    try {
      const key = recentKey(userId);
      const parsed = parseRecents(window.localStorage.getItem(key), new Set(projects.map((p) => p.id)));
      const next = [currentProjectId, ...parsed.filter((id) => id !== currentProjectId)].slice(0, 5);
      if (next.join() !== parsed.join()) {
        window.localStorage.setItem(key, JSON.stringify(next));
        window.dispatchEvent(new Event(RECENTS_EVENT));
      }
    } catch {
      // Sin localStorage disponible: el widget sigue sin historial.
    }
  }, [currentProjectId, currentProject, projects, userId]);

  const subscribeRecents = useCallback((onChange: () => void) => {
    window.addEventListener("storage", onChange);
    window.addEventListener(RECENTS_EVENT, onChange);
    return () => {
      window.removeEventListener("storage", onChange);
      window.removeEventListener(RECENTS_EVENT, onChange);
    };
  }, []);
  const getRecentsSnapshot = useCallback(() => {
    try {
      return window.localStorage.getItem(recentKey(userId)) ?? "";
    } catch {
      return "";
    }
  }, [userId]);
  const rawRecents = useSyncExternalStore(subscribeRecents, getRecentsSnapshot, serverRecentsSnapshot);
  const recentProjects = useMemo(() => {
    const valid = new Set(projects.map((p) => p.id));
    return parseRecents(rawRecents || null, valid).flatMap((id) => {
      const p = projects.find((x) => x.id === id);
      return p ? [p] : [];
    });
  }, [rawRecents, projects]);

  // Cierre con clic fuera y con Esc (devolviendo el foco al botón).
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Capture phase + stop: Esc closes only this popover, not the activity panel behind it.
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  // Al abrir, el foco va al panel (navegable con teclado).
  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  // Atajo opcional: «g» seguida de «w» (sin modificadores y fuera de campos de texto).
  useEffect(() => {
    let armedAt = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (e.key === "g") {
        armedAt = Date.now();
        return;
      }
      if (e.key === "w" && armedAt && Date.now() - armedAt < 800) {
        armedAt = 0;
        setOpen((v) => !v);
        return;
      }
      armedAt = 0;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const linkClass = "group flex min-h-10 items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-lume-soft focus-visible:outline-2 focus-visible:outline-[var(--lume)]";
  const keyChip = "shrink-0 rounded-md border border-gold-soft px-1.5 py-0.5 font-mono text-[.7rem] tracking-wider text-gold";
  const heading = "engraved flex items-center gap-1.5 !text-[.62rem]";

  return (
    <div ref={rootRef} className={`fixed bottom-28 right-4 print:hidden lg:bottom-6 lg:right-6 ${open ? "z-[60]" : "z-40"}`}>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="¿Dónde estoy?"
          tabIndex={-1}
          className="plate absolute bottom-[calc(100%+12px)] right-0 w-[300px] max-w-[calc(100vw-2rem)] overflow-hidden border border-gold-soft shadow-lift focus:outline-none"
          style={{ animation: "sheet-in .22s cubic-bezier(.2,.9,.3,1.1)", transformOrigin: "bottom right" }}
        >
          <div className="flex items-center justify-between gap-2 border-b border-line-soft bg-bg-deep/60 px-4 py-2.5">
            <span className="engraved !text-[.65rem] !text-gold">¿Dónde estoy?</span>
            <span className="inline-flex items-center gap-1 text-[.65rem] text-ink-3">
              <kbd className={KEYCAP}>g</kbd>
              <kbd className={KEYCAP}>w</kbd>
            </span>
          </div>

          <div className="space-y-3.5 p-4">
            <section className="space-y-1.5">
              <h2 className={heading}><Icon name="folder" size={13} />Proyecto actual</h2>
              {currentProject ? (
                <p className="flex items-center gap-2 text-sm">
                  <span className={keyChip}>{currentProject.key}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{currentProject.name}</span>
                </p>
              ) : (
                <p className="text-sm text-ink-2">{AREA_LABEL[pathname] ?? "Calibre"}</p>
              )}
            </section>

            {openActivity && (
              <section className="space-y-1.5 border-t border-line-soft pt-3">
                <h2 className={heading}><Icon name="pulse" size={13} />Actividad abierta</h2>
                <p className="flex items-start gap-2 text-sm">
                  <span className={keyChip}>{openActivity.projectKey}-{openActivity.number}</span>
                  <span className="min-w-0 flex-1 font-medium leading-snug">{openActivity.title}</span>
                </p>
                <p className="text-xs text-ink-3">Fase: {PHASE_LABEL[openActivity.phase] ?? openActivity.phase}</p>
              </section>
            )}

            <section className="space-y-1 border-t border-line-soft pt-3">
              <h2 className={heading}><Icon name="pulse" size={13} />Trabajando ahora</h2>
              {hasRunning ? (
                <ul className="space-y-0.5">
                  {running.map((r) => (
                    <li key={r.id}>
                      <Link href={`/projects/${r.projectId}?a=${r.id}`} className={linkClass} onClick={() => setOpen(false)}>
                        <span className={keyChip}>{r.projectKey}-{r.number}</span>
                        <span className="min-w-0 flex-1 truncate text-left">{r.title}</span>
                        <Icon name="chevronRight" size={14} className="text-ink-3 group-hover:text-lume" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-3">No tienes trabajo en curso ahora mismo.</p>
              )}
            </section>

            {recentProjects.length > 0 && (
              <section className="space-y-1 border-t border-line-soft pt-3">
                <h2 className={heading}><Icon name="clock" size={13} />Recientes</h2>
                <ul className="space-y-0.5">
                  {recentProjects.map((p) => (
                    <li key={p.id}>
                      <Link href={`/projects/${p.id}`} className={linkClass} onClick={() => setOpen(false)}>
                        <span className={keyChip}>{p.key}</span>
                        <span className="min-w-0 flex-1 truncate text-left">{p.name}</span>
                        <Icon name="chevronRight" size={14} className="text-ink-3 group-hover:text-lume" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <p className="flex items-center justify-end gap-1.5 border-t border-line-soft bg-bg-deep/60 px-4 py-2 text-[.65rem] text-ink-3">
            <kbd className={KEYCAP}>Esc</kbd> para cerrar
          </p>
        </div>
      )}

      <button
        ref={buttonRef}
        type="button"
        aria-label="¿Dónde estoy?"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={panelId}
        title="¿Dónde estoy?"
        onClick={() => setOpen((v) => !v)}
        className="plate relative grid h-12 w-12 place-items-center rounded-full text-gold shadow-lift transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lume)]"
      >
        <DialTicks />
        <Hammer size={22} animated={hasRunning} />
        {hasRunning && (
          <span
            aria-hidden
            className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full px-1 font-mono text-[.65rem] font-semibold"
            style={{ background: "var(--gold)", color: "var(--bg)" }}
          >
            {running.length}
          </span>
        )}
      </button>
    </div>
  );
}
