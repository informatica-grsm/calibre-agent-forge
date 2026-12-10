import Link from "next/link";
import { Gear, PHASE_COLOR, PHASE_LABEL } from "@/components/ui";
import type { Phase } from "@/db/schema";

const TONE = {
  tip: { border: "var(--lume)", label: "Consejo", icon: "✦" },
  warn: { border: "var(--warn)", label: "Atención", icon: "⚠" },
  rule: { border: "var(--gold)", label: "Regla", icon: "◆" },
} as const;

export function Callout({ tone = "tip", title, children }: { tone?: keyof typeof TONE; title?: string; children: React.ReactNode }) {
  const t = TONE[tone];
  return (
    <div className="rounded-xl border border-line bg-bg/50 p-4" style={{ borderLeft: `3px solid ${t.border}` }}>
      <p className="mb-1 flex items-center gap-2 text-sm font-medium text-ink">
        <span style={{ color: t.border }} aria-hidden>
          {t.icon}
        </span>
        {title ?? t.label}
      </p>
      <div className="text-sm text-ink-2">{children}</div>
    </div>
  );
}

/** Lista de pasos numerados con línea de tiempo vertical. */
export function Steps({ items }: { items: { title: string; body: React.ReactNode; href?: string; cta?: string }[] }) {
  return (
    <ol className="relative space-y-5 border-l border-dashed border-line pl-7">
      {items.map((s, i) => (
        <li key={i} className="relative">
          <span className="absolute -left-[42px] top-0 grid h-7 w-7 place-items-center rounded-full border border-gold bg-plate font-mono text-xs text-gold">{i + 1}</span>
          <p className="font-medium text-ink">{s.title}</p>
          <div className="mt-1 text-sm">{s.body}</div>
          {s.href && (
            <Link href={s.href} className="mt-2 inline-block text-sm text-lume hover:underline">
              {s.cta ?? "Ir ahora"} →
            </Link>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Diagrama: agente → token → MCP → Calibre (en nombre de su responsable). */
export function ConnectionDiagram() {
  const box = "flex flex-col items-center gap-2 rounded-xl border border-line bg-plate px-3 py-4 text-center";
  const arrow = (label: string) => (
    <div className="flex flex-col items-center justify-center gap-1 px-1 text-[.65rem] text-ink-3 sm:flex-1">
      <span className="font-mono">{label}</span>
      <svg className="hidden sm:block" width="100%" height="10" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden>
        <line x1="0" y1="5" x2="94" y2="5" stroke="var(--gold)" strokeWidth="1" strokeDasharray="3 3" />
        <path d="M92 1 L100 5 L92 9" fill="none" stroke="var(--gold)" strokeWidth="1" />
      </svg>
      <span className="sm:hidden" aria-hidden>↓</span>
    </div>
  );
  return (
    <figure className="rounded-2xl border border-line-soft bg-bg/40 p-4">
      <div className="flex flex-col items-stretch sm:flex-row sm:items-center">
        <div className={box}>
          <span className="text-2xl" aria-hidden>🤖</span>
          <span className="text-sm font-medium text-ink">Tu agente</span>
          <span className="text-[.7rem] text-ink-3">Claude Code, Codex, OpenCode…</span>
        </div>
        {arrow("Bearer kbn_…")}
        <div className={box}>
          <Gear size={26} className="anim-spin-slow text-gold" />
          <span className="text-sm font-medium text-ink">Servidor MCP</span>
          <span className="font-mono text-[.7rem] text-ink-3">/api/mcp</span>
        </div>
        {arrow("como tu responsable")}
        <div className={box}>
          <span className="flex gap-1" aria-hidden>
            {(["INICIO", "PROCESO", "REVISION", "FIN"] as Phase[]).map((p) => (
              <span key={p} className="h-5 w-2 rounded-sm" style={{ background: PHASE_COLOR[p] }} />
            ))}
          </span>
          <span className="text-sm font-medium text-ink">Tablero</span>
          <span className="text-[.7rem] text-ink-3">todo queda en el historial</span>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-ink-3">El agente usa su token; el servidor comprueba sus permisos y actúa en nombre de la persona responsable.</figcaption>
    </figure>
  );
}

/** Máquina de estados con quién puede ejecutar cada paso. */
export function FlowDiagram({ highlightAdmin = false }: { highlightAdmin?: boolean }) {
  const phases: Phase[] = ["INICIO", "PROCESO", "REVISION", "FIN"];
  const steps = [
    { tool: "claim", who: "Asignado o Admin", note: "elige agente o trabajo humano" },
    { tool: "submit", who: "Asignado o Admin", note: "evidencia + resumen" },
    { tool: "approve", who: "Solo Admin", note: "visto bueno final", admin: true },
  ];
  return (
    <figure className="overflow-x-auto rounded-2xl border border-line-soft bg-bg/40 p-4">
      <div className="flex min-w-[560px] items-center">
        {phases.map((p, i) => (
          <div key={p} className="flex flex-1 items-center">
            <div className="flex w-24 shrink-0 flex-col items-center gap-1.5">
              <span className="grid h-12 w-12 place-items-center rounded-full border-2 bg-plate font-mono text-xs" style={{ borderColor: PHASE_COLOR[p], color: PHASE_COLOR[p] }}>
                {i + 1}
              </span>
              <span className="text-sm font-medium text-ink">{PHASE_LABEL[p]}</span>
            </div>
            {steps[i] && (
              <div className={`mx-1 flex flex-1 flex-col items-center rounded-lg px-1 py-1 text-center ${steps[i].admin && highlightAdmin ? "bg-gold-soft/40" : ""}`}>
                <span className="font-mono text-[.7rem] text-gold">{steps[i].tool} →</span>
                <span className="text-[.7rem] font-medium text-ink">{steps[i].who}</span>
                <span className="text-[.65rem] text-ink-3">{steps[i].note}</span>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 grid min-w-[560px] grid-cols-3 gap-2 text-center text-[.7rem] text-ink-3">
        <span>
          <span className="font-mono text-ink-2">← release</span> · Proceso vuelve a Inicio
        </span>
        <span>
          <span className="font-mono text-ruby">← reject</span> · Admin devuelve con motivo
        </span>
        <span>
          <span className="font-mono text-ink-2">↺ reopen</span> · Admin reabre lo terminado
        </span>
      </div>
      <figcaption className="mt-3 text-center text-xs text-ink-3">Nadie puede saltarse fases, ni siquiera un Admin: así el rastro de cada entrega queda completo.</figcaption>
    </figure>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-line bg-plate px-1.5 py-0.5 font-mono text-[.75rem] text-ink">{children}</kbd>;
}

export function Mono({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-line-soft px-1.5 py-0.5 font-mono text-[.82em] text-ink">{children}</code>;
}
