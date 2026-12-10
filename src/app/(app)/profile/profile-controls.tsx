"use client";

import { useActionState, useState, useSyncExternalStore, useTransition } from "react";
import { revokeOtherSessionsAction, updateProfileAction, type ActionState } from "@/app/actions";

export function NameForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState(async (p: ActionState, f: FormData) => updateProfileAction(p, f), undefined);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1">
        <label className="label" htmlFor="p-name">Nombre visible</label>
        <input id="p-name" name="name" defaultValue={name} required minLength={2} maxLength={80} className="field" />
      </div>
      <button className="btn" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
      {state?.error && <p role="alert" className="w-full text-sm text-ruby">{state.error}</p>}
      {state?.ok && <p role="status" className="w-full text-sm text-ok">Nombre actualizado.</p>}
    </form>
  );
}

export function RevokeSessions({ count }: { count: number }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  if (count === 0) return null;
  return (
    <button
      className="btn h-8 text-xs"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await revokeOtherSessionsAction();
          setDone(!!r?.ok);
        })
      }
    >
      {done ? "Sesiones cerradas ✓" : pending ? "Cerrando…" : `Cerrar las otras ${count}`}
    </button>
  );
}

const subscribe = (cb: () => void) => {
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => o.disconnect();
};

function setTheme(t: "light" | "dark") {
  document.documentElement.dataset.theme = t;
  localStorage.setItem("theme", t);
}

/** Selector de tema con la misma preferencia que el botón de la cabecera. */
export function ThemePicker() {
  const theme = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme ?? "light", () => "light");
  return (
    <div role="radiogroup" aria-label="Tema" className="grid grid-cols-2 gap-3">
      {(
        [
          ["light", "Esfera clara", "#f4f2ec", "#1b2330"],
          ["dark", "Esfera nocturna", "#14181f", "#5ef2d0"],
        ] as const
      ).map(([t, label, bg, fg]) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={theme === t}
          onClick={() => setTheme(t)}
          className={`flex items-center gap-3 rounded-xl border p-3 text-left text-sm transition-colors ${theme === t ? "border-lume bg-lume-soft" : "border-line hover:border-ink-3"}`}
        >
          <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden>
            <circle cx="17" cy="17" r="15" fill={bg} stroke="var(--line)" />
            {Array.from({ length: 12 }).map((_, i) => (
              <line key={i} x1="17" y1="4" x2="17" y2={i % 3 ? 6 : 7.5} stroke={fg} strokeWidth="1" transform={`rotate(${i * 30} 17 17)`} />
            ))}
            <line x1="17" y1="17" x2="17" y2="9" stroke={fg} strokeWidth="1.6" strokeLinecap="round" />
            <line x1="17" y1="17" x2="23" y2="17" stroke={fg} strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          {label}
        </button>
      ))}
    </div>
  );
}
