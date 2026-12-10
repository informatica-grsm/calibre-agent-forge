import { notFound } from "next/navigation";
import { requireActor } from "@/core/session";
import { can } from "@/core/permissions";
import { listUsers } from "@/core/users";
import { ROLE_LABEL } from "@/components/ui";
import { CreateUserForm, UserRow } from "./user-controls";

export default async function UsersPage() {
  const actor = await requireActor();
  if (!can.manageUsers(actor)) notFound();
  const users = await listUsers(actor);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="engraved">Administración</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Usuarios y roles</h1>
        </div>
        <CreateUserForm />
      </div>

      <div className="plate overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Usuarios del sistema</caption>
          <thead>
            <tr className="border-b border-line-soft text-left">
              <th className="engraved px-4 py-3 font-normal">Nombre</th>
              <th className="engraved px-4 py-3 font-normal">Correo</th>
              <th className="engraved px-4 py-3 font-normal">Rol</th>
              <th className="engraved px-4 py-3 font-normal">Acceso</th>
              <th className="engraved px-4 py-3 text-right font-normal">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <UserRow key={u.id} user={{ ...u, lastSeenAt: u.lastSeenAt ? new Date(u.lastSeenAt).toISOString() : null }} isSelf={u.id === actor.id} />
            ))}
          </tbody>
        </table>
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ["SUPER_ADMIN", "Acceso total: usuarios, proyectos, configuración."],
            ["ADMIN", "Ve todo; crea proyectos y actividades, aprueba y mueve estados."],
            ["VIEWER", "Ve todo, solo lectura."],
            ["WORKER", "Solo ve los proyectos y actividades que tiene asignados."],
          ] as const
        ).map(([r, d]) => (
          <div key={r} className="plate p-4">
            <dt className="font-medium">{ROLE_LABEL[r]}</dt>
            <dd className="mt-1 text-ink-2">{d}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
