"use client";

import { useActionState, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { withBase } from "@/lib/base-path";
import { recordDispatchAction, saveAgendaAction } from "./actions";

type EntryFields = {
  id?: string;
  personId: string;
  title: string;
  kind: "activity" | "meeting";
  day: string;
  time: string;
  notes: string;
  agreements: string;
};

export function AgendaEntryForm({ entry, people }: {
  entry: EntryFields;
  people?: { id: string; name: string }[];
}) {
  const [values, setValues] = useState({ ...entry, time: entry.time.slice(0, 5) });
  const [state, action, pending] = useActionState(saveAgendaAction.bind(null, entry.id), {});
  function update(event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
  }

  return (
    <form action={action} className="space-y-4">
      <fieldset disabled={pending} className="space-y-4">
        {people && (
          <label className="block"><span className="label">Persona</span>
            <select className="field" name="personId" value={values.personId} onChange={update} required>
              {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </label>
        )}
        <label className="block"><span className="label">Asunto</span>
          <input className="field" name="title" value={values.title} onChange={update} required maxLength={200} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block"><span className="label">Tipo</span>
            <select className="field" name="kind" value={values.kind} onChange={update}>
              <option value="activity">Actividad</option><option value="meeting">Reunión</option>
            </select>
          </label>
          <label className="block"><span className="label">Fecha</span>
            <input className="field" type="date" name="day" value={values.day} onChange={update} required />
          </label>
          <label className="block"><span className="label">Hora de Lima</span>
            <input className="field" type="time" name="time" value={values.time} onChange={update} required />
          </label>
        </div>
        <label className="block"><span className="label">Qué ocurrió o qué está previsto</span>
          <textarea className="field" name="notes" rows={3} value={values.notes} onChange={update} maxLength={10000} />
        </label>
        <label className="block"><span className="label">Acuerdos</span>
          <textarea className="field" name="agreements" rows={3} value={values.agreements} onChange={update} maxLength={10000} />
        </label>
      </fieldset>
      {state.error && <p role="alert" className="text-sm text-ruby">{state.error}</p>}
      <button className="btn btn-primary" disabled={pending}>{pending ? "Guardando…" : entry.id ? "Guardar cambios" : "Registrar en agenda"}</button>
    </form>
  );
}

export function DispatchForm({ id, day }: { id: string; day: string }) {
  const [state, action, pending] = useActionState(recordDispatchAction.bind(null, id), {});
  return (
    <form action={action} className="space-y-3">
      <fieldset key={state.attempt} disabled={pending} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <label className="block"><span className="label">Documento remitido</span>
          <input className="field" name="document" defaultValue={state.fields?.document} required maxLength={300} />
        </label>
        <label className="block"><span className="label">Destinatario</span>
          <input className="field" name="recipient" defaultValue={state.fields?.recipient} required maxLength={300} />
        </label>
        <label className="block"><span className="label">Fecha de envío</span>
          <input className="field" name="sentOn" type="date" defaultValue={state.fields?.sentOn ?? day} required />
        </label>
      </fieldset>
      {state.error && <p role="alert" className="text-sm text-ruby">{state.error}</p>}
      <button className="btn" disabled={pending}>{pending ? "Registrando…" : "Registrar remisión"}</button>
    </form>
  );
}

export function AgendaAttachmentForm({ id, limit }: { id: string; limit: number }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; uploaded?: boolean }>({});

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (file instanceof File && file.size > limit) {
      setNotice({ error: "El archivo supera el tamaño admitido." });
      return;
    }
    setNotice({});
    setPending(true);
    try {
      const response = await fetch(withBase(`/api/agenda/${id}/attachments`), {
        method: "POST", headers: { "X-Agenda-Upload": "1" }, body: data,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setNotice({ error: result?.message ?? "No se pudo adjuntar el archivo." });
        return;
      }
      form.reset();
      setNotice({ uploaded: true });
      router.refresh();
    } catch {
      setNotice({ error: "Error de red al adjuntar el archivo." });
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={upload} className="space-y-3">
      <label className="block"><span className="label">Foto o documento (máx. {limit / 1024 / 1024} MB)</span>
        <input className="field" name="file" type="file" required disabled={pending} />
      </label>
      {notice.error && <p role="alert" className="text-sm text-ruby">{notice.error}</p>}
      {notice.uploaded && <p role="status" className="text-sm text-ink-2">Archivo adjuntado.</p>}
      <button className="btn" disabled={pending}>{pending ? "Adjuntando…" : "Adjuntar archivo"}</button>
    </form>
  );
}
