"use client";

import { useActionState, useState, useTransition } from "react";
import { type ActionState, createAgentAction, removeAgentAction, setAgentActiveAction } from "@/app/actions";
import { AGENT_KINDS } from "@/db/schema";
import { Modal } from "@/components/modal";
import { RemoveDirectoryButton } from "@/components/remove-directory-button";

const KIND_LABEL: Record<(typeof AGENT_KINDS)[number], string> = {
  codex: "Codex",
  claude: "Claude",
  opencode: "OpenCode",
  minimax: "MiniMax",
  hermes: "Hermes",
  other: "Otro",
};

export function CreateAgentForm({ people, defaultOwnerId }: { people: { id: string; name: string }[]; defaultOwnerId: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(async (prev: ActionState, f: FormData) => {
    const r = await createAgentAction(prev, f);
    if (r?.ok) setOpen(false);
    return r;
  }, undefined);

  return (
    <>
      <button className="btn btn-primary" onClick={() => setOpen(true)}>
        + Registrar agente
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Registrar agente">
        <form action={action} className="space-y-4">
          <div>
            <label className="label" htmlFor="ag-name">Nombre</label>
            <input id="ag-name" name="name" required placeholder="Claude Code · backend" className="field" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="ag-kind">Tipo</label>
              <select id="ag-kind" name="kind" defaultValue="claude" className="field">
                {AGENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="ag-model">Modelo por defecto</label>
              <input id="ag-model" name="defaultModel" placeholder="claude-opus-5-5" className="field font-mono text-sm" />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="ag-owner">Responsable humano</label>
            <select id="ag-owner" name="ownerUserId" defaultValue={defaultOwnerId} className="field" disabled={people.length === 1}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-ink-3">El agente nunca tendrá más permisos que su responsable. Después podrás generarle tokens de acceso por MCP.</p>
          {state?.error && <p role="alert" className="text-sm text-ruby">{state.error}</p>}
          <div className="flex justify-end">
            <button className="btn btn-primary" disabled={pending}>
              {pending ? "Registrando…" : "Registrar"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function AgentToggle({ id, active }: { id: string; active: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button className="btn h-8 text-xs" disabled={pending} onClick={() => start(async () => void (await setAgentActiveAction(id, !active)))}>
      {active ? "Desactivar" : "Activar"}
    </button>
  );
}

export function AgentRemoveButton({ id, name }: { id: string; name: string }) {
  return <RemoveDirectoryButton name={name} onRemoveAction={() => removeAgentAction(id)} />;
}
