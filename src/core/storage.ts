import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Almacenamiento de evidencias en disco (volumen Docker en producción).
 * La interfaz es mínima (guardar / leer / borrar) para poder cambiar a S3 / MinIO
 * sin tocar el resto del código.
 */
// turbopackIgnore: la ruta es de runtime (volumen), no debe incluirse en el trazado del build.
const ROOT = path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR ?? "./data/uploads");

function resolveKey(key: string) {
  const full = path.resolve(/*turbopackIgnore: true*/ ROOT, key);
  // Evita salir del directorio raíz con claves manipuladas.
  if (!full.startsWith(ROOT + path.sep)) throw new Error("Clave de almacenamiento inválida");
  return full;
}

const safeName = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(-80) || "archivo";

export async function saveFile(prefix: string, file: File) {
  const key = `${prefix}/${randomUUID()}-${safeName(file.name)}`;
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, Buffer.from(await file.arrayBuffer()));
  return { key };
}

export async function readStoredFile(key: string) {
  return readFile(resolveKey(key));
}

export async function removeFile(key: string) {
  await rm(resolveKey(key), { force: true });
}
