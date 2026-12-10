import { getActor } from "@/core/session";
import { getReport, resolveFilters } from "@/core/reports";
import { reportToCsv, reportToPdf, reportToXlsx } from "@/core/report-export";
import { db } from "@/db";
import { agents, projects, user } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";

export const dynamic = "force-dynamic";

const TYPES = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;

/** Descarga del reporte con los mismos filtros y permisos que la página /reports. */
export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor || actor.mustChangePassword) return new Response("No autorizado", { status: 401 });
  const params = Object.fromEntries(new URL(req.url).searchParams);
  let f;
  try {
    f = resolveFilters(actor, params);
  } catch (e) {
    return new Response(e instanceof z.ZodError ? "Filtros inválidos" : "Error", { status: 400 });
  }
  const format = (params.format ?? "csv") as keyof typeof TYPES;
  if (!(format in TYPES)) return new Response("Formato no soportado (csv, xlsx, pdf)", { status: 400 });

  const r = await getReport(actor, f);

  // Texto del alcance para la cabecera del documento
  const parts: string[] = [];
  if (f.project) parts.push(`proyecto ${(await db.select({ k: projects.key }).from(projects).where(eq(projects.id, f.project)))[0]?.k ?? "?"}`);
  if (f.agent) parts.push(`agente ${(await db.select({ n: agents.name }).from(agents).where(eq(agents.id, f.agent)))[0]?.n ?? "?"}`);
  if (f.person) parts.push(`persona ${(await db.select({ n: user.name }).from(user).where(eq(user.id, f.person)))[0]?.n ?? "?"}`);
  const scope = parts.length ? parts.join(", ") : actor.role === "WORKER" ? "mis actividades" : "todas las actividades visibles";

  const body =
    format === "csv"
      ? reportToCsv(r)
      : format === "xlsx"
        ? await reportToXlsx(r, { scope })
        : await reportToPdf(r, { scope, generatedBy: actor.name });

  const name = `reporte-${f.from}_${f.to}.${format}`;
  return new Response(body as BodyInit, {
    headers: {
      "Content-Type": TYPES[format],
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
