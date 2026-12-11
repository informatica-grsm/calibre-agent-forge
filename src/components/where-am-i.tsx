"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";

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

/** Martillito propio, mismo trazo fino que el engranaje de la marca. */
function Hammer({ size = 22, animated = false }: { size?: number; animated?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <g className={animated ? "anim-hammer" : undefined}>
        <rect x="2.6" y="6" width="10.5" height="5.4" rx="1.3" transform="rotate(-32 7.8 8.7)" fill="currentColor" />
        <line x1="10.6" y1="11.4" x2="19.6" y2="20" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        <path d="M3.4 4.4c1.2.4 2.3 1 3.1 1.9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </g>
    </svg>
  );
}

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
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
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

  const linkClass = "flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-lume-soft";

  return (
    <div ref={rootRef} className={`fixed bottom-20 right-4 print:hidden md:bottom-6 md:right-6 ${open ? "z-[60]" : "z-40"}`}>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="¿Dónde estoy?"
          tabIndex={-1}
          className="plate absolute bottom-[calc(100%+10px)] right-0 w-[280px] max-w-[calc(100vw-2rem)] p-4 shadow-lift focus:outline-none"
          style={{ animation: "sheet-in .22s cubic-bezier(.2,.9,.3,1.1)", transformOrigin: "bottom right" }}
        >
          <section className="space-y-1">
            <h2 className="engraved !text-[.6rem]">Proyecto actual</h2>
            {currentProject ? (
              <p className="text-sm">
                <span className="font-mono tracking-widest text-gold">{currentProject.key}</span>{" "}
                <span className="font-medium">{currentProject.name}</span>
              </p>
            ) : (
              <p className="text-sm text-ink-2">{AREA_LABEL[pathname] ?? "Calibre"}</p>
            )}
          </section>

          {openActivity && (
            <section className="mt-3.5 space-y-1 border-t border-line-soft pt-3">
              <h2 className="engraved !text-[.6rem]">Actividad abierta</h2>
              <p className="text-sm">
                <span className="font-mono text-xs text-gold">
                  {openActivity.projectKey}-{openActivity.number}
                </span>{" "}
                <span className="font-medium">{openActivity.title}</span>
              </p>
              <p className="text-xs text-ink-3">Fase: {PHASE_LABEL[openActivity.phase] ?? openActivity.phase}</p>
            </section>
          )}

          <section className="mt-3.5 space-y-1 border-t border-line-soft pt-3">
            <h2 className="engraved !text-[.6rem]">Ahora en Proceso</h2>
            {hasRunning ? (
              <ul className="space-y-0.5">
                {running.map((r) => (
                  <li key={r.id}>
                    <Link href={`/projects/${r.projectId}?a=${r.id}`} className={linkClass} onClick={() => setOpen(false)}>
                      <span className="shrink-0 font-mono text-xs text-gold">
                        {r.projectKey}-{r.number}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-left">{r.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-3">No tienes actividades en Proceso ahora mismo.</p>
            )}
          </section>

          {recentProjects.length > 0 && (
            <section className="mt-3.5 space-y-1 border-t border-line-soft pt-3">
              <h2 className="engraved !text-[.6rem]">Recientes</h2>
              <ul className="space-y-0.5">
                {recentProjects.map((p) => (
                  <li key={p.id}>
                    <Link href={`/projects/${p.id}`} className={linkClass} onClick={() => setOpen(false)}>
                      <span className="shrink-0 font-mono text-xs tracking-widest text-gold">{p.key}</span>
                      <span className="min-w-0 flex-1 truncate text-left">{p.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="mt-3.5 border-t border-line-soft pt-2.5 text-[.65rem] text-ink-3">
            Atajo: <span className="font-mono">g</span> + <span className="font-mono">w</span> · <span className="font-mono">Esc</span> para cerrar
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
        className="plate relative grid h-11 w-11 place-items-center rounded-full border border-gold-soft text-gold shadow-lift transition-transform hover:-translate-y-0.5"
      >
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
