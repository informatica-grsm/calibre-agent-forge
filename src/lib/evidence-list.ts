export type EvidenceFilter = "all" | "images" | "files" | "texts" | "links";

type EvidenceLike = { type: string; runId: string | null };

export type EvidenceRunGroup<T extends EvidenceLike> = {
  runId: string | null;
  current: boolean;
  items: T[];
};

function matchesFilter(type: string, filter: EvidenceFilter) {
  if (filter === "all") return true;
  if (filter === "images") return type === "image";
  if (filter === "files") return type === "file";
  if (filter === "texts") return type === "text" || type === "log" || type === "test";
  return type === "link" || type === "pr";
}

export function countEvidenceByFilter<T extends { type: string }>(items: T[]) {
  return {
    all: items.length,
    images: items.filter((item) => matchesFilter(item.type, "images")).length,
    files: items.filter((item) => matchesFilter(item.type, "files")).length,
    texts: items.filter((item) => matchesFilter(item.type, "texts")).length,
    links: items.filter((item) => matchesFilter(item.type, "links")).length,
  };
}

export function filterEvidenceByType<T extends { type: string }>(items: T[], filter: EvidenceFilter) {
  return items.filter((item) => matchesFilter(item.type, filter));
}

export function groupEvidenceByRun<T extends EvidenceLike>(items: T[], currentRunId: string | null): EvidenceRunGroup<T>[] {
  const grouped = new Map<string | null, T[]>();
  for (const item of items) {
    const entries = grouped.get(item.runId) ?? [];
    entries.push(item);
    grouped.set(item.runId, entries);
  }

  const groups = [...grouped].map(([runId, entries]) => ({
    runId,
    current: currentRunId !== null && runId === currentRunId,
    items: entries,
  }));
  return groups.sort((left, right) => Number(right.current) - Number(left.current));
}
