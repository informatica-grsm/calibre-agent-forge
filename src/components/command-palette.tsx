"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { paletteSearchAction, signOutAction } from "@/app/actions";
import { PHASE_LABEL, PriorityJewel } from "./ui";
import type { Phase, Priority } from "@/db/schema";
import { SHORTCUTS } from "./shortcuts";

type Item = { id: string; group: string; label: string; hint?: string; icon?: React.ReactNode; run: () => void };

const toggleTheme = () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("theme", next);
};

/**
 * Paleta de comandos (Ctrl/Cmd + K): navegar, buscar actividades y proyectos, cambiar el tema.
 * Patrón ARIA combobox + listbox; operable solo con teclado.
 */
export function CommandPalette({ nav }: { nav: { href: string; label: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [results, setResults] = useState<Awaited<ReturnType<typeof paletteSearchAction>>>({ activities: [], projects: [] });
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("open-command-palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("open-command-palette", onOpen);
    };
  }, []);

  // Búsqueda en el servidor con espera breve entre teclas
  useEffect(() => {
    if (!open || q.trim().length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      const r = await paletteSearchAction(q);
      if (!cancelled) {
        setResults(r);
        setLoading(false);
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open]);

  const close = () => {
    setOpen(false);
    setQ("");
    setSel(0);
    setResults({ activities: [], projects: [] });
  };
  const go = (href: string) => () => {
    close();
    router.push(href);
  };

  const items = useMemo<Item[]>(() => {
    const lower = q.trim().toLowerCase();
    const match = (s: string) => !lower || s.toLowerCase().includes(lower);
    const searching = lower.length >= 2;
    return [
      ...(searching
        ? results.activities.map((a) => ({
            id: `a-${a.id}`,
            group: "Actividades",
            label: a.title,
            hint: `${a.projectKey}-${a.number} · ${PHASE_LABEL[a.phase as Phase]}`,
            icon: <PriorityJewel priority={a.priority as Priority} />,
            run: go(`/projects/${a.projectId}?a=${a.id}`),
          }))
        : []),
      ...(searching
        ? results.projects.map((p) => ({ id: `p-${p.id}`, group: "Proyectos", label: p.name, hint: p.key, run: go(`/projects/${p.id}`) }))
        : []),
      ...nav.filter((n) => match(n.label) || match("ir a")).map((n) => ({ id: `n-${n.href}`, group: "Ir a", label: n.label, hint: n.href, run: go(n.href) })),
      ...[{ id: "theme", group: "Acciones", label: "Cambiar modo claro / oscuro", run: () => { toggleTheme(); close(); } }].filter((x) => match(x.label) || match("tema")),
      // Salir sigue disponible en toda anchura, aunque la cabecera compacta lo oculte.
      ...[{ id: "signout", group: "Acciones", label: "Cerrar sesión", run: () => { close(); void signOutAction(); } }].filter((x) => match(x.label) || match("salir")),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, results, nav]);

  const current = Math.min(sel, Math.max(0, items.length - 1));
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [current, listId]);

  if (!open) return null;
  let lastGroup = "";

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/30 px-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={close}>
      <div role="dialog" aria-modal="true" aria-label="Paleta de comandos" className="plate w-full max-w-xl overflow-hidden shadow-lift" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-4">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-ink-3" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              const keys: Record<string, () => void> = {
                ArrowDown: () => setSel((s) => Math.min(items.length - 1, s + 1)),
                ArrowUp: () => setSel((s) => Math.max(0, s - 1)),
                Enter: () => items[current]?.run(),
                Escape: close,
              };
              if (keys[e.key]) {
                e.preventDefault();
                keys[e.key]();
              }
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={items.length ? `${listId}-${current}` : undefined}
            placeholder="Busca WEB-12, una actividad, un proyecto o una página…"
            className="h-12 flex-1 bg-transparent text-sm !outline-none placeholder:text-ink-3"
          />
          {loading && <span className="text-xs text-ink-3">buscando…</span>}
          <kbd className="rounded border border-line px-1.5 font-mono text-[.65rem] text-ink-3">Esc</kbd>
        </div>

        <ul id={listId} role="listbox" aria-label="Resultados" className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-3">Sin resultados.</li>}
          {items.map((it, i) => {
            const header = it.group !== lastGroup;
            lastGroup = it.group;
            return (
              <li key={it.id} role="presentation">
                {header && <p className="engraved px-3 pb-1 pt-2 !text-[.6rem]">{it.group}</p>}
                <div
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === current}
                  onMouseMove={() => setSel(i)}
                  onClick={it.run}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm ${i === current ? "bg-lume-soft" : ""}`}
                >
                  {it.icon}
                  <span className="flex-1 truncate">{it.label}</span>
                  {it.hint && <span className="font-mono text-xs text-ink-3">{it.hint}</span>}
                </div>
              </li>
            );
          })}
        </ul>

        {!q && (
          <div className="border-t border-line px-4 py-3">
            <p className="engraved mb-2 !text-[.6rem]">Atajos de teclado</p>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              {SHORTCUTS.map(([k, d]) => (
                <div key={k} className="flex items-center justify-between gap-2">
                  <dt className="text-ink-2">{d}</dt>
                  <dd>
                    <kbd className="rounded border border-line px-1.5 font-mono text-[.65rem]">{k}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    </div>
  );
}

/** Botón visible en la cabecera para quien no conoce el atajo. */
export function PaletteButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("open-command-palette"))}
      className="hidden items-center gap-2 rounded-lg border border-line px-2.5 py-1 text-xs text-ink-3 hover:text-ink md:flex"
      aria-label="Abrir paleta de comandos (Ctrl + K)"
    >
      Buscar…
      <kbd className="hidden rounded border border-line px-1 font-mono text-[.6rem] xl:inline">Ctrl K</kbd>
    </button>
  );
}
