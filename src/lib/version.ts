/** Build identity, inlined at build time by next.config.ts (NEXT_PUBLIC_*). */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "0.0.0";
export const BUILD_TIME = process.env.NEXT_PUBLIC_BUILD_TIME ?? "";
export const GIT_SHA = process.env.NEXT_PUBLIC_GIT_SHA ?? "";

/** «10 dic 2026, 14:05» in the report time zone; empty when the build time is unknown. */
export function formatBuildTime(iso: string = BUILD_TIME) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("es", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: process.env.REPORT_TZ || "America/Lima",
  }).format(d);
}
