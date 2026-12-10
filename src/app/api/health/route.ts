import { sql } from "drizzle-orm";
import { db } from "@/db";
import { APP_VERSION, BUILD_TIME, GIT_SHA } from "@/lib/version";

const build = { version: APP_VERSION, commit: GIT_SHA || null, builtAt: BUILD_TIME || null };

export const dynamic = "force-dynamic";

/** Healthcheck para Docker / Dokploy: verifica también la conexión a PostgreSQL. */
export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "ok", ...build });
  } catch {
    return Response.json({ status: "db_unavailable", ...build }, { status: 503 });
  }
}
