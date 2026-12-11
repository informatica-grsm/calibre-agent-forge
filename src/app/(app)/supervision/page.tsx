import { notFound } from "next/navigation";
import { requireActor } from "@/core/session";
import { can } from "@/core/permissions";
import { listProjects } from "@/core/board";
import { getSupervision } from "@/core/dashboard";
import { SupervisionList } from "@/components/supervision-list";

/** Tablero de supervisión (COMPLETO-15): quién está trabajando en qué, en vivo. */
export default async function SupervisionPage() {
  const actor = await requireActor();
  if (!can.supervise(actor)) notFound();
  const [rows, projects] = await Promise.all([getSupervision(actor), listProjects(actor)]);

  return (
    <div className="space-y-6">
      <div>
        <p className="engraved">Supervisión</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">Quién está trabajando en qué</h1>
        <p className="mt-1 flex items-center gap-2 text-sm text-ink-2">
          <span className="h-1.5 w-1.5 rounded-full bg-lume" style={{ animation: "lume-pulse 2s ease-in-out infinite" }} aria-hidden />
          Una fila por agente o persona, con su actividad y última señal. Se actualiza en vivo con cada movimiento.
        </p>
      </div>
      <SupervisionList rows={rows} projects={projects.map((p) => ({ id: p.id, key: p.key, name: p.name }))} />
    </div>
  );
}
