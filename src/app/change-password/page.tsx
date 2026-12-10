import { redirect } from "next/navigation";
import { requireActor } from "@/core/session";
import { signOutAction } from "@/app/actions";
import { Gear } from "@/components/ui";
import { ThemeToggle } from "@/components/theme-toggle";
import { PasswordForm } from "@/components/password-form";

export const metadata = { title: "Crea tu clave · Calibre" };

/** Primer ingreso o clave restablecida: hay que fijar una clave propia antes de entrar. */
export default async function ChangePasswordPage() {
  const actor = await requireActor();
  if (!actor.mustChangePassword) redirect("/profile");
  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute inset-0 grid place-items-center opacity-[.14]" aria-hidden>
        <Gear size={720} teeth={48} className="anim-spin-slow text-gold-soft" />
      </div>
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <section className="plate relative w-full max-w-md p-8">
        <span className="screw absolute left-3 top-3" aria-hidden />
        <span className="screw absolute right-3 top-3" aria-hidden />
        <span className="screw absolute bottom-3 left-3" aria-hidden />
        <span className="screw absolute bottom-3 right-3" aria-hidden />
        <div className="mb-6 flex items-center gap-4">
          <Gear size={44} className="anim-spin-slow shrink-0 text-gold" />
          <div>
            <p className="engraved">Puesta en hora</p>
            <h1 className="text-2xl font-semibold tracking-tight">Hola, {actor.name.split(" ")[0]}</h1>
          </div>
        </div>
        <p className="mb-6 text-sm text-ink-2">
          Entraste con una clave temporal. Antes de continuar, crea una clave que solo tú conozcas. Al guardarla se cerrarán tus otras sesiones.
        </p>
        <PasswordForm submitLabel="Guardar y entrar" currentLabel="Clave temporal" />
        <form action={signOutAction} className="mt-4 text-center">
          <button className="text-xs text-ink-3 hover:text-ink hover:underline">Salir sin cambiarla</button>
        </form>
      </section>
    </main>
  );
}
