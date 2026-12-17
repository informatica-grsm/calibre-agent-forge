import { addAgendaAttachment, agendaUploadLimit } from "@/core/agenda";
import { DomainError } from "@/core/permissions";
import { getActor } from "@/core/session";

export async function POST(request: Request, ctx: RouteContext<"/api/agenda/[id]/attachments">) {
  const actor = await getActor();
  if (!actor || actor.mustChangePassword) return Response.json({ message: "Inicia sesión." }, { status: 401 });
  if (request.headers.get("x-agenda-upload") !== "1") return Response.json({ message: "Solicitud inválida." }, { status: 403 });
  const { id } = await ctx.params;
  try {
    await addAgendaAttachment(actor, id, async () => {
      const contentType = request.headers.get("content-type");
      if (!request.body || !contentType?.startsWith("multipart/form-data;")) {
        throw new DomainError("BAD_REQUEST", "Formulario inválido.");
      }
      let total = 0;
      const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          total += chunk.byteLength;
          if (total > agendaUploadLimit + 64 * 1024) {
            controller.error(new DomainError("FILE_TOO_LARGE", "El archivo supera el tamaño admitido."));
            return;
          }
          controller.enqueue(chunk);
        },
      }));
      try {
        return await new Response(body, { headers: { "Content-Type": contentType } }).formData();
      } catch (error) {
        if (error instanceof DomainError) throw error;
        throw new DomainError("BAD_REQUEST", "Formulario inválido.");
      }
    });
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    if (error instanceof DomainError) {
      const statuses: Record<string, number> = { NOT_FOUND: 404, FORBIDDEN: 403, FILE_TOO_LARGE: 413 };
      return Response.json({ message: error.message }, { status: statuses[error.code] ?? 400 });
    }
    console.error(error);
    return Response.json({ message: "No se pudo adjuntar el archivo." }, { status: 500 });
  }
}
