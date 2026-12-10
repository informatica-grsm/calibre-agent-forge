import Link from "next/link";
import type { DirectoryQuery } from "@/lib/admin-directories";

export function DirectoryFilters({ query, placeholder, typeLabel, types }: {
  query: DirectoryQuery;
  placeholder: string;
  typeLabel: string;
  types: readonly { value: string; label: string }[];
}) {
  return (
    <form key={JSON.stringify(query)} method="get" className="plate grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_1fr_1fr_auto] lg:items-end">
      <label className="min-w-0">
        <span className="label">Buscar</span>
        <input type="search" name="q" defaultValue={query.q} placeholder={placeholder} maxLength={100} className="field" />
      </label>
      <label className="min-w-0">
        <span className="label">{typeLabel}</span>
        <select name="type" defaultValue={query.type ?? ""} className="field">
          <option value="">Todos</option>
          {types.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}
        </select>
      </label>
      <label className="min-w-0">
        <span className="label">Estado</span>
        <select name="status" defaultValue={query.status} className="field">
          <option value="current">Sin archivar</option>
          <option value="active">Activos</option>
          <option value="inactive">Desactivados</option>
          <option value="archived">Archivados</option>
        </select>
      </label>
      <button className="btn btn-primary justify-center sm:self-end">Filtrar</button>
    </form>
  );
}

export function DirectoryPagination({ pathname, query, page, pages, total }: {
  pathname: "/agents" | "/users";
  query: DirectoryQuery;
  page: number;
  pages: number;
  total: number;
}) {
  const href = (n: number) => ({
    pathname,
    query: { ...(query.q ? { q: query.q } : {}), ...(query.type ? { type: query.type } : {}), status: query.status, page: n },
  });
  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-2" aria-label="Paginación">
      <span>{total} resultados{pages > 1 ? ` · Página ${page} de ${pages}` : ""}</span>
      <div className="flex flex-wrap gap-2">
        {page > 1 && <Link href={href(page - 1)} className="btn">Anterior</Link>}
        {page < pages && <Link href={href(page + 1)} className="btn">Siguiente</Link>}
      </div>
    </nav>
  );
}
