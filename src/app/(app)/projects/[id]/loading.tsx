import { Gear } from "@/components/ui";

/** Carga del tablero: columnas vacías con el mismo esqueleto que las reales. */
export default function Loading() {
  return (
    <div className="space-y-5" aria-busy="true">
      <div className="flex items-center gap-3">
        <Gear size={28} className="anim-spin-slow text-gold" />
        <span className="sr-only">Cargando tablero…</span>
        <div className="skeleton h-8 w-72" />
      </div>
      <div className="skeleton h-10 w-96 max-w-full" />
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="w-[300px] shrink-0 space-y-3">
            <div className="skeleton h-14" />
            {Array.from({ length: 3 - (i % 2) }).map((_, j) => (
              <div key={j} className="skeleton h-24" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
