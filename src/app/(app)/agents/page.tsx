import Link from "next/link";
import { isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { runs } from "@/db/schema";
import { requireActor } from "@/core/session";
import { listAgents } from "@/core/agents";
import { listAssignableUsers, listProjects } from "@/core/board";
import { listTokens } from "@/core/tokens";
import { TokenManager } from "./token-manager";
import { isAdminOrAbove } from "@/core/permissions";
import { EmptyState, Gear, Screws } from "@/components/ui";
import { AgentToggle, CreateAgentForm } from "./agent-controls";
import { getDashboard } from "@/core/dashboard";
import { RunningList } from "@/components/running-list";

export default async function AgentsPage() {
  const actor = await requireActor();
  const [list, dash, projectList] = await Promise.all([listAgents(actor), getDashboard(actor), listProjects(actor)]);
  const canManage = (ownerId: string) => actor.role !== "VIEWER" && (isAdminOrAbove(actor) || ownerId === actor.id);
  const tokenRows = await listTokens(list.filter((a) => canManage(a.ownerUserId)).map((a) => a.id));
  const people = isAdminOrAbove(actor) ? await listAssignableUsers() : [{ id: actor.id, name: actor.name }];

  // Métricas básicas por agente (los reportes completos llegan en la fase 5).
  const stats = list.length
    ? await db
        .select({
          agentId: runs.agentId,
          total: sql<number>`count(*)::int`,
          running: sql<number>`count(*) filter (where ${runs.status} = 'running')::int`,
          approved: sql<number>`count(*) filter (where ${runs.status} = 'approved')::int`,
          rejected: sql<number>`count(*) filter (where ${runs.status} = 'rejected')::int`,
          tokens: sql<number>`coalesce(sum(coalesce(${runs.tokensIn},0) + coalesce(${runs.tokensOut},0)), 0)::bigint`,
          cost: sql<string>`coalesce(sum(${runs.costUsd}), 0)`,
        })
        .from(runs)
        .where(isNotNull(runs.agentId))
        .groupBy(runs.agentId)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="engraved">Agentes de IA</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Movimientos registrados</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-2">
            Cada agente actúa en nombre de un responsable humano. Al tomar una actividad se indica qué agente la ejecuta, y queda trazado en sus ejecuciones.
          </p>
          <Link href="/guide/mcp" className="mt-2 inline-flex items-center gap-1.5 text-sm text-lume hover:underline">
            📘 ¿Primera vez? Manual para conectar tu agente por MCP →
          </Link>
        </div>
        {actor.role !== "VIEWER" && <CreateAgentForm people={people} defaultOwnerId={actor.id} />}
      </div>

      <section className="plate p-5">
        <h2 className="mb-3 flex items-center gap-2 font-medium">
          Trabajando ahora <span className="font-mono text-xs text-ink-3">{dash.running.length}</span>
          <span className="h-1.5 w-1.5 rounded-full bg-lume" style={{ animation: "lume-pulse 2s ease-in-out infinite" }} title="Se actualiza en vivo" />
        </h2>
        <RunningList runs={dash.running} />
      </section>

      {list.length === 0 ? (
        <EmptyState title="Sin agentes registrados">Registra Codex, Claude, OpenCode, MiniMax, Hermes u otros para trazar quién ejecuta cada actividad.</EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => {
            const s = stats.find((x) => x.agentId === a.id);
            const reviewed = (s?.approved ?? 0) + (s?.rejected ?? 0);
            return (
              <li key={a.id} className={`plate relative p-5 pt-6 ${a.active ? "" : "opacity-60"}`}>
                <Screws />
                <div className="flex items-center gap-3">
                  <Gear size={34} className={s?.running ? "anim-spin-slow text-lume" : "text-ink-3"} />
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-medium">{a.name}</h2>
                    <p className="engraved">
                      {a.kind}
                      {a.defaultModel ? ` · ${a.defaultModel}` : ""}
                    </p>
                  </div>
                  {(isAdminOrAbove(actor) || a.ownerUserId === actor.id) && actor.role !== "VIEWER" && <AgentToggle id={a.id} active={a.active} />}
                </div>
                <dl className="mt-4 grid grid-cols-4 gap-2 border-t border-line-soft pt-3 font-mono">
                  <Stat label="Ejec." value={s?.total ?? 0} />
                  <Stat label="Activas" value={s?.running ?? 0} />
                  <Stat label="1ª aprob." value={reviewed ? `${Math.round(((s?.approved ?? 0) / reviewed) * 100)}%` : "—"} />
                  <Stat label="Coste" value={`$${Number(s?.cost ?? 0).toFixed(2)}`} />
                </dl>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <p className="text-xs text-ink-3">
                    Responsable: {a.ownerName} · {Number(s?.tokens ?? 0).toLocaleString("es")} tokens
                  </p>
                  {canManage(a.ownerUserId) && (
                    <TokenManager
                      agentId={a.id}
                      agentName={a.name}
                      tokens={tokenRows.filter((t) => t.agentId === a.id)}
                      projects={projectList.map((p) => ({ id: p.id, key: p.key, name: p.name }))}
                      canManage
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dd className="text-lg">{value}</dd>
      <dt className="engraved !text-[.58rem]">{label}</dt>
    </div>
  );
}
