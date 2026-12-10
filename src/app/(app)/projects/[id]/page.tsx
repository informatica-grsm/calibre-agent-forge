import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActor } from "@/core/session";
import { getBoard, listAssignableUsers } from "@/core/board";
import { can, DomainError } from "@/core/permissions";
import { Board } from "./board";
import { MembersButton } from "./members-button";
import { ActivityPanel } from "./activity-panel";
import { getActivityDetail } from "@/core/workflow";

export default async function ProjectBoardPage({ params, searchParams }: PageProps<"/projects/[id]">) {
  const { id } = await params;
  const { a: openId } = await searchParams;
  const actor = await requireActor();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  let data;
  try {
    data = await getBoard(actor, id);
  } catch (e) {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const people = await listAssignableUsers();
  const { project, columns, activities, members } = data;

  // Panel de detalle abierto por URL (?a=<id>): enlazable y compatible con "atrás" del navegador.
  let detail = null;
  if (typeof openId === "string" && /^[0-9a-f-]{36}$/i.test(openId)) {
    try {
      detail = await getActivityDetail(actor, openId);
      if (detail.activity.projectId !== project.id) detail = null;
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
    }
  }
  const boardColumns = columns.map((c) => ({ id: c.id, name: c.name, phase: c.phase, wipLimit: c.wipLimit, isDefault: c.isDefault }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/projects" className="engraved hover:text-ink">
            ← Proyectos
          </Link>
          <h1 className="mt-1 flex items-baseline gap-3 text-3xl font-semibold tracking-tight">
            <span className="font-mono text-lg tracking-widest text-gold">{project.key}</span>
            {project.name}
          </h1>
          {project.description && <p className="mt-1 max-w-2xl text-sm text-ink-2">{project.description}</p>}
          <p className="mt-1 text-xs text-ink-3">Encargado: {project.owner.name}</p>
        </div>
        <MembersButton projectId={project.id} members={members} people={people} canEdit={can.editProject(actor)} />
      </div>

      <Board
        projectId={project.id}
        projectKey={project.key}
        columns={boardColumns}
        activities={activities.map((a) => ({
          ...a,
          dueAt: a.dueAt ? a.dueAt.toISOString() : null,
          updatedAt: a.updatedAt.toISOString(),
        }))}
        people={people}
        actor={actor}
        perms={{
          createActivity: can.createActivity(actor),
          editActivity: can.editActivity(actor),
          configureColumns: can.configureColumns(actor),
        }}
      />

      {detail && <ActivityPanel key={detail.activity.id} projectId={project.id} detail={detail} columns={boardColumns} people={people} actor={actor} />}
    </div>
  );
}
