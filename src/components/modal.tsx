"use client";

import { useEffect, useRef } from "react";

/** Diálogo nativo accesible (foco atrapado, Escape para cerrar). */
export function Modal({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`plate m-auto w-[calc(100%-2rem)] ${wide ? "max-w-2xl" : "max-w-md"} p-0 text-ink backdrop:bg-black/50 backdrop:backdrop-blur-sm`}
    >
      <div className="relative p-6">
        <span className="screw absolute left-3 top-3" aria-hidden />
        <span className="screw absolute right-3 top-3" aria-hidden />
        <div className="mb-5 flex items-center justify-between gap-4 px-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="btn btn-ghost h-8 w-8 justify-center p-0" aria-label="Cerrar">
            ✕
          </button>
        </div>
        {open && children}
      </div>
    </dialog>
  );
}
