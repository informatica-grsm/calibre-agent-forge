import { getActor } from "@/core/session";
import { DomainError } from "@/core/permissions";
import { parseByteRange } from "@/core/evidence-byte-range";
import { getEvidenceForDownload, INLINE_IMAGE_MIME } from "@/core/workflow";
import { getStoredFileSize, readStoredFile, readStoredFileRange } from "@/core/storage";

/** Sirve el archivo de una evidencia, solo a quien puede ver la actividad. */
export async function GET(req: Request, ctx: RouteContext<"/api/evidence/[id]">) {
  const actor = await getActor();
  if (!actor || actor.mustChangePassword) return new Response("No autorizado", { status: 401 });
  const { id } = await ctx.params;
  try {
    const ev = await getEvidenceForDownload(actor, id);
    if (!ev.storageKey) return new Response("Sin archivo", { status: 404 });
    const mime = ev.mime ?? "application/octet-stream";
    const url = new URL(req.url);
    const download = url.searchParams.has("download");
    const isPdf = mime === "application/pdf";
    const isVideo = /^video\/(mp4|webm)$/.test(mime);
    const inline = (INLINE_IMAGE_MIME.test(mime) || isPdf || isVideo) && !download;
    const name = encodeURIComponent(ev.fileName ?? "evidencia");
    const headers = new Headers({
      "Content-Type": mime,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": isPdf
        ? "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'"
        : "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "Cache-Control": "private, max-age=3600",
      "Accept-Ranges": "bytes",
    });
    const rangeHeader = req.headers.get("range");
    if (rangeHeader) {
      const size = await getStoredFileSize(ev.storageKey);
      const range = parseByteRange(rangeHeader, size);
      if (range.kind === "unsatisfiable") {
        headers.set("Content-Range", `bytes */${size}`);
        return new Response(null, { status: 416, headers });
      }
      if (range.kind === "range") {
        const data = await readStoredFileRange(ev.storageKey, range.start, range.end);
        headers.set("Content-Length", String(data.byteLength));
        headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
        return new Response(new Uint8Array(data), { status: 206, headers });
      }
    }
    const data = await readStoredFile(ev.storageKey);
    headers.set("Content-Length", String(data.byteLength));
    return new Response(new Uint8Array(data), { headers });
  } catch (e) {
    if (e instanceof DomainError) return new Response(e.message, { status: 404 });
    console.error(e);
    return new Response("Archivo no disponible", { status: 404 });
  }
}
