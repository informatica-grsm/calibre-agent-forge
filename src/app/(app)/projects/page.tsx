import { requireReadyActor } from "@/core/session";
import { listAssignableUsers, listProjectsOverview } from "@/core/board";
import { can } from "@/core/permissions";
import { EmptyState } from "@/components/ui";
import { CreateProjectForm } from "./create-project-form";
import { ProjectsExplorer } from "./projects-explorer";

export default async function ProjectsPage() {
  const actor = await requireReadyActor();
  const [list, people] = await Promise.all([listProjectsOverview(actor), listAssignableUsers()]);
  const canCreate = can.createProject(actor);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="engraved">Proyectos</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Calibres en marcha</h1>
          <p className="mt-1 text-sm text-ink-2">Cada proyecto es un movimiento: sus fases, sus personas y los agentes que lo hacen avanzar.</p>
        </div>
        {canCreate && <CreateProjectForm people={people} defaultOwnerId={actor.id} />}
      </div>

      {list.length === 0 ? (
        <EmptyState title="No hay proyectos visibles">
          {canCreate ? "Crea el primero con el botón “Nuevo proyecto”." : "Cuando te asignen a un proyecto aparecerá aquí."}
        </EmptyState>
      ) : (
        <ProjectsExplorer
          projects={list}
          createCard={canCreate ? <CreateProjectForm people={people} defaultOwnerId={actor.id} variant="card" /> : undefined}
        />
      )}
    </div>
  );
}
