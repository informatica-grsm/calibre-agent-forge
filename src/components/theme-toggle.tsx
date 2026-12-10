"use client";

/** Alterna modo claro / oscuro. El icono se resuelve por CSS, sin estado (sin parpadeo). */
export function ThemeToggle() {
  const toggle = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
  };

  return (
    <button type="button" onClick={toggle} className="btn btn-ghost h-9 w-9 justify-center p-0" aria-label="Cambiar modo claro / oscuro" title="Modo claro / oscuro">
      {/* Luna (visible en modo claro) */}
      <svg className="dark:hidden" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
        <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
      </svg>
      {/* Sol tipo esfera (visible en modo oscuro) */}
      <svg className="hidden dark:block" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
        <circle cx="12" cy="12" r="4.5" />
        {Array.from({ length: 12 }).map((_, i) => (
          <line key={i} x1="12" y1="1.5" x2="12" y2={i % 3 === 0 ? 4.5 : 3.3} transform={`rotate(${i * 30} 12 12)`} />
        ))}
      </svg>
    </button>
  );
}
