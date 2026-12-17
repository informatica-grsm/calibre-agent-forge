import Link from "next/link";
import { canReadStaffAgenda, listAgenda, listAgendaPeople } from "@/core/agenda";
import { isAdminOrAbove } from "@/core/permissions";
import { requireReadyActor } from "@/core/session";
import { agendaMonth, formatAgendaDay, isAgendaDay, todayInLima } from "@/lib/agenda-calendar";
import { withBase } from "@/lib/base-path";
import { AgendaEntryForm } from "./forms";

const weekdays = [
  ["Lun", "lunes"], ["Mar", "martes"], ["Mié", "miércoles"], ["Jue", "jueves"],
  ["Vie", "viernes"], ["Sáb", "sábado"], ["Dom", "domingo"],
];

export default async function AgendaPage({ searchParams }: PageProps<"/agenda">) {
  const actor = await requireReadyActor();
  const query = await searchParams;
  const today = todayInLima();
  const selected = typeof query.fecha === "string" && isAgendaDay(query.fecha) ? query.fecha : today;
  const month = agendaMonth(selected);
  const people = await listAgendaPeople(actor);
  const personId = people.find((person) => person.id === query.persona)?.id ?? "";
  const entries = await listAgenda(actor, month.start, month.end, personId);
  const byDay = new Map<string, typeof entries>();
  for (const entry of entries) {
    const list = byDay.get(entry.day);
    if (list) list.push(entry);
    else byDay.set(entry.day, [entry]);
  }
  const selectedEntries = byDay.get(selected) ?? [];
  const dayHref = (date: string) => ({
    pathname: "/agenda",
    query: { fecha: date, ...(personId ? { persona: personId } : {}) },
  });
  const creating = query.nueva === "1" && actor.role !== "VIEWER";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Agenda</h1>
        {actor.role !== "VIEWER" && (
          <Link className="btn btn-primary" href={{ pathname: "/agenda", query: { ...dayHref(selected).query, nueva: "1" } }}>
            Nueva actividad o reunión
          </Link>
        )}
      </header>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <section className="plate min-w-0 space-y-4 p-4 sm:p-5" aria-label="Calendario">
          <form className="flex flex-wrap items-end gap-3" action={withBase("/agenda")} method="get">
            <label className="block"><span className="label">Ir a la fecha</span>
              <input className="field" name="fecha" type="date" defaultValue={selected} required />
            </label>
            {canReadStaffAgenda(actor) && (
              <label className="block"><span className="label">Persona</span>
                <select className="field" name="persona" defaultValue={personId}>
                  <option value="">Todo el personal</option>
                  {people.map((person) => <option key={person.id} value={person.id}>{person.name}{person.active ? "" : " (inactivo)"}</option>)}
                </select>
              </label>
            )}
            <button className="btn" type="submit">Ver</button>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link className="btn" href={dayHref(month.previous)} aria-label="Mes anterior">←</Link>
            <h2 className="text-lg font-semibold capitalize">{month.label}</h2>
            <Link className="btn" href={dayHref(month.next)} aria-label="Mes siguiente">→</Link>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {weekdays.map(([short, full]) => <abbr key={full} className="pb-1 text-xs text-ink-2 no-underline" title={full}>{short}</abbr>)}
            {Array.from({ length: month.offset }, (_, i) => <span key={`empty-${i}`} aria-hidden />)}
            {Array.from({ length: month.length }, (_, i) => {
              const date = month.start.slice(0, 8) + String(i + 1).padStart(2, "0");
              const count = byDay.get(date)?.length ?? 0;
              const active = date === selected;
              return (
                <Link key={date} href={dayHref(date)} aria-current={active ? "date" : undefined}
                  aria-label={`${formatAgendaDay(date)}, ${count} registros${date === today ? ", hoy" : ""}`}
                  className={`flex min-h-12 flex-col items-center justify-center rounded-lg border px-1 py-1 text-sm hover:bg-lume-soft ${active ? "border-gold bg-lume-soft font-semibold" : "border-line"}`}>
                  {i + 1}
                  {count > 0 && <span className="text-xs text-ink-2" aria-hidden>{count} <span className="hidden sm:inline">{count === 1 ? "registro" : "registros"}</span></span>}
                </Link>
              );
            })}
          </div>
          <Link className="btn btn-ghost" href={dayHref(today)}>Hoy</Link>
        </section>
        <section className="plate min-w-0 space-y-4 p-4 sm:p-5">
          {creating ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Registrar en agenda</h2>
                <Link className="btn btn-ghost" href={dayHref(selected)}>Cancelar</Link>
              </div>
              <AgendaEntryForm key={selected} entry={{
                personId: isAdminOrAbove(actor) && people.some((p) => p.id === personId && p.active) ? personId : actor.id,
                title: "", kind: "activity", day: selected, time: "", notes: "", agreements: "",
              }} people={isAdminOrAbove(actor) ? people.filter((person) => person.active) : undefined} />
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold capitalize">{formatAgendaDay(selected)}</h2>
              {selectedEntries.length === 0 ? <p className="text-sm text-ink-2">No hay actividades ni reuniones para esta fecha.</p> : (
                <ul className="divide-y divide-line">
                  {selectedEntries.map((entry) => (
                    <li key={entry.id}>
                      <Link href={`/agenda/${entry.id}`} className="flex items-start gap-4 rounded-lg px-2 py-3 hover:bg-lume-soft">
                        <time dateTime={`${entry.day}T${entry.time}`} className="shrink-0 font-mono text-sm">{entry.time.slice(0, 5)}</time>
                        <span className="min-w-0 break-words">
                          <span className="block font-medium">{entry.title}</span>
                          <span className="block text-sm text-ink-2">{entry.personName} · {entry.kind === "meeting" ? "Reunión" : "Actividad"}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
