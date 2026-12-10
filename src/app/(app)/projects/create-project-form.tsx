"use client";

import { useActionState, useState } from "react";
import { createProjectAction } from "@/app/actions";
import { Modal } from "@/components/modal";
import { PeoplePicker } from "@/components/people-picker";
import { Gear } from "@/components/ui";

export function CreateProjectForm({
  people,
  defaultOwnerId,
  variant = "button",
}: {
  people: { id: string; name: string }[];
  defaultOwnerId: string;
  variant?: "button" | "card";
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(createProjectAction, undefined);

  return (
    <>
      {variant === "card" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="group grid h-full min-h-[18rem] w-full place-items-center rounded-[14px] border border-dashed border-line p-6 text-center text-ink-3 transition-colors hover:border-gold hover:text-ink"
        >
          <span className="flex flex-col items-center gap-3">
            <span className="grid h-14 w-14 place-items-center rounded-full border border-line transition-colors group-hover:border-gold">
              <Gear size={28} className="transition-transform duration-700 group-hover:rotate-90 group-hover:text-gold" />
            </span>
            <span className="font-medium">Montar un nuevo calibre</span>
            <span className="max-w-[16rem] text-xs">Crea un proyecto: nacerá con sus cuatro fases listas para humanos y agentes.</span>
          </span>
        </button>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
          + Nuevo proyecto
        </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Nuevo proyecto">
        <form action={action} className="space-y-4">
          <div className="grid grid-cols-[110px_1fr] gap-3">
            <div>
              <label className="label" htmlFor="key">Clave</label>
              <input id="key" name="key" required maxLength={10} placeholder="WEB" className="field font-mono uppercase" />
            </div>
            <div>
              <label className="label" htmlFor="name">Nombre</label>
              <input id="name" name="name" required className="field" />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="description">Descripción</label>
            <textarea id="description" name="description" rows={3} className="field" />
          </div>
          <div>
            <label className="label" htmlFor="ownerId">Autor / encargado</label>
            <select id="ownerId" name="ownerId" defaultValue={defaultOwnerId} className="field">
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <PeoplePicker name="memberIds" legend="Asignados al proyecto" people={people} selected={[]} />
          <p className="text-xs text-ink-3">Se crean las columnas Inicio, Proceso, Revisión y Terminado.</p>
          {state?.error && <p role="alert" className="text-sm text-ruby">{state.error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Creando…" : "Crear proyecto"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
