import Link from "next/link";
import { notFound } from "next/navigation";
import { requireReadyActor } from "@/core/session";
import { listActiveSessions } from "@/core/users";
import { ActiveSessions } from "./active-sessions";

export const metadata = { title: "Sesiones activas · Calibre" };

export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ user?: string }> }) {
  const actor = await requireReadyActor();
  if (actor.role !== "SUPER_ADMIN") notFound();
  const { user } = await searchParams;
  const all = await listActiveSessions(actor);
  const users = [...new Map(all.map(s => [s.userId, { id: s.userId, name: s.name, email: s.email }])).values()];
  const sessions = user ? all.filter(s => s.userId === user) : all;
  return <div className="space-y-6">
    <div><p className="engraved">Administración</p><h1 className="mt-1 text-3xl font-semibold">Sesiones activas</h1></div>
    <form className="flex flex-wrap gap-2" method="get">
      <label className="label" htmlFor="user">Filtrar por usuario</label>
      <select className="field" id="user" name="user" defaultValue={user ?? ""}>
        <option value="">Todos los usuarios</option>
        {users.map(u => <option key={u.id} value={u.id}>{u.name} · {u.email}</option>)}
      </select>
      <button className="btn">Filtrar</button>
      <Link href="/sessions" className="btn">Todas</Link>
    </form>
    <div className="plate overflow-x-auto p-4">
      <ActiveSessions sessions={sessions.map(s => ({
        id: s.id, name: s.name, email: s.email, userAgent: s.userAgent,
        createdAt: s.createdAt.toISOString(), expiresAt: s.expiresAt.toISOString(),
      }))} />
    </div>
  </div>;
}
