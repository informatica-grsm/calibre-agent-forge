import Link from "next/link";
import { notFound } from "next/navigation";
import { agendaUploadLimit, canWriteAgenda, getAgendaEntry } from "@/core/agenda";
import { requireReadyActor } from "@/core/session";
import { formatAgendaDay } from "@/lib/agenda-calendar";
import { withBase } from "@/lib/base-path";
import { AgendaAttachmentForm, AgendaEntryForm, DispatchForm } from "../forms";

export default async function AgendaEntryPage({ params, searchParams }: PageProps<"/agenda/[id]">) {
  const actor = await requireReadyActor();
  const { id } = await params;
  const query = await searchParams;
  const detail = await getAgendaEntry(actor, id);
  if (!detail) notFound();

  const { entry, attachments, dispatches, personName } = detail;
  const editable = canWriteAgenda(actor, entry.personId);
  const editing = editable && query.editar === "1";
  const entryHref = `/agenda/${entry.id}`;
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link className="btn btn-ghost" href={{ pathname: "/agenda", query: { fecha: entry.day } }}>← Volver a la agenda</Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-ink-2">{entry.kind === "meeting" ? "Reunión" : "Actividad"} · {personName}</p>
          <h1 className="break-words text-3xl font-semibold tracking-tight">{entry.title}</h1>
          <p className="text-sm text-ink-2">
            <time dateTime={`${entry.day}T${entry.time}`}>{formatAgendaDay(entry.day)} · {entry.time.slice(0, 5)} (Lima)</time>
          </p>
        </div>
        {editable && <Link className="btn" href={editing ? entryHref : `${entryHref}?editar=1`}>{editing ? "Cancelar" : "Editar"}</Link>}
      </header>
      {query.guardado === "1" && <p role="status" className="text-sm text-ink-2">Registro guardado.</p>}
      <section className="plate space-y-4 p-4 sm:p-5" aria-label="Detalle de agenda">
        {editing ? <AgendaEntryForm entry={entry} /> : (
          <>
            <div><h2 className="font-semibold">Detalle</h2><p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-2">{entry.notes || "Sin detalle registrado."}</p></div>
            <div><h2 className="font-semibold">Acuerdos</h2><p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-2">{entry.agreements || "Sin acuerdos registrados."}</p></div>
          </>
        )}
      </section>
      <section className="plate space-y-3 p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Fotos y documentos</h2>
        {attachments.length === 0 ? <p className="text-sm text-ink-2">Sin archivos adjuntos.</p> : (
          <ul className="divide-y divide-line">
            {attachments.map((file) => (
              <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 break-all text-sm">{file.name}</span>
                <a className="btn btn-ghost" href={withBase(`/api/agenda/attachments/${file.id}`)} download aria-label={`Descargar ${file.name}`}>Descargar</a>
              </li>
            ))}
          </ul>
        )}
        {editable && <AgendaAttachmentForm id={entry.id} limit={agendaUploadLimit} />}
      </section>
      <section className="plate space-y-3 p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Documentos remitidos</h2>
        {query.remitido === "1" && <p role="status" className="text-sm text-ink-2">Remisión registrada.</p>}
        {dispatches.length === 0 ? <p className="text-sm text-ink-2">Sin remisiones registradas.</p> : (
          <ul className="divide-y divide-line">
            {dispatches.map((dispatch) => (
              <li key={dispatch.id} className="space-y-1 break-words py-2 text-sm">
                <p className="font-medium">{dispatch.document}</p>
                <p className="text-ink-2">{dispatch.recipient} · <time dateTime={dispatch.sentOn}>{formatAgendaDay(dispatch.sentOn)}</time></p>
              </li>
            ))}
          </ul>
        )}
        {editable && <DispatchForm id={entry.id} day={entry.day} />}
      </section>
    </div>
  );
}
