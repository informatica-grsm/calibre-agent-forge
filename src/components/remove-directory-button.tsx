"use client";

import { useState, useTransition } from "react";
import type { ActionState } from "@/app/actions";
import { Modal } from "@/components/modal";

export function RemoveDirectoryButton({ name, details, onRemoveAction }: {
  name: string;
  details?: string;
  onRemoveAction: () => Promise<ActionState>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <>
      <button className="btn h-8 text-xs text-ruby" onClick={() => { setError(undefined); setOpen(true); }}>
        Eliminar
      </button>
      <Modal open={open} onClose={() => { if (!pending) setOpen(false); }} title={`Eliminar a ${name}`}>
        <div className="space-y-3">
          <p className="text-sm text-ink-2">Si no tiene historial, se eliminará de forma definitiva. Si ya tiene actividad, quedará archivado y conservará su historial.</p>
          {details && <p className="text-sm text-ink-2">{details}</p>}
          {error && <p role="alert" className="text-sm text-ruby">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button className="btn" disabled={pending} onClick={() => setOpen(false)}>Cancelar</button>
            <button className="btn btn-primary" disabled={pending} onClick={() => start(async () => {
              const result = await onRemoveAction();
              if (result?.ok) setOpen(false);
              else setError(result?.error ?? "No se pudo completar la operación");
            })}>{pending ? "Procesando…" : "Confirmar"}</button>
          </div>
        </div>
      </Modal>
    </>
  );
}
