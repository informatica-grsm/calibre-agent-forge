import type { Role } from "@/db/schema";

/** Valor de una celda de la matriz: sí, no, o «solo lo suyo» con una nota. */
export type Grant = true | false | string;

export type PermRow = { label: string; hint?: string; grants: Record<Role, Grant> };
export type PermGroup = { title: string; icon: string; rows: PermRow[] };

const all = (v: Grant): Record<Role, Grant> => ({ SUPER_ADMIN: v, ADMIN: v, QA: v, VIEWER: v, WORKER: v });

/**
 * Matriz de permisos. Refleja las reglas de src/core/permissions.ts, agents.ts, tokens.ts y
 * reports.ts: si cambian allí, actualízala aquí.
 */
export const PERMISSIONS: PermGroup[] = [
  {
    title: "Ver",
    icon: "👁",
    rows: [
      { label: "Ver proyectos y tableros", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: true, WORKER: "Solo donde participa" } },
      { label: "Ver el historial y las evidencias", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: true, WORKER: "De sus actividades" } },
      { label: "Ver reportes y descargarlos (CSV, Excel, PDF)", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: true, WORKER: "Solo sus datos" } },
      { label: "Ver qué agentes trabajan ahora", grants: { SUPER_ADMIN: true, ADMIN: true, QA: "Los suyos", VIEWER: true, WORKER: "Los suyos" } },
    ],
  },
  {
    title: "Trabajar actividades",
    icon: "⚙",
    rows: [
      { label: "Tomar una actividad (Inicio → Proceso)", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: false, WORKER: "Si está asignada" } },
      { label: "Adjuntar evidencias y comentar", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: false, WORKER: "Si está asignada" } },
      { label: "Enviar a Revisión", hint: "Exige al menos una evidencia y un resumen", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: false, WORKER: "Si está asignada" } },
      { label: "Liberar una actividad (Proceso → Inicio)", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: false, WORKER: "Si está asignada" } },
      { label: "Crear subtareas", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: false, WORKER: "En sus actividades" } },
      { label: "Reordenar tarjetas en una columna", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: false, WORKER: "Las suyas" } },
    ],
  },
  {
    title: "Revisar y decidir",
    icon: "◆",
    rows: [
      { label: "Aprobar (Revisión → Terminado)", grants: { SUPER_ADMIN: true, ADMIN: true, QA: false, VIEWER: false, WORKER: false } },
      { label: "Devolver para corregir (con motivo)", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: false, WORKER: false } },
      { label: "Reabrir una actividad terminada", grants: { SUPER_ADMIN: true, ADMIN: true, QA: true, VIEWER: false, WORKER: false } },
    ],
  },
  {
    title: "Organizar",
    icon: "▦",
    rows: [
      { label: "Crear y editar proyectos", grants: { SUPER_ADMIN: true, ADMIN: true, QA: false, VIEWER: false, WORKER: false } },
      { label: "Asignar personas a proyectos y actividades", grants: { SUPER_ADMIN: true, ADMIN: true, QA: "Solo en actividades", VIEWER: false, WORKER: false } },
      { label: "Crear, editar y eliminar actividades", grants: { SUPER_ADMIN: true, ADMIN: true, QA: "Crea y edita; no elimina", VIEWER: false, WORKER: false } },
      { label: "Configurar columnas y límites WIP", grants: { SUPER_ADMIN: true, ADMIN: true, QA: false, VIEWER: false, WORKER: false } },
    ],
  },
  {
    title: "Agentes y MCP",
    icon: "✦",
    rows: [
      { label: "Registrar agentes de IA", grants: { SUPER_ADMIN: "Para cualquiera", ADMIN: "Para cualquiera", QA: "Los suyos", VIEWER: false, WORKER: "Los suyos" } },
      { label: "Crear y revocar tokens MCP", grants: { SUPER_ADMIN: true, ADMIN: true, QA: "De sus agentes", VIEWER: false, WORKER: "De sus agentes" } },
      { label: "Que su agente apruebe o devuelva", hint: "El agente hereda los permisos de su responsable", grants: { SUPER_ADMIN: true, ADMIN: true, QA: "Solo devolver", VIEWER: false, WORKER: false } },
    ],
  },
  {
    title: "Administrar",
    icon: "♛",
    rows: [
      { label: "Crear usuarios y cambiar roles", grants: { SUPER_ADMIN: true, ADMIN: false, QA: false, VIEWER: false, WORKER: false } },
      { label: "Restablecer contraseñas", grants: { SUPER_ADMIN: true, ADMIN: false, QA: false, VIEWER: false, WORKER: false } },
      { label: "Activar o desactivar cuentas", grants: { SUPER_ADMIN: true, ADMIN: false, QA: false, VIEWER: false, WORKER: false } },
      { label: "Cambiar su propia contraseña y su perfil", grants: all(true) },
    ],
  },
];

export const ROLE_STORY: Record<Role, { tagline: string; metaphor: string; summary: string; firstSteps: { text: string; href: string }[] }> = {
  SUPER_ADMIN: {
    tagline: "El maestro relojero",
    metaphor: "Diseñas el taller: decides quién entra, con qué rol y qué movimientos se montan.",
    summary: "Tienes acceso total: usuarios, roles, contraseñas, proyectos, revisión y agentes. Eres el único que gestiona cuentas.",
    firstSteps: [
      { text: "Crea las cuentas de tu equipo con su rol", href: "/users" },
      { text: "Monta tu primer proyecto y asigna personas", href: "/projects" },
      { text: "Registra un agente y genera su token MCP", href: "/agents" },
      { text: "Revisa lo que llega a la cola de revisión", href: "/" },
    ],
  },
  ADMIN: {
    tagline: "El jefe de taller",
    metaphor: "Organizas el trabajo y das el visto bueno final: nada llega a Terminado sin tu aprobación.",
    summary: "Ves todo, creas proyectos y actividades, asignas personas y eres quien aprueba, devuelve o reabre. No gestionas cuentas de usuario.",
    firstSteps: [
      { text: "Crea un proyecto y define sus actividades", href: "/projects" },
      { text: "Asigna personas (y sus agentes) a cada actividad", href: "/projects" },
      { text: "Atiende la cola «Esperando revisión» del panel", href: "/" },
      { text: "Mide el flujo y descarga reportes", href: "/reports" },
    ],
  },
  QA: {
    tagline: "El inspector",
    metaphor: "Pruebas cada pieza por dentro y por fuera: puedes tocar todo lo que haga falta, salvo tirarla o darla por terminada.",
    summary: "Ves todo y puedes crear actividades y hacer casi todo dentro de una: editarla, moverla, comentar, adjuntar evidencias, devolverla o reabrirla. No eliminas nada ni la llevas a Terminado: eso es del Admin.",
    firstSteps: [
      { text: "Mira «Esperando revisión» en el panel", href: "/" },
      { text: "Prueba una actividad y adjunta tus evidencias", href: "/projects" },
      { text: "Devuelve con motivo lo que no pase la prueba", href: "/projects" },
      { text: "Conecta tu agente por MCP para probar con él", href: "/guide/mcp" },
    ],
  },
  VIEWER: {
    tagline: "El observador",
    metaphor: "Miras el movimiento a través del cristal: todo a la vista, sin tocar los engranajes.",
    summary: "Ves todos los proyectos, el historial, los agentes y los reportes, pero no puedes cambiar nada. Ideal para dirección o auditoría.",
    firstSteps: [
      { text: "Mira el estado general en el panel", href: "/" },
      { text: "Explora los tableros de cada proyecto", href: "/projects" },
      { text: "Consulta métricas y descarga reportes", href: "/reports" },
      { text: "Mira qué agentes están trabajando ahora", href: "/agents" },
    ],
  },
  WORKER: {
    tagline: "El artesano",
    metaphor: "Trabajas tus piezas de principio a fin, tú o tus agentes, y las entregas con pruebas para revisión.",
    summary: "Ves solo los proyectos y actividades donde participas. Tomas tus tareas, adjuntas evidencias y las envías a revisión; un Admin las aprueba.",
    firstSteps: [
      { text: "Abre el panel y mira «Mis actividades»", href: "/" },
      { text: "Toma una actividad: pásala a Proceso", href: "/projects" },
      { text: "Adjunta evidencias y envía a Revisión", href: "/projects" },
      { text: "Conecta tu agente por MCP para que trabaje contigo", href: "/guide/mcp" },
    ],
  },
};

export const GLOSSARY: [string, string][] = [
  ["Actividad", "Una pieza de trabajo del tablero, con referencia legible como WEB-12."],
  ["Fase", "Las cuatro etapas fijas: Inicio, Proceso, Revisión y Terminado. Las columnas personalizadas siempre pertenecen a una fase."],
  ["Ejecución", "Cada intento de trabajar una actividad. Si se devuelve, se abre una nueva ejecución: así se ve cuántos intentos hizo falta."],
  ["Evidencia", "Prueba del trabajo: imagen, log, enlace a PR o resultado de tests. Sin evidencia no se puede enviar a revisión."],
  ["Reserva", "Cada ejecución con agente tiene una reserva. Si vence sin latidos, la actividad vuelve a Inicio o se cierra la sesión de revisión/QA."],
  ["Latido (heartbeat)", "La señal periódica con la que un agente dice «sigo aquí» y comparte su avance. Mientras llegan, el volante de la tarjeta gira."],
  ["Devolución", "Cuando un Admin rechaza una entrega en Revisión, con un motivo. La actividad vuelve a Proceso y el agente la ve primero."],
  ["Token MCP", "La llave de un agente. Actúa en nombre de su responsable y nunca tiene más permisos que él."],
];
