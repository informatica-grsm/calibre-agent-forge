"use client";

import { useActionState, useState } from "react";
import { changePasswordAction, type ActionState } from "@/app/actions";

/** Puntuación 0..5: longitud, mayúsculas/minúsculas, números y símbolos. */
function strength(p: string) {
  let s = 0;
  if (p.length >= 10) s++;
  if (p.length >= 14) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^a-zA-Z0-9]/.test(p)) s++;
  return s;
}
const LEVEL = ["Muy débil", "Débil", "Aceptable", "Buena", "Fuerte", "Excelente"];

/** Indicador de «reserva de marcha»: cinco marcas que se encienden según la fortaleza. */
function PowerReserve({ value }: { value: string }) {
  const s = strength(value);
  const ok = value.length >= 10 && /[a-zA-Z]/.test(value) && /\d/.test(value);
  const color = s <= 1 ? "var(--ruby)" : s <= 2 ? "var(--warn)" : "var(--ok)";
  return (
    <div className="mt-2 flex items-center gap-3" aria-live="polite">
      <svg width="74" height="22" viewBox="0 0 74 22" aria-hidden>
        <path d="M4 18 A 33 33 0 0 1 70 18" fill="none" stroke="var(--line)" strokeWidth="1" />
        {Array.from({ length: 5 }).map((_, i) => {
          const a = Math.PI * (1 - (i + 0.5) / 5);
          const x1 = 37 + Math.cos(a) * 26, y1 = 21 - Math.sin(a) * 16;
          const x2 = 37 + Math.cos(a) * 33, y2 = 21 - Math.sin(a) * 20;
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={i < s ? color : "var(--line)"} strokeWidth="3" strokeLinecap="round" />;
        })}
      </svg>
      <span className="text-xs text-ink-2">
        {value ? LEVEL[s] : "Reserva de marcha"}
        {value && !ok && <span className="block text-ink-3">Mínimo 10 caracteres con letras y números</span>}
      </span>
    </div>
  );
}

export function PasswordForm({ submitLabel = "Cambiar contraseña", currentLabel = "Clave actual" }: { submitLabel?: string; currentLabel?: string }) {
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [state, action, pending] = useActionState(async (prev: ActionState, f: FormData) => {
    const r = await changePasswordAction(prev, f);
    if (r?.ok) {
      setNext("");
      setConfirm("");
    }
    return r;
  }, undefined);
  const type = show ? "text" : "password";

  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="label" htmlFor="pw-current">{currentLabel}</label>
        <input id="pw-current" name="current" type={type} required autoComplete="current-password" className="field" />
      </div>
      <div>
        <label className="label" htmlFor="pw-next">Nueva clave</label>
        <input id="pw-next" name="next" type={type} required minLength={10} autoComplete="new-password" className="field" value={next} onChange={(e) => setNext(e.target.value)} />
        <PowerReserve value={next} />
      </div>
      <div>
        <label className="label" htmlFor="pw-confirm">Repite la nueva clave</label>
        <input id="pw-confirm" name="confirm" type={type} required autoComplete="new-password" className="field" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={confirm !== "" && confirm !== next} />
        {confirm !== "" && confirm !== next && <p className="mt-1 text-xs text-ruby">No coincide</p>}
      </div>
      <label className="flex items-center gap-2 text-sm text-ink-2">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="accent-[var(--lume)]" />
        Mostrar claves
      </label>
      {state?.error && <p role="alert" className="text-sm text-ruby">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-ok">Clave actualizada. Se cerraron tus otras sesiones.</p>}
      <button className="btn btn-primary w-full justify-center" disabled={pending || !next || next !== confirm}>
        {pending ? "Guardando…" : submitLabel}
      </button>
    </form>
  );
}
