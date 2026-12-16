"use client";

import { useEffect, useState } from "react";
import { sessionDevice } from "@/lib/session-device";

type Row = { id: string; name: string; email: string; userAgent: string | null; createdAt: string; expiresAt: string };
export function ActiveSessions({ sessions }: { sessions: Row[] }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);
  const active = sessions.filter(s => Date.parse(s.expiresAt) > now);
  return <><ul className="divide-y divide-line-soft">
    {active.map(s => <li key={s.id} className="flex flex-wrap gap-3 py-3 text-sm">
      <span className="min-w-0 flex-1">{s.name} · {s.email}<span className="block text-xs text-ink-3">{sessionDevice(s.userAgent)}</span></span>
      <span className="text-xs text-ink-3">Inicio: {new Date(s.createdAt).toLocaleString("es")} · Vence: {new Date(s.expiresAt).toLocaleString("es")}</span>
    </li>)}
  </ul>{!active.length && <p>No hay sesiones activas.</p>}</>;
}
