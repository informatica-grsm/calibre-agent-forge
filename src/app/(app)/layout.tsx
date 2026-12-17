import Link from "next/link";
import { requireReadyActor as requireActor } from "@/core/session";
import { can } from "@/core/permissions";
import { Gear, ROLE_LABEL } from "@/components/ui";
import { MobileDock, Nav } from "@/components/nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { LiveIndicator, LiveProvider } from "@/components/live";
import { CommandPalette, PaletteButton } from "@/components/command-palette";
import { listProjects } from "@/core/board";
import { listMyRunning } from "@/core/dashboard";
import { WhereAmI } from "@/components/where-am-i";
import { VersionBadge } from "@/components/version-badge";
import { signOutAction } from "../actions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const actor = await requireActor();
  // Datos del widget «¿Dónde estoy?»: proyectos visibles (liviano) y mis ejecuciones en Proceso, cargados en servidor; LiveProvider refresca al haber cambios.
  const [visibleProjects, myRunning] = await Promise.all([listProjects(actor), listMyRunning(actor)]);
  const primary = [
    { href: "/", label: "Panel" },
    { href: "/projects", label: "Proyectos" },
    { href: "/agenda", label: "Agenda" },
    { href: "/agents", label: "Agentes" },
    { href: "/reports", label: "Reportes" },
    ...(can.supervise(actor) ? [{ href: "/supervision", label: "Supervisión" }] : []),
  ];
  const extra = [...(can.manageUsers(actor) ? [{ href: "/users", label: "Usuarios" }] : []), { href: "/guide", label: "Manual" }, { href: "/profile", label: "Mi perfil" }];
  const items = [...primary, ...extra.filter((e) => e.href !== "/profile")];
  const initials = actor.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  return (
    <LiveProvider actorId={actor.id}>
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-4 px-5">
          <Link href="/" className="flex items-center gap-2.5">
            <Gear size={26} className="anim-spin-slow text-gold" />
            <span className="font-semibold tracking-tight">Calibre</span>
            <span className="engraved hidden xl:inline">cal. 01</span>
          </Link>
          <Nav items={items} />
          <div className="ml-auto flex items-center gap-2">
            <PaletteButton />
            <LiveIndicator />
            <Link href="/profile" className="group flex items-center gap-2.5 rounded-full py-1 pl-1 pr-1 md:pl-3" title="Mi perfil">
              <span className="hidden max-w-[10rem] whitespace-nowrap text-right leading-tight xl:block">
                <span className="block truncate text-sm group-hover:underline">{actor.name}</span>
                <span className="engraved block truncate !text-[.6rem]">{ROLE_LABEL[actor.role]}</span>
              </span>
              <span className="grid h-9 w-9 place-items-center rounded-full border border-gold-soft bg-plate-2 font-mono text-xs shadow-sm" aria-label="Mi perfil">
                {initials}
              </span>
            </Link>
            <div className="hidden items-center gap-2 xl:flex">
              <ThemeToggle />
              <form action={signOutAction}>
                <button className="btn btn-ghost h-9 text-sm" type="submit">
                  Salir
                </button>
              </form>
            </div>
          </div>
        </div>
      </header>
      {actor.role === "VIEWER" && (
        <div className="border-b border-line bg-plate-2 py-1.5 text-center text-xs text-ink-2">
          Modo <strong>Visor</strong>: solo lectura
        </div>
      )}
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-5 pt-8 pb-6 lg:pb-8">{children}</main>
      {/* Bottom padding on mobile leaves room for the fixed dock (visible below lg). */}
      <footer className="mx-auto w-full max-w-[1600px] px-5 pb-28 lg:pb-5">
        <VersionBadge />
      </footer>
    </div>
    <MobileDock items={primary} extra={extra} user={{ name: actor.name, role: ROLE_LABEL[actor.role], initials }} />
    <CommandPalette nav={[...items, { href: "/profile", label: "Mi perfil" }]} />
    <WhereAmI projects={visibleProjects.map((p) => ({ id: p.id, key: p.key, name: p.name }))} running={myRunning} userId={actor.id} />
    </LiveProvider>
  );
}
