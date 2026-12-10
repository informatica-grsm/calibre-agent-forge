"use client";

import { useActionState, useState, useTransition } from "react";
import { type ActionState, addColumnAction, deleteColumnAction, updateColumnAction } from "@/app/actions";
import { PHASES } from "@/db/schema";
import { Modal } from "@/components/modal";
import { PHASE_LABEL } from "@/components/ui";
import type { BoardColumn } from "./board";

export function AddColumnButton({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(async (prev: ActionState, f: FormData) => {
    const r = await addColumnAction(prev, f);
    if (r?.ok) setOpen(false);
    return r;
  }, undefined);

  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>
        + Columna
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Nueva columna">
        <form action={action} className="space-y-4">
          <input type="hidden" name="projectId" value={projectId} />
          <div>
            <label className="label" htmlFor="col-name">Nombre</label>
            <input id="col-name" name="name" required maxLength={40} placeholder="QA, Bloqueado…" className="field" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="col-phase">Fase</label>
              <select id="col-phase" name="phase" defaultValue="PROCESO" className="field">
                {PHASES.map((p) => (
                  <option key={p} value={p}>
                    {PHASE_LABEL[p]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="col-wip">Límite WIP</label>
              <input id="col-wip" name="wipLimit" type="number" min={1} placeholder="Sin límite" className="field" />
            </div>
          </div>
          <p className="text-xs text-ink-3">La fase define las reglas de movimiento y cómo cuenta en los reportes.</p>
          {state?.error && <p role="alert" className="text-sm text-ruby">{state.error}</p>}
          <div className="flex justify-end">
            <button className="btn btn-primary" disabled={pending}>
              {pending ? "Creando…" : "Crear columna"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function ColumnMenu({ projectId, column }: { projectId: string; column: BoardColumn }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(column.name);
  const [wip, setWip] = useState(column.wipLimit?.toString() ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await updateColumnAction(projectId, column.id, name, wip ? Number(wip) : null);
      if (r?.error) setError(r.error);
      else setOpen(false);
    });
  const remove = () =>
    start(async () => {
      if (!confirm(`¿Eliminar la columna "${column.name}"?`)) return;
      const r = await deleteColumnAction(projectId, column.id);
      if (r?.error) setError(r.error);
      else setOpen(false);
    });

  return (
    <>
      <button className="btn btn-ghost h-7 w-7 justify-center p-0 text-ink-3" onClick={() => setOpen(true)} aria-label={`Configurar columna ${column.name}`}>
        ⋯
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Columna · ${column.name}`}>
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor={`n-${column.id}`}>Nombre</label>
            <input id={`n-${column.id}`} value={name} onChange={(e) => setName(e.target.value)} className="field" />
          </div>
          <div>
            <label className="label" htmlFor={`w-${column.id}`}>Límite WIP</label>
            <input id={`w-${column.id}`} type="number" min={1} value={wip} onChange={(e) => setWip(e.target.value)} placeholder="Sin límite" className="field" />
          </div>
          <p className="text-xs text-ink-3">Fase: {PHASE_LABEL[column.phase]} (no editable)</p>
          {error && <p role="alert" className="text-sm text-ruby">{error}</p>}
          <div className="flex items-center gap-2">
            {!column.isDefault && (
              <button className="btn btn-ghost btn-danger" onClick={remove} disabled={pending}>
                Eliminar
              </button>
            )}
            <button className="btn btn-primary ml-auto" onClick={save} disabled={pending}>
              Guardar
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
