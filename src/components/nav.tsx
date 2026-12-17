"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOutAction } from "@/app/actions";

type Item = { href: string; label: string };

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

/* Iconos de trazo fino, en el idioma del reloj (esfera, platina, volante, gráfica, puente). */
export function NavIcon({ href, className = "" }: { href: string; className?: string }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const icons: Record<string, React.ReactNode> = {
    "/": (
      <>
        <circle cx="12" cy="12" r="8.5" {...p} />
        <path d="M12 7v5l3 2" {...p} />
        <path d="M12 2.5v1.2M21.5 12h-1.2M12 21.5v-1.2M2.5 12h1.2" {...p} />
      </>
    ),
    "/projects": (
      <>
        <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" {...p} />
        <path d="M9.5 4.5v15M15 4.5v15" {...p} />
        <circle cx="6.5" cy="9" r=".6" fill="currentColor" />
      </>
    ),
    "/agenda": (
      <>
        <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" {...p} />
        <path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 14h2M14 14h2M8 17.5h2" {...p} />
      </>
    ),
    "/agents": (
      <>
        <circle cx="12" cy="12" r="3" {...p} />
        <path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M6 18l1.4-1.4M16.6 7.4 18 6" {...p} />
      </>
    ),
    "/reports": (
      <>
        <path d="M4 20h16" {...p} />
        <path d="M7 16.5v-5M12 16.5V7M17 16.5v-8" {...p} />
      </>
    ),
    "/supervision": (
      <>
        <path d="M2.8 12S5.6 5.8 12 5.8 21.2 12 21.2 12 18.4 18.2 12 18.2 2.8 12 2.8 12Z" {...p} />
        <circle cx="12" cy="12" r="3" {...p} />
      </>
    ),
    "/users": (
      <>
        <circle cx="9" cy="8.5" r="3" {...p} />
        <path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" {...p} />
        <path d="M16 6.5a2.5 2.5 0 1 1 0 5M17.5 14.8c1.5.6 2.5 2 3 4.2" {...p} />
      </>
    ),
    "/guide": (
      <>
        <path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5Z" {...p} />
        <path d="M12 6.5v13" {...p} />
      </>
    ),
    "/profile": (
      <>
        <circle cx="12" cy="9" r="3.5" {...p} />
        <path d="M5 20c1-3.5 3.8-5.5 7-5.5s6 2 7 5.5" {...p} />
      </>
    ),
    more: (
      <>
        <circle cx="6" cy="12" r="1.3" fill="currentColor" />
        <circle cx="12" cy="12" r="1.3" fill="currentColor" />
        <circle cx="18" cy="12" r="1.3" fill="currentColor" />
      </>
    ),
  };
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" className={className} aria-hidden>
      {icons[href] ?? icons.more}
    </svg>
  );
}

/** Navegación de escritorio: enlaces con subrayado de oro en la sección activa. */
export function Nav({ items }: { items: Item[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Principal" className="hidden items-center gap-1 lg:flex">
      {items.map((i) => {
        const active = isActive(path, i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={`relative rounded-lg px-2.5 py-1.5 text-sm transition-colors xl:px-3 ${active ? "text-ink" : "text-ink-2 hover:text-ink"}`}
          >
            {i.label}
            {active && <span className="absolute inset-x-2.5 -bottom-[13px] h-[2px] rounded bg-gold xl:inset-x-3" aria-hidden />}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Navegación móvil: un «dock» flotante abajo, al alcance del pulgar. La sección activa se eleva
 * sobre una corona con una joya de oro; «Más» abre una hoja con perfil, búsqueda, tema y salida.
 */
export function MobileDock({ items, extra, user }: { items: Item[]; extra: Item[]; user: { name: string; role: string; initials: string } }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(path);
  const sheet = useRef<HTMLDivElement>(null);
  // Al navegar, la hoja se cierra sola.
  if (open && openedAt !== path) setOpen(false);
  const moreActive = extra.some((e) => isActive(path, e.href));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    sheet.current?.querySelector<HTMLElement>("a, button")?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  const toggleTheme = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
  };
  const row = "flex w-full items-center gap-2.5 rounded-xl p-3 text-sm hover:bg-lume-soft";

  return (
    <>
      <nav aria-label="Principal" className="fixed inset-x-3 bottom-[max(.75rem,env(safe-area-inset-bottom))] z-40 lg:hidden">
        <div className="dock relative mx-auto flex max-w-md items-stretch justify-between rounded-[22px] px-1.5 pb-1 pt-2">
          {/* Bisel con marcas de minutos */}
          <svg className="pointer-events-none absolute left-6 right-6 top-0 h-1.5" preserveAspectRatio="none" viewBox="0 0 100 6" aria-hidden>
            {Array.from({ length: 41 }).map((_, i) => (
              <line key={i} x1={i * 2.5} y1="0" x2={i * 2.5} y2={i % 5 ? 2 : 4} stroke="var(--line)" strokeWidth=".35" />
            ))}
          </svg>
          {[...items, { href: "more", label: "Más" }].map((i) => {
            const active = i.href === "more" ? open || moreActive : !open && isActive(path, i.href);
            const inner = (
              <>
                <span className={`grid h-10 w-10 place-items-center rounded-full transition-all duration-300 ease-out ${active ? "dock-crown -translate-y-3.5" : ""}`}>
                  <NavIcon href={i.href} className={active ? "text-gold" : "text-ink-2"} />
                </span>
                <span className={`w-full truncate px-0.5 text-center text-[.62rem] leading-none tracking-wide transition-all duration-300 ${active ? "-translate-y-2 font-medium text-ink" : "text-ink-3"}`}>{i.label}</span>
                <span className={`dock-jewel absolute bottom-0 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rotate-45 transition-opacity duration-300 ${active ? "opacity-100" : "opacity-0"}`} aria-hidden />
              </>
            );
            const cls = "relative flex min-w-0 flex-1 flex-col items-center gap-0.5 pb-2";
            return i.href === "more" ? (
              <button
                key="more"
                type="button"
                className={cls}
                aria-expanded={open}
                aria-haspopup="dialog"
                onClick={() => {
                  setOpenedAt(path);
                  setOpen((o) => !o);
                }}
              >
                {inner}
              </button>
            ) : (
              <Link key={i.href} href={i.href} aria-current={isActive(path, i.href) ? "page" : undefined} className={cls}>
                {inner}
              </Link>
            );
          })}
        </div>
      </nav>

      {open && (
        <div className="fixed inset-0 z-30 lg:hidden" role="dialog" aria-modal="true" aria-label="Más opciones">
          <button type="button" aria-label="Cerrar" className="absolute inset-0 bg-black/35 backdrop-blur-[3px]" onClick={() => setOpen(false)} />
          <div ref={sheet} className="sheet-in plate absolute inset-x-3 bottom-[calc(max(.75rem,env(safe-area-inset-bottom))+5.5rem)] mx-auto max-w-md overflow-hidden p-2">
            <Link href="/profile" className="flex items-center gap-3 rounded-xl p-3 hover:bg-lume-soft">
              <span className="relative grid h-12 w-12 shrink-0 place-items-center rounded-full border border-line bg-plate-2 font-mono text-sm">
                <svg className="absolute inset-0" viewBox="0 0 48 48" aria-hidden>
                  {Array.from({ length: 12 }).map((_, k) => (
                    <line key={k} x1="24" y1="1.5" x2="24" y2="4" stroke="var(--gold)" strokeWidth="1" transform={`rotate(${k * 30} 24 24)`} />
                  ))}
                </svg>
                {user.initials}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{user.name}</span>
                <span className="engraved !text-[.6rem]">{user.role} · ver perfil</span>
              </span>
              <span className="text-ink-3" aria-hidden>›</span>
            </Link>
            <div className="my-1 h-px bg-line-soft" />
            <ul className="grid grid-cols-2 gap-1 p-1">
              {extra
                .filter((e) => e.href !== "/profile")
                .map((e) => (
                  <li key={e.href}>
                    <Link href={e.href} aria-current={isActive(path, e.href) ? "page" : undefined} className={`${row} ${isActive(path, e.href) ? "bg-lume-soft" : ""}`}>
                      <NavIcon href={e.href} className="text-gold" />
                      {e.label}
                    </Link>
                  </li>
                ))}
              <li>
                <button
                  type="button"
                  className={row}
                  onClick={() => {
                    setOpen(false);
                    window.dispatchEvent(new Event("open-command-palette"));
                  }}
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" className="text-gold" aria-hidden>
                    <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <path d="m20 20-4.2-4.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  Buscar
                </button>
              </li>
              <li>
                <button type="button" className={row} onClick={toggleTheme}>
                  <svg width="22" height="22" viewBox="0 0 24 24" className="text-gold" aria-hidden>
                    <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" />
                  </svg>
                  Claro / oscuro
                </button>
              </li>
            </ul>
            <div className="my-1 h-px bg-line-soft" />
            <form action={signOutAction} className="p-1">
              <button className={`${row} justify-center text-ruby`}>Salir</button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
