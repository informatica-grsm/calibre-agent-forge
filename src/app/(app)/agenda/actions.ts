"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { addAgendaDispatch, saveAgendaEntry } from "@/core/agenda";
import { DomainError } from "@/core/permissions";
import { requireReadyActor } from "@/core/session";
import { withBase } from "@/lib/base-path";

type FormState = { error?: string };
type DispatchState = FormState & { attempt?: number; fields?: Record<string, string> };

async function goToEntry(id: string, notice: "guardado" | "remitido"): Promise<never> {
  const path = `/agenda/${id}?${notice}=1`;
  if (notice === "guardado") revalidatePath("/agenda");
  revalidatePath(`/agenda/${id}`);
  // Next applies the base path for client actions. A plain form receives a raw Location header.
  return redirect((await headers()).has("next-action") ? path : withBase(path));
}

function formError(error: unknown): FormState {
  if (error instanceof DomainError) return { error: error.message };
  if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? "Revisa los datos ingresados." };
  throw error;
}

export async function saveAgendaAction(id: string | undefined, _state: FormState, form: FormData): Promise<FormState> {
  const actor = await requireReadyActor();
  let entryId: string;
  try {
    entryId = await saveAgendaEntry(actor, form, id);
  } catch (error) {
    return formError(error);
  }
  return goToEntry(entryId, "guardado");
}

export async function recordDispatchAction(id: string, state: DispatchState, form: FormData): Promise<DispatchState> {
  const actor = await requireReadyActor();
  const attempt = (state.attempt ?? 0) + 1;
  try {
    await addAgendaDispatch(actor, id, form);
  } catch (error) {
    return {
      ...formError(error),
      attempt,
      fields: {
        document: String(form.get("document") ?? "").slice(0, 300),
        recipient: String(form.get("recipient") ?? "").slice(0, 300),
        sentOn: String(form.get("sentOn") ?? "").slice(0, 10),
      },
    };
  }
  return goToEntry(id, "remitido");
}
