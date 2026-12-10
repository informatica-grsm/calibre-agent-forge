/**
 * Public path prefix the app is served under (e.g. "/frontend/calibre-forge").
 * Empty when served from the domain root. Inlined at build time (NEXT_PUBLIC_*).
 * Next.js adds it automatically to <Link>, router and redirect(); use withBase()
 * for raw fetch / EventSource / <a href> / <img src> URLs.
 */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

export const withBase = (path: string) => `${BASE_PATH}${path}`;
