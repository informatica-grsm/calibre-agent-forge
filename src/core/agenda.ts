import "server-only";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { agendaAttachments, agendaDispatches, agendaEntries, user } from "@/db/schema";
import { isAgendaDay } from "@/lib/agenda-calendar";
import { DomainError, isAdminOrAbove, isAdminOrQA, type Actor } from "./permissions";
import { removeFile, saveFile } from "./storage";

const uuid = z.uuid();
const day = z.string().refine(isAgendaDay, "Ingresa una fecha válida.");
const entryInput = z.object({
  title: z.string().trim().min(1, "Ingresa un asunto.").max(200),
  kind: z.enum(["activity", "meeting"]),
  day,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Ingresa una hora válida."),
  notes: z.string().trim().max(10000),
  agreements: z.string().trim().max(10000),
});

const dispatchInput = z.object({
  document: z.string().trim().min(1, "Identifica el documento remitido.").max(300),
  recipient: z.string().trim().min(1, "Ingresa un destinatario.").max(300),
  sentOn: day,
});

export const canReadStaffAgenda = isAdminOrQA;
export const canWriteAgenda = (actor: Actor, personId: string) =>
  actor.role !== "VIEWER" && (personId === actor.id || isAdminOrAbove(actor));

function readablePerson(actor: Actor) {
  return canReadStaffAgenda(actor) ? undefined : eq(agendaEntries.personId, actor.id);
}

function writablePerson(actor: Actor) {
  if (actor.role === "VIEWER") throw new DomainError("FORBIDDEN", "Tu rol es de solo lectura.");
  return isAdminOrAbove(actor) ? undefined : eq(agendaEntries.personId, actor.id);
}

export async function listAgendaPeople(actor: Actor) {
  if (!canReadStaffAgenda(actor)) return [{ id: actor.id, name: actor.name, active: true }];
  return db.select({ id: user.id, name: user.name, active: user.active }).from(user).orderBy(asc(user.name), asc(user.id));
}

export async function listAgenda(actor: Actor, start: string, end: string, personId: string) {
  return db.select({
    id: agendaEntries.id, title: agendaEntries.title, kind: agendaEntries.kind,
    day: agendaEntries.day, time: agendaEntries.time, personName: user.name,
  }).from(agendaEntries).innerJoin(user, eq(user.id, agendaEntries.personId))
    .where(and(readablePerson(actor), gte(agendaEntries.day, start), lte(agendaEntries.day, end),
      personId ? eq(agendaEntries.personId, personId) : undefined))
    .orderBy(asc(agendaEntries.day), asc(agendaEntries.time), asc(agendaEntries.title), asc(agendaEntries.id));
}

export async function getAgendaEntry(actor: Actor, id: string) {
  if (!uuid.safeParse(id).success) return null;
  const [result] = await db.select({ entry: agendaEntries, personName: user.name }).from(agendaEntries)
    .innerJoin(user, eq(agendaEntries.personId, user.id))
    .where(and(eq(agendaEntries.id, id), readablePerson(actor)));
  if (!result) return null;
  const [attachments, dispatches] = await Promise.all([
    db.select({ id: agendaAttachments.id, name: agendaAttachments.name, size: agendaAttachments.size })
      .from(agendaAttachments).where(eq(agendaAttachments.entryId, id)).orderBy(asc(agendaAttachments.createdAt)),
    db.select().from(agendaDispatches).where(eq(agendaDispatches.entryId, id))
      .orderBy(asc(agendaDispatches.sentOn), asc(agendaDispatches.document)),
  ]);
  return { ...result, attachments, dispatches };
}

export async function saveAgendaEntry(actor: Actor, form: FormData, id?: string) {
  const writeScope = writablePerson(actor);
  const input = entryInput.parse({
    title: form.get("title"), kind: form.get("kind"), day: form.get("day"), time: form.get("time"),
    notes: form.get("notes"), agreements: form.get("agreements"),
  });
  if (id) {
    const [updated] = await db.update(agendaEntries).set(input)
      .where(and(eq(agendaEntries.id, uuid.parse(id)), writeScope)).returning({ id: agendaEntries.id });
    if (!updated) throw new DomainError("NOT_FOUND", "La actividad no está disponible.");
    return updated.id;
  }

  const personId = isAdminOrAbove(actor) ? String(form.get("personId") ?? actor.id) : actor.id;
  const [person] = await db.select({ id: user.id }).from(user).where(and(eq(user.id, personId), eq(user.active, true)));
  if (!person) throw new DomainError("NOT_FOUND", "Elige una persona activa.");
  const [created] = await db.insert(agendaEntries).values({ ...input, personId }).returning({ id: agendaEntries.id });
  return created.id;
}

async function requireWritableEntry(actor: Actor, id: string) {
  const scope = writablePerson(actor);
  const [entry] = uuid.safeParse(id).success
    ? await db.select({ id: agendaEntries.id }).from(agendaEntries).where(and(eq(agendaEntries.id, id), scope))
    : [];
  if (!entry) throw new DomainError("NOT_FOUND", "La actividad no está disponible.");
  return entry;
}

export async function addAgendaDispatch(actor: Actor, id: string, form: FormData) {
  const entry = await requireWritableEntry(actor, id);
  const input = dispatchInput.parse({
    document: form.get("document"), recipient: form.get("recipient"), sentOn: form.get("sentOn"),
  });
  await db.insert(agendaDispatches).values({ ...input, entryId: entry.id });
}

export const agendaUploadLimit = Number(process.env.MAX_UPLOAD_MB ?? 20) * 1024 * 1024;

export async function addAgendaAttachment(actor: Actor, id: string, readForm: () => Promise<FormData>) {
  const entry = await requireWritableEntry(actor, id);
  const file = (await readForm()).get("file");
  if (!(file instanceof File) || !file.size) throw new DomainError("FILE_REQUIRED", "Selecciona una foto o un documento.");
  if (file.size > agendaUploadLimit) throw new DomainError("FILE_TOO_LARGE", "El archivo supera el tamaño admitido.");
  const name = file.name.trim().slice(0, 200).toWellFormed() || "archivo";
  const stored = await saveFile(`agenda/${entry.id}`, file);
  try {
    await db.insert(agendaAttachments).values({ entryId: entry.id, name, size: file.size, storageKey: stored.key });
  } catch (error) {
    await removeFile(stored.key).catch(console.error);
    throw error;
  }
}

export async function getAgendaAttachment(actor: Actor, id: string) {
  if (!uuid.safeParse(id).success) return null;
  const [result] = await db.select({ name: agendaAttachments.name, storageKey: agendaAttachments.storageKey })
    .from(agendaAttachments).innerJoin(agendaEntries, eq(agendaAttachments.entryId, agendaEntries.id))
    .where(and(eq(agendaAttachments.id, id), readablePerson(actor)));
  return result ?? null;
}
