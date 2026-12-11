import type { Phase, Priority } from "@/db/schema";

export const PHASE_LABEL: Record<Phase, string> = {
  INICIO: "Inicio",
  PROCESO: "Proceso",
  REVISION: "Revisión",
  FIN: "Fin",
};

/** Color de cada fase (variables del tema). */
export const PHASE_COLOR: Record<Phase, string> = {
  INICIO: "var(--steel)",
  PROCESO: "var(--lume)",
  REVISION: "var(--gold)",
  FIN: "var(--ok)",
};

/** Qué está haciendo quien trabaja en la actividad (gerundio para la etiqueta, frase para el detalle). */
export const RUN_KIND_LABEL = { work: "Ejecutando", review: "Revisando", qa: "Probando" } as const;
export const RUN_KIND_BY = { work: "En ejecución por", review: "En revisión por", qa: "En pruebas por" } as const;
export type RunKindName = keyof typeof RUN_KIND_LABEL;

export const ROLE_LABEL = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  QA: "QA",
  VIEWER: "Visor",
  WORKER: "Trabajador",
} as const;

const PRIORITY_META: Record<Priority, { label: string; color: string }> = {
  P0: { label: "Crítica", color: "var(--ruby)" },
  P1: { label: "Alta", color: "var(--warn)" },
  P2: { label: "Media", color: "var(--steel)" },
  P3: { label: "Baja", color: "var(--ink-3)" },
};

/**
 * "Joya" de prioridad: la forma cambia además del color,
 * así la prioridad no depende solo del color (accesibilidad).
 */
export function PriorityJewel({ priority, withLabel = false }: { priority: Priority; withLabel?: boolean }) {
  const { label, color } = PRIORITY_META[priority];
  const shape =
    priority === "P0" ? (
      <path d="M6 0.8 11.2 6 6 11.2 0.8 6Z" fill={color} />
    ) : priority === "P1" ? (
      <path d="M6 1 11 10.5H1Z" fill={color} />
    ) : priority === "P2" ? (
      <circle cx="6" cy="6" r="4.6" fill={color} />
    ) : (
      <circle cx="6" cy="6" r="4" fill="none" stroke={color} strokeWidth="1.6" />
    );
  return (
    <span className="inline-flex items-center gap-1.5" title={`Prioridad ${priority} · ${label}`}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
        {shape}
        {priority !== "P3" && <path d="M4 4.2 6 3l2 1.2" stroke="#ffffff99" strokeWidth=".8" fill="none" />}
      </svg>
      <span className={withLabel ? "text-xs text-ink-2" : "sr-only"}>
        {priority} {withLabel && `· ${label}`}
      </span>
    </span>
  );
}

/**
 * Anillo tipo esfera de reloj: muestra un valor sobre un total con marcas de minutos.
 */
export function DialRing({
  value,
  total,
  color = "var(--lume)",
  size = 44,
  label,
}: {
  value: number;
  total: number;
  color?: string;
  size?: number;
  label?: string;
}) {
  const r = 16;
  const c = 2 * Math.PI * r;
  const pct = total > 0 ? Math.min(1, value / total) : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" role="img" aria-label={label ?? `${value} de ${total}`}>
      {Array.from({ length: 60 }).map((_, i) => (
        <line
          key={i}
          x1="20"
          y1={i % 5 === 0 ? 1.2 : 2}
          x2="20"
          y2="3.4"
          stroke="var(--ink-3)"
          strokeOpacity={i % 5 === 0 ? 0.7 : 0.3}
          strokeWidth={i % 5 === 0 ? 0.7 : 0.4}
          transform={`rotate(${i * 6} 20 20)`}
        />
      ))}
      <circle cx="20" cy="20" r={r} fill="none" stroke="var(--line)" strokeWidth="2.4" />
      <circle
        cx="20"
        cy="20"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray={`${pct * c} ${c}`}
        transform="rotate(-90 20 20)"
        style={{ transition: "stroke-dasharray .6s cubic-bezier(.2,.8,.2,1)" }}
      />
      <text x="20" y="23.5" textAnchor="middle" fontSize="10" fontFamily="var(--font-code)" fill="var(--ink)">
        {value}
      </text>
    </svg>
  );
}

/** Engranaje decorativo (marca). */
export function Gear({ size = 28, className = "", teeth = 12 }: { size?: number; className?: string; teeth?: number }) {
  const pts: string[] = [];
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const rad = i % 2 === 0 ? 11 : 9;
    const a2 = a + Math.PI / (teeth * 2);
    pts.push(`${12 + rad * Math.cos(a)},${12 + rad * Math.sin(a)}`);
    pts.push(`${12 + rad * Math.cos(a2)},${12 + rad * Math.sin(a2)}`);
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
      <polygon points={pts.join(" ")} fill="none" stroke="currentColor" strokeWidth=".9" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="5.5" fill="none" stroke="currentColor" strokeWidth=".8" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      {[0, 60, 120].map((d) => (
        <line key={d} x1="12" y1="6.5" x2="12" y2="17.5" stroke="currentColor" strokeWidth=".6" transform={`rotate(${d} 12 12)`} />
      ))}
    </svg>
  );
}

export function Screws() {
  return (
    <>
      <span className="screw absolute left-2 top-2" aria-hidden />
      <span className="screw absolute right-2 top-2" aria-hidden />
    </>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="plate relative flex flex-col items-center gap-3 px-6 py-14 text-center">
      <Gear size={48} className="anim-spin-slow text-gold-soft" />
      <p className="text-lg font-medium">{title}</p>
      {children && <div className="max-w-md text-sm text-ink-2">{children}</div>}
    </div>
  );
}
