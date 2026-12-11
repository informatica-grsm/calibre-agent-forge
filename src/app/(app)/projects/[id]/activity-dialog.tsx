"use client";

import { useActionState, useEffect, useTransition } from "react";
import { deleteActivityAction, saveActivityAction } from "@/app/actions";
import { PRIORITIES } from "@/db/schema";
import { Modal } from "@/components/modal";
import { PHASE_COLOR, PHASE_LABEL, PriorityJewel } from "@/components/ui";
import { PeoplePicker } from "@/components/people-picker";
import type { BoardActivity, BoardColumn } from "./board";

const PRIORITY_TEXT = { P0: "P0 · Crítica", P1: "P1 · Alta", P2: "P2 · Media", P3: "P3 · Baja" } as const;

export function ActivityDialog({
  projectId,
  projectKey,
  activity,
  column,
  people,
  canEdit,
  canDelete = false,
  onClose,
  onDeleted,
}: {
  projectId: string;
  projectKey: string;
  activity?: BoardActivity;
  column?: BoardColumn;
  people: { id: string; name: string }[];
  canEdit: boolean;
  /** Only Admin and Super Admin can delete; QA edits but never deletes. */
  canDelete?: boolean;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const [state, action, pending] = useActionState(saveActivityAction, undefined);
  const [deleting, startDelete] = useTransition();

  useEffect(() => {
    if (state?.ok) onClose();
  }, [state, onClose]);

  const title = activity ? `${projectKey}-${activity.number}` : "Nueva actividad";

  if (!canEdit && activity) {
    return (
      <Modal open onClose={onClose} title={title} wide>
        <div className="space-y-4 px-3">
          <div className="flex items-center gap-3">
            <PriorityJewel priority={activity.priority} withLabel />
            {column && (
              <span className="text-xs" style={{ color: PHASE_COLOR[column.phase] }}>
                {column.name} · {PHASE_LABEL[column.phase]}
              </span>
            )}
          </div>
          <h3 className="text-xl font-medium">{activity.title}</h3>
          <Section label="Descripción" text={activity.description} />
          <Section label="Criterios de aceptación" text={activity.acceptanceCriteria} />
          <p className="text-sm text-ink-2">
            Asignados: {activity.assignees.length ? activity.assignees.map((x) => x.name).join(", ") : "Sin asignar"}
          </p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title={title} wide>
      <form action={action} className="space-y-4">
        <input type="hidden" name="projectId" value={projectId} />
        {activity && <input type="hidden" name="id" value={activity.id} />}
        <div>
          <label className="label" htmlFor="title">Título</label>
          <input id="title" name="title" required defaultValue={activity?.title} className="field" autoFocus />
        </div>
        <div>
          <label className="label" htmlFor="description">Descripción / contexto</label>
          <textarea id="description" name="description" rows={4} defaultValue={activity?.description} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="acceptanceCriteria">Criterios de aceptación</label>
          <textarea
            id="acceptanceCriteria"
            name="acceptanceCriteria"
            rows={3}
            defaultValue={activity?.acceptanceCriteria}
            placeholder={"- Los tests pasan\n- Se adjunta captura del resultado"}
            className="field font-mono text-sm"
          />
          <p className="mt-1 text-xs text-ink-3">Los agentes leerán esto para saber cuándo la tarea está terminada.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="priority">Prioridad</label>
            <select id="priority" name="priority" defaultValue={activity?.priority ?? "P2"} className="field">
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_TEXT[p]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="dueAt">Fecha límite</label>
            <input id="dueAt" name="dueAt" type="date" defaultValue={activity?.dueAt?.slice(0, 10)} className="field" />
          </div>
        </div>
        <PeoplePicker name="assigneeIds" legend="Asignados" people={people} selected={activity?.assignees.map((x) => x.id) ?? []} />
        {state?.error && <p role="alert" className="text-sm text-ruby">{state.error}</p>}
        <div className="flex items-center gap-2 pt-2">
          {activity && canDelete && (
            <button
              type="button"
              className="btn btn-ghost btn-danger"
              disabled={deleting}
              onClick={() => {
                if (!confirm(`¿Eliminar ${title}? Esta acción no se puede deshacer.`)) return;
                startDelete(async () => {
                  await deleteActivityAction(projectId, activity.id);
                  onClose();
                  onDeleted?.();
                });
              }}
            >
              Eliminar
            </button>
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Guardando…" : activity ? "Guardar" : "Crear actividad"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function Section({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="engraved mb-1">{label}</p>
      <p className="whitespace-pre-wrap text-sm text-ink-2">{text || "—"}</p>
    </div>
  );
}
