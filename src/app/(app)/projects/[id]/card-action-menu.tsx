"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clampCardMenu } from "@/lib/card-menu-position";

export type CardMenuAnchor = { x: number; y: number; anchor: HTMLElement; activityId: string };

export function CardActionMenu({ menu, canEdit, canDelete, onClose, onEdit, onDelete }: {
  menu: CardMenuAnchor; canEdit: boolean; canDelete: boolean;
  onClose: () => void; onEdit: () => void; onDelete: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => setPosition(clampCardMenu(menu.x, menu.y, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight));
    place();
    el.querySelector("button")?.focus();
    const outside = (e: PointerEvent) => { if (!el.contains(e.target as Node)) onClose(); };
    const scroll = () => onClose();
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [menu, onClose]);
  return createPortal(
    <div ref={ref} role="menu" aria-label="Acciones de actividad"
      className="plate fixed z-[80] w-48 max-w-[calc(100vw-16px)] p-1.5 shadow-lift"
      style={{ ...position, borderRadius: 12 }}
      onKeyDown={e => {
        const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === "Escape" || e.key === "Tab") {
          if (e.key === "Escape") { e.preventDefault(); menu.anchor.focus(); }
          onClose();
        } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
          e.preventDefault();
          const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 :
            (index + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
          buttons[next]?.focus();
        }
        e.stopPropagation();
      }}>
      <p className="engraved px-2.5 pb-1 pt-1.5" aria-hidden>Acciones</p>
      {canEdit && <button role="menuitem" type="button" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-lume-soft focus-visible:bg-lume-soft"
        onClick={onEdit}><span aria-hidden>✎</span> Editar</button>}
      {canDelete && <button role="menuitem" type="button" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-ruby hover:bg-ruby/10 focus-visible:bg-ruby/10"
        onClick={onDelete}><span aria-hidden>×</span> Eliminar</button>}
    </div>, document.body,
  );
}
