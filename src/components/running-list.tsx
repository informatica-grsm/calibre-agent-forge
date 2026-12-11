import Link from "next/link";
import type { Dashboard } from "@/core/dashboard";
import { Elapsed } from "./elapsed";
import { Gear, PriorityJewel, RUN_KIND_LABEL } from "./ui";

/** Quién está trabajando ahora mismo: ejecuciones en curso (agentes y humanos). */
export function RunningList({ runs }: { runs: Dashboard["running"] }) {
  if (runs.length === 0) return <p className="py-6 text-center text-sm text-ink-3">Nadie está ejecutando actividades ahora mismo.</p>;
  return (
    <ul className="divide-y divide-line-soft">
      {runs.map((r) => (
        <li key={r.runId}>
          <Link href={`/projects/${r.projectId}?a=${r.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-lume-soft">
            <Gear size={26} className={`shrink-0 ${r.agentName ? "anim-spin-slow text-lume" : "text-ink-3"}`} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">
                <span className="font-medium">{r.agentName ?? "Trabajo humano"}</span>
                {r.kind !== "work" && <span className="ml-1.5 text-xs text-lume">{RUN_KIND_LABEL[r.kind]}</span>}
                {r.model && <span className="ml-1.5 font-mono text-[.7rem] text-ink-3">{r.model}</span>}
              </p>
              <p className="flex items-center gap-1.5 truncate text-xs text-ink-3">
                <PriorityJewel priority={r.priority} />
                <span className="font-mono">
                  {r.projectKey}-{r.number}
                </span>
                <span className="truncate">{r.title}</span>
              </p>
            </div>
            <div className="shrink-0 text-right">
              <Elapsed since={r.startedAt} className="font-mono text-sm" />
              <p className="text-[.65rem] text-ink-3">{r.userName ?? "—"}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
