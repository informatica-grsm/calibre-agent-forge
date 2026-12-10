"use client";

import { useState } from "react";

/** Selección múltiple de personas con casillas (envía un valor por persona marcada). */
export function PeoplePicker({
  name,
  legend,
  people,
  selected,
  onChange,
}: {
  name?: string;
  legend: string;
  people: { id: string; name: string }[];
  selected: string[];
  onChange?: (ids: string[]) => void;
}) {
  const [ids, setIds] = useState<string[]>(selected);
  const [q, setQ] = useState("");
  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    setIds(next);
    onChange?.(next);
  };
  const shown = people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <fieldset>
      <legend className="label flex w-full items-center justify-between">
        <span>{legend}</span>
        <span className="font-mono text-xs text-ink-3">{ids.length} sel.</span>
      </legend>
      {people.length > 6 && (
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar…" aria-label={`Filtrar ${legend}`} className="field mb-2 py-1.5 text-sm" />
      )}
      <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
        {shown.map((p) => {
          const on = ids.includes(p.id);
          return (
            <label
              key={p.id}
              className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--focus)] ${
                on ? "border-[var(--lume)] bg-lume-soft text-ink" : "border-line text-ink-2 hover:border-ink-3"
              }`}
            >
              <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(p.id)} />
              {on ? "✓ " : ""}
              {p.name}
            </label>
          );
        })}
        {shown.length === 0 && <span className="text-xs text-ink-3">Sin resultados</span>}
      </div>
      {name && ids.map((id) => <input key={id} type="hidden" name={name} value={id} />)}
    </fieldset>
  );
}
