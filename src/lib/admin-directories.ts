import { z } from "zod";

export const DIRECTORY_PAGE_SIZE = 20;
export type DirectoryStatus = "current" | "active" | "inactive" | "archived";
type SearchParams = Record<string, string | string[] | undefined>;

const first = (value: SearchParams[string]) => Array.isArray(value) ? value[0] : value;

export function parseDirectoryQuery<T extends string>(params: SearchParams, types: readonly T[]) {
  const q = (first(params.q) ?? "").trim().slice(0, 100);
  const candidate = first(params.status);
  const status: DirectoryStatus = candidate === "active" || candidate === "inactive" || candidate === "archived"
    ? candidate : "current";
  const type = types.find((value) => value === first(params.type));
  const pageText = first(params.page) ?? "";
  const n = /^\d+$/.test(pageText) ? Number(pageText) : 1;
  return { q, status, type, page: Number.isSafeInteger(n) && n > 0 ? n : 1 };
}

export type DirectoryQuery<T extends string = string> = ReturnType<typeof parseDirectoryQuery<T>>;

export function directorySearch(value: string) {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

export function directoryPage(requested: number, count: number) {
  const pages = Math.max(1, Math.ceil(count / DIRECTORY_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, requested));
  return { page, pages, offset: (page - 1) * DIRECTORY_PAGE_SIZE };
}

export const userDetailsInput = z.strictObject({
  name: z.string().trim().min(2, "Nombre demasiado corto").max(80),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Correo inválido")),
});
