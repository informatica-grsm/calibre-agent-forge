import { redirect } from "next/navigation";
import { getActor } from "@/core/session";
import { Gear } from "@/components/ui";
import { ThemeToggle } from "@/components/theme-toggle";
import { VersionBadge } from "@/components/version-badge";
import { LoginForm, Notice } from "./login-form";
import { REASONS, SERVER_DOWN } from "./notices";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const motivo = (await searchParams).motivo;
  let serverDown = false;
  let signedIn = false;
  try {
    signedIn = !!(await getActor());
  } catch (e) {
    // Base de datos caída o inaccesible: se muestra el aviso en vez de una página de error.
    console.error("[login] no se pudo comprobar la sesión", e);
    serverDown = true;
  }
  if (signedIn) redirect("/");
  const initial = typeof motivo === "string" ? (REASONS[motivo] ?? null) : null;
  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden px-4">
      {/* Movimiento de fondo: engranajes expuestos */}
      <div className="pointer-events-none absolute inset-0 grid place-items-center opacity-[.18]" aria-hidden>
        <Gear size={720} teeth={48} className="anim-spin-slow text-gold-soft" />
      </div>
      <div className="pointer-events-none absolute -left-24 bottom-[-120px] opacity-[.14]" aria-hidden>
        <Gear size={380} teeth={28} className="anim-spin-rev text-ink-3" />
      </div>
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <section className="plate relative w-full max-w-sm p-8">
        <span className="screw absolute left-3 top-3" aria-hidden />
        <span className="screw absolute right-3 top-3" aria-hidden />
        <span className="screw absolute bottom-3 left-3" aria-hidden />
        <span className="screw absolute bottom-3 right-3" aria-hidden />
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Gear size={44} className="anim-spin-slow text-gold" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Calibre</h1>
            <p className="engraved mt-1">Kanban · humanos + agentes</p>
          </div>
        </div>
        {serverDown && (
          <div className="mb-4">
            <Notice n={SERVER_DOWN} />
          </div>
        )}
        <LoginForm initial={initial} />
      </section>
      <div className="absolute inset-x-0 bottom-3 px-4">
        <VersionBadge />
      </div>
    </main>
  );
}
