"use client";

import { useEffect, useState } from "react";

export function formatElapsed(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 1) return "ahora";
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h ${m % 60} min`;
  return `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`;
}

/** Hora actual que se refresca cada `ms` (para estados que dependen del tiempo). */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Tiempo transcurrido que se actualiza solo cada 30 s. */
export function Elapsed({ since, className = "" }: { since: string | Date; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const d = new Date(since);
  return (
    <time dateTime={d.toISOString()} className={className} suppressHydrationWarning>
      {formatElapsed(now - d.getTime())}
    </time>
  );
}
