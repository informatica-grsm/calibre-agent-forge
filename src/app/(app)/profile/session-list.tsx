"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { revokeOwnSessionAction } from "@/app/actions";
import { sessionDevice } from "@/lib/session-device";

type Session = { id: string; userAgent: string | null; createdAt: string; expiresAt: string; current: boolean };

export function SessionList({ sessions }: { sessions: Session[] }) {
  const router = useRouter();
  const [now, setNow] = useState(0);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);
  const active = sessions.filter(s => Date.parse(s.expiresAt) > now);
  return <>
    <ul className="divide-y divide-line-soft">
      {active.map(s => <li key={s.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
        <span className="min-w-0 flex-1">
          <span className="block">{sessionDevice(s.userAgent)}</span>
          <span className="block text-xs text-ink-3">Inicio: {new Date(s.createdAt).toLocaleString("es")} · Vence: {new Date(s.expiresAt).toLocaleString("es")}</span>
        </span>
        {s.current ? <span className="text-xs text-lume">Esta sesión</span> :
          <button className="btn h-8 text-xs" disabled={pending} onClick={() => start(async () => {
            setError("");
            const result = await revokeOwnSessionAction(s.id);
            if (result?.error) setError(result.error);
            else router.refresh();
          })}>Cerrar sesión</button>}
      </li>)}
    </ul>
    {!active.length && <p className="text-sm text-ink-3">No hay sesiones activas.</p>}
    {error && <p role="alert" className="text-sm text-ruby">{error}</p>}
  </>;
}
