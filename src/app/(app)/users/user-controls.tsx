"use client";

import { useActionState, useState, useTransition } from "react";
import { type ActionState, createUserAction, removeUserAction, resetPasswordAction, updateUserAction, updateUserDetailsAction } from "@/app/actions";
import { ROLES, type Role } from "@/db/schema";
import { Modal } from "@/components/modal";
import { DeactivateButton } from "./deactivate-dialog";
import { ROLE_LABEL } from "@/components/ui";
import { RemoveDirectoryButton } from "@/components/remove-directory-button";

/** Clave temporal en el navegador (la definitiva la elige la persona al entrar). */
function tempPassword() {
  const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint32Array(12));
  const c = Array.from(r, (n) => abc[n % abc.length]).join("");
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}

export function CreateUserForm() {
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState("");
  const [state, action, pending] = useActionState(async (prev: ActionState, f: FormData) => {
    const r = await createUserAction(prev, f);
    if (r?.ok) setOpen(false);
    return r;
  }, undefined);

  return (
    <>
      <button className="btn btn-primary" onClick={() => setOpen(true)}>
        + Nuevo usuario
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Nuevo usuario">
        <form action={action} className="space-y-4">
          <div>
            <label className="label" htmlFor="u-name">Nombre</label>
            <input id="u-name" name="name" required className="field" />
          </div>
          <div>
            <label className="label" htmlFor="u-email">Correo</label>
            <input id="u-email" name="email" type="email" required className="field" />
          </div>
          <div>
            <label className="label" htmlFor="u-pass">Clave temporal</label>
            <div className="flex gap-2">
              <input id="u-pass" name="password" type="text" minLength={8} required autoComplete="off" spellCheck={false} className="field font-mono" value={pass} onChange={(e) => setPass(e.target.value)} />
              <button type="button" className="btn shrink-0" onClick={() => setPass(tempPassword())}>
                Generar
              </button>
            </div>
            <p className="mt-1 text-xs text-ink-3">Compártela por un canal seguro. Al entrar por primera vez deberá cambiarla.</p>
          </div>
          <div>
            <label className="label" htmlFor="u-role">Rol</label>
            <select id="u-role" name="role" defaultValue="WORKER" className="field">
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </div>
          {state?.error && <p role="alert" className="text-sm text-ruby">{state.error}</p>}
          <div className="flex justify-end">
            <button className="btn btn-primary" disabled={pending}>
              {pending ? "Creando…" : "Crear usuario"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

function EditUserButton({ id, name, email }: { id: string; name: string; email: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return <>
    <button className="btn h-8 text-xs" onClick={() => { setError(undefined); setOpen(true); }}>Editar</button>
    <Modal open={open} onClose={() => { if (!pending) setOpen(false); }} title={`Editar a ${name}`}>
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () => {
          const result = await updateUserDetailsAction(id, { name: String(data.get("name")), email: String(data.get("email")) });
          if (result?.ok) setOpen(false);
          else setError(result?.error ?? "No se pudo guardar");
        });
      }}>
        <label className="block"><span className="label">Nombre</span><input name="name" className="field" defaultValue={name} minLength={2} maxLength={80} required /></label>
        <label className="block"><span className="label">Correo</span><input name="email" type="email" className="field" defaultValue={email} maxLength={254} required /></label>
        <p className="text-xs text-ink-3">Si cambias el correo, se cierran las sesiones del usuario y deberá entrar con el nuevo correo.</p>
        {error && <p role="alert" className="text-sm text-ruby">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" disabled={pending} onClick={() => setOpen(false)}>Cancelar</button>
          <button className="btn btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar cambios"}</button>
        </div>
      </form>
    </Modal>
  </>;
}

export function UserRow({
  user,
  isSelf,
}: {
  user: { id: string; name: string; email: string; role: Role; active: boolean; archivedAt: boolean; mustChangePassword: boolean; lastSeenAt: string | null };
  isSelf: boolean;
}) {
  const [reset, setReset] = useState<{ open: boolean; password?: string; error?: string }>({ open: false });
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const update = (patch: { role?: Role; active?: boolean }) =>
    start(async () => {
      const r = await updateUserAction(user.id, patch);
      setError(r?.error ?? null);
    });

  return (
    <tr className={`border-b border-line-soft last:border-0 ${user.active ? "" : "opacity-55"}`}>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-plate-2 font-mono text-[.7rem] text-ink-2" aria-hidden>
            {user.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
          </span>
          <span>
            {user.name} {isSelf && <span className="engraved ml-1">tú</span>}
            {error && <span className="block text-xs text-ruby">{error}</span>}
          </span>
        </div>
      </td>
      <td className="px-4 py-3 font-mono text-xs text-ink-2">{user.email}</td>
      <td className="px-4 py-3">
        <select
          aria-label={`Rol de ${user.name}`}
          value={user.role}
          disabled={pending || isSelf || user.archivedAt}
          onChange={(e) => update({ role: e.target.value as Role })}
          className="field w-40 py-1.5"
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </td>
      <td className="px-4 py-3 text-xs">
        {user.archivedAt ? <span className="engraved">Archivado</span> : user.mustChangePassword ? (
          <span className="rounded-full border border-warn/50 px-2 py-0.5 text-warn">Clave temporal</span>
        ) : user.lastSeenAt ? (
          <span className="text-ink-2" suppressHydrationWarning>
            Visto {new Date(user.lastSeenAt).toLocaleDateString("es", { day: "2-digit", month: "short" })}
          </span>
        ) : (
          <span className="text-ink-3">Nunca entró</span>
        )}
      </td>
      <td className="px-4 py-3">
        {!user.archivedAt && <div className="flex flex-wrap justify-end gap-2">
          <EditUserButton id={user.id} name={user.name} email={user.email} />
          <button className="btn h-8 text-xs" disabled={pending || isSelf} onClick={() => setReset({ open: true })} title={isSelf ? "Cambia tu clave desde tu perfil" : undefined}>
            Restablecer clave
          </button>
          {/* Siempre montado: al desactivar, la fila se recarga y el diálogo debe seguir abierto para mostrar el resultado. */}
          <DeactivateButton userId={user.id} userName={user.name} disabled={pending || isSelf} showTrigger={user.active} />
          {!user.active && (
            <button className="btn h-8 text-xs" disabled={pending} onClick={() => update({ active: true })} title="Podrá volver a entrar. Lo traspasado no vuelve solo.">
              Reactivar
            </button>
          )}
          {!isSelf && <RemoveDirectoryButton
            name={user.name}
            details="Si se archiva, se cerrarán sus sesiones y se aplicará el traspaso sin perder el trabajo registrado."
            onRemoveAction={() => removeUserAction(user.id)}
          />}
        </div>}
        <Modal open={reset.open} onClose={() => setReset({ open: false })} title={reset.password ? "Clave temporal generada" : `Restablecer la clave de ${user.name}`}>
          {reset.password ? (
            <div className="space-y-4">
              <p className="text-sm text-ink-2">
                Entrégala a <strong>{user.name}</strong> por un canal seguro. Solo se muestra esta vez: al entrar deberá cambiarla.
              </p>
              <div className="flex items-center gap-2 rounded-lg border border-line bg-bg/60 p-3">
                <code className="flex-1 select-all font-mono text-lg tracking-wider">{reset.password}</code>
                <button
                  type="button"
                  className="btn h-8 text-xs"
                  onClick={async () => {
                    await navigator.clipboard.writeText(reset.password!);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? "Copiada ✓" : "Copiar"}
                </button>
              </div>
              <div className="flex justify-end">
                <button className="btn btn-primary" onClick={() => setReset({ open: false })}>Listo</button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-ink-2">
                Se generará una clave temporal, se cerrarán todas sus sesiones abiertas y deberá elegir una nueva al entrar. Sus agentes y tokens MCP siguen funcionando.
              </p>
              {reset.error && <p role="alert" className="text-sm text-ruby">{reset.error}</p>}
              <div className="flex justify-end gap-2">
                <button className="btn" onClick={() => setReset({ open: false })}>Cancelar</button>
                <button
                  className="btn btn-primary"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await resetPasswordAction(user.id);
                      setReset(r.ok ? { open: true, password: r.password } : { open: true, error: r.error });
                    })
                  }
                >
                  {pending ? "Generando…" : "Restablecer"}
                </button>
              </div>
            </div>
          )}
        </Modal>
      </td>
    </tr>
  );
}
