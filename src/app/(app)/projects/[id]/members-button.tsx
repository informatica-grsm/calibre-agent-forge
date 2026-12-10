"use client";

import { useState, useTransition } from "react";
import { setProjectMembersAction } from "@/app/actions";
import { Modal } from "@/components/modal";
import { PeoplePicker } from "@/components/people-picker";

export function MembersButton({
  projectId,
  members,
  people,
  canEdit,
}: {
  projectId: string;
  members: { id: string; name: string }[];
  people: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState(members.map((m) => m.id));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <>
      <button className="btn" onClick={() => setOpen(true)} aria-label={`${members.length} asignados al proyecto`}>
        <span className="flex -space-x-1.5" aria-hidden>
          {members.slice(0, 4).map((m) => (
            <span key={m.id} className="grid h-6 w-6 place-items-center rounded-full border border-line bg-bg font-mono text-[.65rem]">
              {m.name.slice(0, 1).toUpperCase()}
            </span>
          ))}
        </span>
        <span className="text-sm">{members.length} asignados</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Asignados al proyecto">
        {canEdit ? (
          <div className="space-y-4">
            <PeoplePicker legend="Personas" people={people} selected={ids} onChange={setIds} />
            <p className="text-xs text-ink-3">El encargado siempre forma parte del proyecto.</p>
            {error && <p role="alert" className="text-sm text-ruby">{error}</p>}
            <div className="flex justify-end">
              <button
                className="btn btn-primary"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await setProjectMembersAction(projectId, ids);
                    if (r?.error) setError(r.error);
                    else setOpen(false);
                  })
                }
              >
                Guardar
              </button>
            </div>
          </div>
        ) : (
          <ul className="space-y-1 px-3 text-sm">
            {members.map((m) => (
              <li key={m.id}>{m.name}</li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
