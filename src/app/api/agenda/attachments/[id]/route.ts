import { getAgendaAttachment } from "@/core/agenda";
import { getActor } from "@/core/session";
import { readStoredFile } from "@/core/storage";

export async function GET(_request: Request, ctx: RouteContext<"/api/agenda/attachments/[id]">) {
  const actor = await getActor();
  if (!actor || actor.mustChangePassword) return new Response(null, { status: 401 });
  const { id } = await ctx.params;
  const attachment = await getAgendaAttachment(actor, id);
  if (!attachment) return new Response(null, { status: 404 });
  try {
    const file = await readStoredFile(attachment.storageKey);
    const name = encodeURIComponent(attachment.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return new Response(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Response(null, { status: 404 });
    throw error;
  }
}
