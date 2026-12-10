import { getActor } from "@/core/session";
import { listProjects } from "@/core/board";
import { seesEverything } from "@/core/permissions";
import { subscribe, type LiveEvent } from "@/core/realtime";

export const dynamic = "force-dynamic";

/**
 * Stream SSE con los cambios en vivo. Solo se envían eventos de proyectos que el usuario puede ver.
 * El cliente usa cada evento como señal para refrescar sus datos (que vuelven a pasar por permisos).
 */
export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor || actor.mustChangePassword) return new Response("No autorizado", { status: 401 });

  const all = seesEverything(actor);
  let visible = new Set<string>();
  let lastLoad = 0;
  const refreshVisible = async () => {
    visible = new Set((await listProjects(actor)).map((p) => p.id));
    lastLoad = Date.now();
  };
  if (!all) await refreshVisible();

  const canSee = async (ev: LiveEvent) => {
    if (all) return true;
    if (!ev.projectId) return false;
    if (visible.has(ev.projectId)) return true;
    // Puede que acaben de darle acceso: recarga como mucho cada 5 s.
    if (Date.now() - lastLoad > 5000) await refreshVisible();
    return visible.has(ev.projectId);
  };

  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(enc.encode(chunk));
        } catch {
          cleanup();
        }
      };
      send(`retry: 3000\nevent: ready\ndata: {}\n\n`);
      const unsubscribe = subscribe(async (ev) => {
        if (await canSee(ev)) send(`event: change\ndata: ${JSON.stringify(ev)}\n\n`);
      });
      // Latido para que proxies (Traefik / Dokploy) no corten la conexión.
      const ping = setInterval(() => send(`: ping\n\n`), 25_000);
      cleanup = () => {
        clearInterval(ping);
        unsubscribe();
        try {
          controller.close();
        } catch {}
      };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
