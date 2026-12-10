import { getActor } from "@/core/session";
import { DomainError } from "@/core/permissions";
import { getEvidenceForDownload, INLINE_IMAGE_MIME } from "@/core/workflow";
import { readStoredFile } from "@/core/storage";

/** Sirve el archivo de una evidencia, solo a quien puede ver la actividad. */
export async function GET(req: Request, ctx: RouteContext<"/api/evidence/[id]">) {
  const actor = await getActor();
  if (!actor || actor.mustChangePassword) return new Response("No autorizado", { status: 401 });
  const { id } = await ctx.params;
  try {
    const ev = await getEvidenceForDownload(actor, id);
    if (!ev.storageKey) return new Response("Sin archivo", { status: 404 });
    const data = await readStoredFile(ev.storageKey);
    const inline = INLINE_IMAGE_MIME.test(ev.mime ?? "") && !new URL(req.url).searchParams.has("download");
    const name = encodeURIComponent(ev.fileName ?? "evidencia");
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": ev.mime ?? "application/octet-stream",
        "Content-Length": String(data.byteLength),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (e) {
    if (e instanceof DomainError) return new Response(e.message, { status: 404 });
    console.error(e);
    return new Response("Archivo no disponible", { status: 404 });
  }
}
