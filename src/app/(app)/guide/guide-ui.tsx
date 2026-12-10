"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { DialRing } from "@/components/ui";

/* ───────── Progreso de lectura (localStorage, por manual) ───────── */

const KEY = (manual: string) => `calibre:guide:${manual}`;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};
const read = (manual: string) => (typeof window === "undefined" ? "" : (localStorage.getItem(KEY(manual)) ?? ""));

export function useLearned(manual: string) {
  const raw = useSyncExternalStore(subscribe, () => read(manual), () => "");
  const learned = new Set(raw ? raw.split(",") : []);
  const toggle = (id: string) => {
    const next = new Set(learned);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    localStorage.setItem(KEY(manual), [...next].join(","));
    listeners.forEach((l) => l());
  };
  const reset = () => {
    localStorage.removeItem(KEY(manual));
    listeners.forEach((l) => l());
  };
  return { learned, toggle, reset };
}

type Chapter = { id: string; title: string };
const Ctx = createContext<{ manual: string; chapters: Chapter[] }>({ manual: "", chapters: [] });

/**
 * Estructura de un manual: índice lateral fijo con el progreso (esfera que se llena al marcar
 * capítulos como aprendidos) y el capítulo actual resaltado mientras se lee.
 */
export function GuideShell({ manual, chapters, children }: { manual: string; chapters: Chapter[]; children: React.ReactNode }) {
  const { learned, reset } = useLearned(manual);
  const [current, setCurrent] = useState(chapters[0]?.id);
  const done = chapters.filter((c) => learned.has(c.id)).length;

  useEffect(() => {
    const els = chapters.map((c) => document.getElementById(c.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setCurrent(vis[0].target.id);
      },
      { rootMargin: "-20% 0px -65% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [chapters]);

  return (
    <Ctx.Provider value={{ manual, chapters }}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[250px_minmax(0,1fr)]">
        <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <div className="plate p-4">
            <div className="flex items-center gap-3">
              <DialRing value={done} total={chapters.length} color="var(--gold)" size={46} />
              <div>
                <p className="font-mono text-lg leading-none">
                  {done}/{chapters.length}
                </p>
                <p className="engraved mt-1 !text-[.6rem]">{done === chapters.length ? "Manual dominado" : "Capítulos aprendidos"}</p>
              </div>
            </div>
            <nav aria-label="Capítulos" className="mt-4 hidden lg:block">
              <ol className="space-y-0.5">
                {chapters.map((c, i) => (
                  <li key={c.id}>
                    <a
                      href={`#${c.id}`}
                      aria-current={current === c.id ? "location" : undefined}
                      className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors ${current === c.id ? "bg-lume-soft text-ink" : "text-ink-2 hover:text-ink"}`}
                    >
                      <span
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border font-mono text-[.6rem] ${learned.has(c.id) ? "border-ok bg-ok text-plate" : current === c.id ? "border-gold text-gold" : "border-line text-ink-3"}`}
                        aria-hidden
                      >
                        {learned.has(c.id) ? "✓" : i + 1}
                      </span>
                      <span className="leading-snug">{c.title}</span>
                      {learned.has(c.id) && <span className="sr-only">(aprendido)</span>}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
            {done > 0 && (
              <button type="button" onClick={reset} className="mt-3 hidden text-[.7rem] text-ink-3 hover:text-ink hover:underline lg:block">
                Reiniciar progreso
              </button>
            )}
          </div>
          {/* Índice compacto en móvil */}
          <nav aria-label="Capítulos" className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:hidden">
            {chapters.map((c, i) => (
              <a key={c.id} href={`#${c.id}`} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${learned.has(c.id) ? "border-ok text-ok" : "border-line text-ink-2"}`}>
                {learned.has(c.id) ? "✓" : i + 1} · {c.title}
              </a>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 space-y-8">{children}</div>
      </div>
    </Ctx.Provider>
  );
}

/** Capítulo: número grabado, título y botón para marcarlo como aprendido. */
export function Chapter({ id, kicker, title, children }: { id: string; kicker?: string; title: string; children: React.ReactNode }) {
  const { manual, chapters } = useContext(Ctx);
  const { learned, toggle } = useLearned(manual);
  const i = chapters.findIndex((c) => c.id === id);
  const next = chapters[i + 1];
  const done = learned.has(id);
  return (
    <section id={id} className="plate relative scroll-mt-24 overflow-hidden p-6 sm:p-8" aria-labelledby={`${id}-t`}>
      <span className="pointer-events-none absolute -right-2 -top-6 select-none font-mono text-[7rem] font-semibold leading-none text-line-soft" aria-hidden>
        {String(i + 1).padStart(2, "0")}
      </span>
      <div className="relative">
        <p className="engraved">{kicker ?? `Capítulo ${i + 1}`}</p>
        <h2 id={`${id}-t`} className="mt-1 text-2xl font-semibold tracking-tight">
          {title}
        </h2>
        <div className="guide-prose mt-5 space-y-4 text-[.95rem] leading-relaxed text-ink-2">{children}</div>
        <div className="mt-7 flex flex-wrap items-center gap-3 border-t border-line-soft pt-5">
          <button
            type="button"
            onClick={() => toggle(id)}
            aria-pressed={done}
            className={`btn ${done ? "border-ok text-ok" : "btn-primary"}`}
          >
            {done ? "✓ Aprendido" : "Marcar como aprendido"}
          </button>
          {next && (
            <a href={`#${next.id}`} className="text-sm text-lume hover:underline">
              Siguiente: {next.title} →
            </a>
          )}
          {!next && (
            <Link href="/guide" className="text-sm text-lume hover:underline">
              Volver a los manuales →
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

/** Bloque de código con botón de copiar. */
export function Code({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-[#141820] text-[#e6e2d6]">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5">
        <span className="font-mono text-[.65rem] uppercase tracking-widest text-[#9aa3b2]">{label ?? "código"}</span>
        <button
          type="button"
          className="rounded px-2 py-0.5 text-[.7rem] text-[#9aa3b2] hover:bg-white/10 hover:text-white"
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copiado ✓" : "Copiar"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[.8rem] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/** Pestañas accesibles (para elegir cliente MCP, rol, etc.). */
export function Tabs({ tabs, initial, label }: { tabs: { id: string; label: string; content: React.ReactNode }[]; initial?: string; label: string }) {
  const [tab, setTab] = useState(initial ?? tabs[0].id);
  return (
    <div>
      <div role="tablist" aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-sm transition-colors ${tab === t.id ? "border-gold bg-plate text-ink shadow-sm" : "border-transparent text-ink-3 hover:text-ink"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" id={`panel-${t.id}`} aria-labelledby={`tab-${t.id}`} hidden={tab !== t.id} className="space-y-3">
          {t.content}
        </div>
      ))}
    </div>
  );
}

/** Progreso de un manual para la portada. */
export function ManualProgress({ manual, total }: { manual: string; total: number }) {
  const { learned } = useLearned(manual);
  const n = Math.min(total, learned.size);
  return (
    <span className="flex items-center gap-2 text-xs text-ink-2">
      <span className="flex gap-1" aria-hidden>
        {Array.from({ length: total }).map((_, i) => (
          <span key={i} className={`h-1.5 w-3 rounded-full ${i < n ? "bg-gold" : "bg-line"}`} />
        ))}
      </span>
      {n === 0 ? "Sin empezar" : n === total ? "Completado ✓" : `${n} de ${total}`}
    </span>
  );
}
