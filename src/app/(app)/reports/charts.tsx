"use client";

import { useState } from "react";

type Day = { day: string; created: number; completed: number };

const SERIES = [
  { key: "created", label: "Creadas", color: "var(--series-2)" },
  { key: "completed", label: "Terminadas", color: "var(--series-1)" },
] as const;

const shortDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("es", { day: "2-digit", month: "short" });

/** Barras agrupadas por día (creadas vs terminadas) con tooltip por día y vista de tabla. */
export function ThroughputChart({ data }: { data: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const W = 760,
    H = 220,
    padL = 30,
    padB = 24,
    padT = 10;
  const max = Math.max(1, ...data.flatMap((d) => [d.created, d.completed]));
  const step = max <= 5 ? 1 : Math.ceil(max / 4);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  const plotW = W - padL - 4;
  const plotH = H - padB - padT;
  const slot = plotW / Math.max(1, data.length);
  const barW = Math.max(2, Math.min(14, (slot - 6) / 2));
  const y = (v: number) => padT + plotH - (v / top) * plotH;
  const labelEvery = Math.ceil(data.length / 8);
  const h = hover != null ? data[hover] : null;

  return (
    <figure>
      <div className="mb-2 flex flex-wrap items-center gap-4 text-xs text-ink-2">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
            {s.label}
          </span>
        ))}
        <button type="button" className="ml-auto text-xs text-lume hover:underline" onClick={() => setAsTable((v) => !v)}>
          {asTable ? "Ver gráfico" : "Ver como tabla"}
        </button>
      </div>
      {asTable ? (
        <div className="max-h-64 overflow-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-[var(--plate)] text-left text-xs text-ink-3">
              <tr>
                <th className="px-3 py-1.5 font-normal">Día</th>
                <th className="px-3 py-1.5 text-right font-normal">Creadas</th>
                <th className="px-3 py-1.5 text-right font-normal">Terminadas</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {data.map((d) => (
                <tr key={d.day} className="border-t border-line-soft">
                  <td className="px-3 py-1">{shortDay(d.day)}</td>
                  <td className="px-3 py-1 text-right">{d.created}</td>
                  <td className="px-3 py-1 text-right">{d.completed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Actividades creadas y terminadas por día" onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={W - 4} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth={1} />
                <text x={padL - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10} fill="var(--ink-3)" className="font-mono">
                  {t}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = padL + slot * i + slot / 2;
              return (
                <g key={d.day}>
                  {hover === i && <rect x={cx - slot / 2} y={padT} width={slot} height={plotH} fill="var(--lume-soft)" />}
                  {SERIES.map((s, j) => {
                    const v = d[s.key];
                    if (!v) return null;
                    const x = cx - barW - 1 + j * (barW + 2); // 2px de separación entre barras
                    const yy = y(v);
                    const r = Math.min(4, barW / 2, (y(0) - yy) / 2);
                    // Extremo redondeado arriba, recto sobre la línea base
                    return (
                      <path
                        key={s.key}
                        d={`M${x},${y(0)} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + barW - r} Q${x + barW},${yy} ${x + barW},${yy + r} V${y(0)} Z`}
                        fill={s.color}
                      />
                    );
                  })}
                  {i % labelEvery === 0 && (
                    <text x={cx} y={H - 6} textAnchor="middle" fontSize={10} fill="var(--ink-3)">
                      {shortDay(d.day)}
                    </text>
                  )}
                  {/* Zona sensible mayor que la marca */}
                  <rect x={cx - slot / 2} y={padT} width={slot} height={plotH + padB} fill="transparent" onMouseEnter={() => setHover(i)} />
                </g>
              );
            })}
            <line x1={padL} x2={W - 4} y1={y(0)} y2={y(0)} stroke="var(--line)" strokeWidth={1} />
          </svg>
          {h && hover != null && (
            <div
              className="plate pointer-events-none absolute top-2 z-10 px-3 py-2 text-xs shadow-lift"
              style={{ left: `clamp(0px, calc(${((padL + slot * hover + slot / 2) / W) * 100}% - 70px), calc(100% - 140px))`, width: 140 }}
            >
              <p className="mb-1 font-medium">{shortDay(h.day)}</p>
              {SERIES.map((s) => (
                <p key={s.key} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <span className="font-mono">{h[s.key]}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

/** Barras horizontales de una sola serie con etiqueta directa (tiempo medio por fase). */
export function PhaseBars({ rows }: { rows: { label: string; value: number | null; text: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value ?? 0));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[6rem_1fr_7rem] items-center gap-3 text-sm" title={`${r.n} tramo(s) medidos`}>
          <span className="text-ink-2">{r.label}</span>
          <span className="h-3 overflow-hidden rounded-r bg-line-soft" aria-hidden>
            <span className="block h-full rounded-r" style={{ width: `${((r.value ?? 0) / max) * 100}%`, background: "var(--series-1)", minWidth: r.value ? 3 : 0 }} />
          </span>
          <span className="text-right font-mono text-xs">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}
