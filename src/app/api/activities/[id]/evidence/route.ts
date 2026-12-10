import { z } from "zod";
import { getActor } from "@/core/session";
import { DomainError } from "@/core/permissions";
import { addEvidence } from "@/core/workflow";
import type { EvidenceType } from "@/db/schema";

/**
 * Sube una evidencia (multipart/form-data): type, title, url?, content?, file?
 * Ruta HTTP y no server action para admitir archivos grandes; la reutilizará la API de agentes.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/activities/[id]/evidence">) {
  const actor = await getActor();
  if (!actor || actor.mustChangePassword) return Response.json({ error: "UNAUTHORIZED", message: "Inicia sesión" }, { status: 401 });
  const { id } = await ctx.params;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "BAD_REQUEST", message: "Formulario inválido" }, { status: 400 });
  }
  const file = form.get("file");
  try {
    const ev = await addEvidence(
      actor,
      id,
      {
        type: String(form.get("type") ?? "") as EvidenceType,
        title: String(form.get("title") ?? ""),
        url: String(form.get("url") ?? ""),
        content: String(form.get("content") ?? ""),
      },
      file instanceof File ? file : null,
    );
    return Response.json({ id: ev.id }, { status: 201 });
  } catch (e) {
    if (e instanceof DomainError) {
      const status = e.code === "NOT_FOUND" ? 404 : e.code === "FORBIDDEN" ? 403 : 422;
      return Response.json({ error: e.code, message: e.message, next_step: e.nextStep }, { status });
    }
    if (e instanceof z.ZodError)
      return Response.json({ error: "VALIDATION", message: e.issues.map((i) => i.message).join(" · ") }, { status: 422 });
    console.error(e);
    return Response.json({ error: "INTERNAL", message: "Error inesperado" }, { status: 500 });
  }
}
