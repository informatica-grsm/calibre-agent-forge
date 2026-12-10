"use client";

import { useState } from "react";
import { ROLES, type Role } from "@/db/schema";
import { ROLE_LABEL } from "@/components/ui";
import { PERMISSIONS, ROLE_STORY, type Grant } from "../content";

function Mark({ g }: { g: Grant }) {
  if (g === true)
    return (
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ok text-[.65rem] text-plate" aria-label="Sí">
        ✓
      </span>
    );
  if (g === false)
    return (
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line text-[.65rem] text-ink-3" aria-label="No">
        ✕
      </span>
    );
  return (
    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-gold text-[.6rem] text-gold" aria-label="Con límites">
      ◐
    </span>
  );
}

/** Explorador de permisos: elige un rol y mira qué puede hacer; o compara los cuatro en la matriz. */
export function RoleExplorer({ mine }: { mine: Role }) {
  const [role, setRole] = useState<Role>(mine);
  const [matrix, setMatrix] = useState(false);
  const rows = PERMISSIONS.flatMap((g) => g.rows);
  const yes = rows.filter((r) => r.grants[role] === true).length;
  const partial = rows.filter((r) => typeof r.grants[role] === "string").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Rol" className="flex flex-wrap gap-1.5">
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={role === r}
              onClick={() => setRole(r)}
              className={`relative rounded-lg border px-3 py-1.5 text-sm transition-colors ${role === r ? "border-gold bg-plate text-ink shadow-sm" : "border-line text-ink-3 hover:text-ink"}`}
            >
              {ROLE_LABEL[r]}
              {r === mine && <span className="ml-1.5 rounded-full bg-gold-soft px-1.5 text-[.6rem] text-ink">tú</span>}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setMatrix((m) => !m)} aria-pressed={matrix} className="ml-auto text-xs text-lume hover:underline">
          {matrix ? "Ver por rol" : "Comparar los cuatro roles"}
        </button>
      </div>

      {!matrix ? (
        <>
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line-soft bg-bg/40 p-4">
            <div>
              <p className="engraved !text-[.6rem]">{ROLE_STORY[role].tagline}</p>
              <p className="text-lg font-medium text-ink">{ROLE_LABEL[role]}</p>
            </div>
            <div className="ml-auto flex gap-4 text-sm">
              <span className="flex items-center gap-1.5">
                <Mark g={true} /> {yes} completos
              </span>
              <span className="flex items-center gap-1.5">
                <Mark g="x" /> {partial} con límites
              </span>
              <span className="flex items-center gap-1.5">
                <Mark g={false} /> {rows.length - yes - partial} no
              </span>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {PERMISSIONS.map((g) => (
              <div key={g.title} className="rounded-xl border border-line-soft p-4">
                <p className="mb-2 flex items-center gap-2 font-medium text-ink">
                  <span className="text-gold" aria-hidden>
                    {g.icon}
                  </span>
                  {g.title}
                </p>
                <ul className="space-y-2">
                  {g.rows.map((r) => {
                    const v = r.grants[role];
                    return (
                      <li key={r.label} className={`flex gap-2.5 text-sm ${v === false ? "text-ink-3" : "text-ink-2"}`}>
                        <Mark g={v} />
                        <span>
                          <span className={v === false ? "line-through decoration-line" : ""}>{r.label}</span>
                          {typeof v === "string" && <span className="block text-xs text-gold">{v}</span>}
                          {r.hint && v !== false && <span className="block text-xs text-ink-3">{r.hint}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line-soft">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="sr-only">Permisos de cada rol</caption>
            <thead>
              <tr className="border-b border-line-soft">
                <th scope="col" className="engraved px-4 py-3 text-left font-normal">
                  Acción
                </th>
                {ROLES.map((r) => (
                  <th key={r} scope="col" className={`px-3 py-3 text-center font-normal ${r === mine ? "bg-gold-soft/30" : ""}`}>
                    <span className="engraved block !text-[.6rem]">{ROLE_LABEL[r]}</span>
                    {r === mine && <span className="text-[.6rem] text-gold">tú</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSIONS.map((g) => (
                <FragmentGroup key={g.title} title={g.title} icon={g.icon}>
                  {g.rows.map((r) => (
                    <tr key={r.label} className="border-b border-line-soft last:border-0">
                      <th scope="row" className="px-4 py-2 text-left font-normal text-ink-2">
                        {r.label}
                      </th>
                      {ROLES.map((ro) => (
                        <td key={ro} className={`px-3 py-2 ${ro === mine ? "bg-gold-soft/30" : ""}`} title={typeof r.grants[ro] === "string" ? (r.grants[ro] as string) : undefined}>
                          <span className="flex justify-center">
                            <Mark g={r.grants[ro]} />
                          </span>
                          {typeof r.grants[ro] === "string" && <span className="block text-center text-[.6rem] text-gold">{r.grants[ro] as string}</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </FragmentGroup>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="flex flex-wrap gap-4 text-xs text-ink-3">
        <span className="flex items-center gap-1.5">
          <Mark g={true} /> Puede
        </span>
        <span className="flex items-center gap-1.5">
          <Mark g="x" /> Puede, con límites
        </span>
        <span className="flex items-center gap-1.5">
          <Mark g={false} /> No puede
        </span>
      </p>
    </div>
  );
}

function FragmentGroup({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  return (
    <>
      <tr className="bg-bg/50">
        <th colSpan={5} scope="colgroup" className="px-4 py-1.5 text-left text-xs font-medium text-ink">
          <span className="mr-1.5 text-gold" aria-hidden>
            {icon}
          </span>
          {title}
        </th>
      </tr>
      {children}
    </>
  );
}
