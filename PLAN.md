# Kanban para agentes de IA: plan mejorado

> Versión revisada del documento original. Se mantienen **todos** los requisitos y se añade lo que hace falta para que funcione bien con agentes (concurrencia, trazabilidad, reglas claras) y para **ver y sacar reportes**.

---

## 0. Qué se mejora respecto al documento original

| # | Hueco en el plan original | Mejora propuesta |
|---|---|---|
| 1 | El agente es solo un dato de texto al pasar a Proceso | El **agente es una entidad**: tiene identidad, token propio, un humano responsable y un historial. Así cada acción queda atribuida |
| 2 | No dice quién puede mover a cada columna | Se define una **máquina de estados** con reglas por rol (ver §3) |
| 3 | Columnas personalizables rompen las reglas y los reportes | Cada columna personalizada pertenece a una **fase fija** (Inicio / Proceso / Revisión / Fin). Las reglas y métricas usan la fase, no el nombre |
| 4 | Dos agentes pueden tomar la misma tarea | **Toma atómica (claim) con reserva temporal (lease)** y latido (heartbeat). Si el agente muere, la tarea se libera |
| 5 | La actividad es "simple" y el agente no tiene contexto suficiente | Campos pensados para agentes: **criterios de aceptación**, contexto, repositorio/rama, enlaces y dependencias |
| 6 | Evidencia = "una imagen" | Evidencia tipada: imagen, archivo, log, enlace a PR/commit, resultado de tests, texto. **Obligatoria** para pasar a Revisión |
| 7 | No hay rechazo en Revisión | Revisión puede **aprobar** (→ Fin) o **devolver** (→ Proceso) con motivo. El rechazo cuenta en reportes |
| 8 | No hay historial | **Registro de eventos inmutable** (quién, qué, cuándo, desde web o MCP). Es la base de la trazabilidad y de todos los reportes |
| 9 | No hay reportes | Módulo de **reportes y métricas** con exportación (§6) |
| 10 | No hay comunicación humano ↔ agente | **Comentarios** por actividad, legibles y escribibles por MCP |
| 11 | MCP sin detalles | Lista concreta de herramientas, errores con "siguiente paso" sugerido, idempotencia y un *prompt* de flujo de trabajo (§5) |
| 12 | Sin avisos | **Notificaciones y webhooks** (p. ej. "actividad enviada a Revisión") |

---

## 1. Conceptos

- **Proyecto**: tiene autor/encargado, miembros y su propio tablero.
- **Actividad**: unidad de trabajo dentro de un proyecto.
- **Columna**: personalizable (nombre, color, orden, límite WIP), siempre ligada a una **fase**:
  - `INICIO` (columna por defecto: *Inicio*)
  - `PROCESO` (*Proceso*)
  - `REVISION` (*Revisión*)
  - `FIN` (*Terminado / Fin*)
  - Ejemplo: "Bloqueado" o "QA" pueden ser columnas extra dentro de la fase `PROCESO` o `REVISION`.
- **Usuario**: persona con rol global.
- **Agente**: identidad de un agente de IA (Codex, Claude, OpenCode, MiniMax, Hermes…). Siempre actúa **en nombre de un usuario responsable** y nunca tiene más permisos que él.
- **Ejecución (Run)**: cada vez que un agente toma una actividad se crea una ejecución con inicio, fin, modelo, notas y, si el agente lo informa, tokens y coste. Una actividad devuelta y retomada tendrá varias ejecuciones.
- **Evidencia**: archivo o dato adjunto a una ejecución o actividad.
- **Evento**: registro inmutable de cada cambio.

---

## 2. Roles y permisos

| Acción | Super Admin | Admin | Visor | Asignado / Trabajador | Agente (vía MCP) |
|---|---|---|---|---|---|
| Ver todos los proyectos | ✅ | ✅ | ✅ | ❌ solo los suyos | ❌ solo los de su responsable |
| Crear / editar proyectos | ✅ | ❌ (opcional ✅) | ❌ | ❌ | ❌ |
| Gestionar usuarios, roles y agentes | ✅ | ❌ | ❌ | ❌ | ❌ |
| Crear / editar actividades | ✅ | ✅ | ❌ | ❌ (opcional: subtareas) | ❌ (opcional: subtareas) |
| Configurar columnas | ✅ | ✅ | ❌ | ❌ | ❌ |
| Tomar actividad (→ Proceso) | ✅ | ✅ | ❌ | ✅ las suyas | ✅ las de su responsable |
| Enviar a Revisión (con evidencia) | ✅ | ✅ | ❌ | ✅ las suyas | ✅ |
| Aprobar / devolver (Revisión → Fin / Proceso) | ✅ | ✅ | ❌ | ❌ | ❌ |
| Comentar | ✅ | ✅ | ❌ | ✅ | ✅ |
| Ver / exportar reportes | ✅ todo | ✅ todo | ✅ todo (solo lectura) | ✅ solo lo suyo | ✅ solo lo suyo |

Reglas clave:
- El **Visor** no puede ejecutar ninguna acción de escritura, tampoco por MCP.
- Un agente **nunca aprueba su propio trabajo**: la aprobación final es humana (Admin / Super Admin). Así el sistema sigue siendo confiable aunque lo usen sobre todo agentes.
- Los permisos se validan **en el servidor** en una sola capa compartida por la web y el MCP. Nunca solo en la interfaz.

### Panel de inicio
- **Asignado**: mis actividades por fase, lo que tengo en Proceso, lo devuelto para corregir, mis agentes activos.
- **Admin / Visor**: vista general: actividades por fase y proyecto, cola de Revisión pendiente, agentes trabajando ahora mismo, alertas (tareas atascadas, reservas vencidas), métricas resumidas.

---

## 3. Flujo y máquina de estados

```
INICIO ──claim──▶ PROCESO ──submit (≥1 evidencia + resumen)──▶ REVISION ──approve──▶ FIN
   ▲                │  ▲                                          │
   └──release───────┘  └────────────reject (motivo obligatorio)───┘
```

| Transición | Quién | Condiciones | Qué se registra |
|---|---|---|---|
| Inicio → Proceso (`claim`) | Asignado, su agente, Admin+ | No tomada por otro, dependencias resueltas, límite WIP no superado | Agente, responsable, modelo, inicio de ejecución, reserva (p. ej. 30 min renovable) |
| Proceso → Inicio (`release`) | Quien la tomó, Admin+, o automático al vencer la reserva | — | Motivo |
| Proceso → Revisión (`submit`) | Quien la tomó, Admin+ | **Mínimo 1 evidencia** y un resumen de lo realizado | Fin de ejecución, evidencias, resumen |
| Revisión → Fin (`approve`) | Admin, Super Admin | — | Revisor, fecha |
| Revisión → Proceso (`reject`) | Admin, Super Admin | **Motivo obligatorio** | Revisor, motivo; se suma al contador de rechazos |

Moverse **entre columnas de la misma fase** es libre para quien tenga permiso de editar el tablero.

---

## 4. Stack recomendado

Criterio: **un solo lenguaje (TypeScript), un solo contenedor de aplicación y PostgreSQL como pieza central** para datos, tiempo real y colas. Menos piezas significa menos problemas en Dokploy.

| Capa | Elección | Por qué |
|---|---|---|
| App web + API | **Next.js (App Router) + TypeScript** | Interfaz, API y servidor MCP en el mismo proceso y la misma imagen Docker |
| ORM | **Drizzle ORM** + drizzle-kit (migraciones) | Muy cercano a SQL, ligero y rápido, tipado completo. Permite SQL crudo, vistas y vistas materializadas para reportes sin pelear con el ORM. *(Alternativa: Prisma, más "mágico" pero con más peso y menos control para consultas analíticas)* |
| Base de datos | **PostgreSQL 16+** | Datos, `LISTEN/NOTIFY` para tiempo real y cola de trabajos |
| Tiempo real | **SSE (Server-Sent Events) alimentado por `LISTEN/NOTIFY`** | Cada cambio genera un evento → `NOTIFY` → los navegadores conectados lo reciben al instante. No requiere Redis. Si más adelante hay varias réplicas, se añade Redis pub/sub sin cambiar el resto |
| Autenticación | **Better Auth** | Login, sesiones, roles y **API keys** (tokens de agentes) listos. Tiene soporte para OAuth en MCP si se necesita más adelante |
| Validación | **Zod** | Un solo esquema por acción, compartido por la web y las herramientas MCP |
| MCP | **@modelcontextprotocol/sdk**, transporte **Streamable HTTP** en `/api/mcp` | Funciona en local y en producción. Codex, Claude Code y OpenCode se conectan por HTTP con cabecera `Authorization: Bearer <token>`. Para clientes que solo aceptan stdio, se usa un puente (`mcp-remote`) |
| Archivos / evidencias | **S3 compatible: MinIO** (en el mismo compose) | URLs firmadas para subir archivos grandes sin pasar por la app |
| Trabajos en segundo plano | **pg-boss** (cola sobre PostgreSQL) | Liberar reservas vencidas, refrescar métricas, reportes programados, webhooks. Sin Redis |
| UI | **Tailwind CSS v4 + Radix UI / shadcn** (muy personalizado), **dnd-kit** (arrastrar accesible con teclado), **Motion** | Base accesible sobre la que construir el diseño propio |
| Gráficas | **Apache ECharts** o **Recharts** | Reportes interactivos |
| Exportación | **CSV**, **XLSX** (exceljs) y **PDF** (render de la vista del reporte con Playwright) | Reportes descargables y programables |
| Despliegue | **Docker multi-stage + docker-compose** (app, postgres, minio) | Se importa directo en Dokploy. Migraciones automáticas al arrancar y healthcheck en `/api/health` |

> Antes de iniciar, fija las versiones estables vigentes de cada dependencia en `package.json`.

### Estructura sugerida

```
/src
  /app            → páginas (tablero, panel, reportes, admin) y rutas API
  /app/api/mcp    → servidor MCP (Streamable HTTP)
  /app/api/events → stream SSE
  /core           → lógica de negocio: casos de uso + permisos + máquina de estados
                    (lo usan igual la web y el MCP, una sola fuente de verdad)
  /db             → esquema Drizzle, migraciones, vistas de reportes
  /jobs           → trabajos pg-boss
  /ui             → sistema de diseño "skeleton"
```

---

## 5. Integración MCP (el núcleo del sistema)

### 5.1 Autenticación de agentes
- El Super Admin (o el propio usuario, si se permite) crea un **agente** y obtiene un **token** con: responsable, proyectos permitidos, alcances (`read`, `work`, `comment`), caducidad y revocación.
- Toda llamada MCP se resuelve como *agente X actuando por el usuario Y*. Los permisos son la intersección de ambos.
- Mismo endpoint en local (`http://localhost:3000/api/mcp`) y en producción (`https://tu-dominio/api/mcp`).

### 5.2 Herramientas

| Herramienta | Qué hace |
|---|---|
| `whoami` | Devuelve el agente, su responsable, rol, proyectos y qué puede hacer |
| `list_projects` | Proyectos visibles |
| `list_activities` | Filtros: proyecto, fase, prioridad, `assigned_to_me`, `available` |
| `get_next_activity` | Sugiere la siguiente tarea disponible por prioridad y dependencias |
| `get_activity` | Detalle completo: descripción, criterios de aceptación, contexto, comentarios, historial, evidencias, motivo del último rechazo |
| `claim_activity` | Toma atómica → Proceso. Registra agente, modelo y reserva |
| `heartbeat` | Renueva la reserva y opcionalmente informa progreso (`%`, nota) |
| `add_comment` | Comentario o pregunta para el humano |
| `upload_evidence` | Archivo pequeño en base64, texto, log o enlace. Para archivos grandes devuelve una URL firmada |
| `submit_for_review` | → Revisión. Exige resumen y al menos 1 evidencia |
| `release_activity` | Devuelve a Inicio con motivo (no puede o no debe continuar) |
| `review_activity` | Aprobar o devolver. **Solo** con token de Admin / Super Admin |
| `create_activity` | Solo Admin+ (u opcionalmente subtareas para agentes) |
| `get_report` | Métricas resumidas por proyecto o agente, según permisos |

**Recursos MCP**: `project://{id}/board` y `activity://{id}`, para que el agente lea el contexto como documento.
**Prompt MCP**: `work_on_next_task`, que explica el flujo completo al agente: *whoami → get_next_activity → claim → (heartbeat) → upload_evidence → submit_for_review*, y qué hacer si se la devuelven.

### 5.3 Para que los agentes no se equivoquen
- Las **descripciones de las herramientas** dicen cuándo usarlas y en qué fase debe estar la actividad.
- **Errores accionables**, con código y siguiente paso, por ejemplo:
  `{ "error": "EVIDENCE_REQUIRED", "message": "Para pasar a Revisión necesitas al menos 1 evidencia", "next_step": "upload_evidence" }`
- **Idempotencia**: las acciones aceptan `idempotency_key`, así un reintento no duplica evidencias ni transiciones.
- **Concurrencia**: `claim` usa `UPDATE … WHERE status = 'INICIO' AND locked_by IS NULL` (o `SELECT … FOR UPDATE SKIP LOCKED`) y solo gana uno.
- Las respuestas son **JSON compacto** y con IDs legibles (`PRJ-12`, `ACT-345`) para que el agente las cite.

### 5.4 Ejemplo de configuración de clientes
```toml
# Codex (~/.codex/config.toml)
[mcp_servers.kanban]
url = "https://tu-dominio/api/mcp"
bearer_token_env_var = "KANBAN_TOKEN"
```
```bash
# Claude Code
claude mcp add --transport http kanban https://tu-dominio/api/mcp --header "Authorization: Bearer $KANBAN_TOKEN"
```
*(Comprueba la sintaxis exacta en la documentación vigente de cada cliente. OpenCode, MiniMax y Hermes se configuran igual, por URL + cabecera, o vía `mcp-remote` si solo aceptan stdio.)*

---

## 6. Reportes y visualización

Todo sale de la tabla de **eventos** y de las **ejecuciones**, así que cualquier métrica se puede recalcular hacia atrás.

### Métricas
- **Flujo**: actividades por fase, WIP actual, *throughput* (terminadas por día o semana), diagrama de flujo acumulado (CFD).
- **Tiempos**: *lead time* (creación → Fin), *cycle time* (Proceso → Fin), tiempo medio en cada columna, tiempo en Revisión esperando a un humano (cuello de botella típico con agentes).
- **Calidad**: tasa de rechazo en Revisión, número de rechazos por actividad, motivos más frecuentes.
- **Por agente**: tareas completadas, tasa de aprobación al primer intento, tiempo medio por tarea, reservas vencidas (tareas abandonadas), tokens y coste si el agente los informa.
- **Por persona y proyecto**: avance (%), tareas atascadas (sin *heartbeat* o demasiado tiempo en una fase), cumplimiento de fechas.

### Vistas
- **Tablero Kanban** en tiempo real.
- **Lista / tabla** con filtros avanzados (para programadores: filtros por texto tipo `phase:revision agent:codex priority:high`).
- **Línea de tiempo** de cada actividad (todos los eventos, ejecuciones y evidencias).
- **Panel de agentes en vivo**: quién está trabajando en qué y desde hace cuánto.
- **Reportes** con rango de fechas, proyecto, agente y persona.

### Exportación
- CSV / XLSX de cualquier tabla o reporte.
- PDF del reporte (resumen ejecutivo + gráficas + detalle).
- **Reportes programados** (semanal por proyecto) enviados por correo o webhook.
- Rendimiento: vistas materializadas refrescadas por pg-boss cada pocos minutos para que los reportes sean instantáneos.

---

## 7. Modelo de datos (resumen)

```
users            id, name, email, role (SUPER_ADMIN|ADMIN|VIEWER|WORKER), active
agents           id, name, kind (codex|claude|opencode|minimax|hermes|other), owner_user_id, active
api_tokens       id, agent_id | user_id, hash, scopes[], project_ids[], expires_at, revoked_at, last_used_at
projects         id, key (PRJ), name, description, owner_user_id, archived_at
project_members  project_id, user_id
columns          id, project_id, name, phase (INICIO|PROCESO|REVISION|FIN), position, wip_limit, color
activities       id, project_id, number, title, description, acceptance_criteria, context (jsonb: repo, branch, links),
                 priority (P0..P3), column_id, assignee_user_id, created_by, due_at,
                 locked_by_agent_id, lock_expires_at, reject_count, position, created_at, updated_at
activity_deps    activity_id, depends_on_activity_id
runs             id, activity_id, agent_id, user_id, model, started_at, ended_at, status, summary,
                 tokens_in, tokens_out, cost
evidences        id, activity_id, run_id, type (image|file|log|link|pr|test|text), storage_key | url | content,
                 mime, size, created_by
comments         id, activity_id, author_user_id | author_agent_id, body, created_at
events           id, project_id, activity_id, actor_user_id, actor_agent_id, via (web|mcp|system),
                 type, from_column_id, to_column_id, payload (jsonb), created_at   ← inmutable
webhooks         id, project_id, url, events[], secret
```

Índices clave: `activities(project_id, column_id)`, `activities(assignee_user_id)`, `events(activity_id, created_at)`, `events(project_id, created_at)`.

---

## 8. Dirección de diseño: "Skeleton"

Concepto: **el tablero como un calibre de reloj skeleton**. La estructura se ve, cada pieza tiene un propósito y el movimiento comunica el estado.

- **Metáforas funcionales, no decorativas**
  - Las 4 fases son los **puentes** del movimiento, con líneas finas de construcción visibles (rejilla técnica, marcas de minutos como reglas).
  - Cada actividad en Proceso muestra un **anillo de progreso tipo volante**, que gira suavemente mientras el agente envía *heartbeats* y se detiene si la reserva vence.
  - Los eventos en tiempo real llegan con un leve "tic" visual de escape, nunca intrusivo.
  - Las prioridades se marcan como **rubíes / joyas** (P0 a P3) con forma distinta además del color, por accesibilidad.
- **Capas y profundidad**: fondo con grabado tipo *côtes de Genève* muy sutil, tarjetas con bordes biselados finos y sombras de capa (placa → puente → tarjeta).
- **Modo oscuro "carbono y lume"**: negro carbón, acero cepillado, acentos de lumen verde-azulado y oro viejo.
- **Modo claro "acero pulido y nácar"**: blancos cálidos, grises plata, tinta azul acero, acentos de oro.
- **Tipografía**: una display técnica elegante para títulos y **monoespaciada** (p. ej. JetBrains Mono o IBM Plex Mono) para IDs, tiempos y métricas.
- **Para programadores**: paleta de comandos (`Ctrl/Cmd + K`), atajos de teclado para mover tarjetas, IDs copiables, vista de JSON del evento.
- **Accesibilidad**: contraste WCAG AA en ambos modos, arrastrar y soltar operable con teclado (dnd-kit), `prefers-reduced-motion` apaga giros y animaciones, nunca transmitir estado solo con color.
- **Tokens de diseño** (colores, radios, sombras, tiempos de animación) definidos como variables CSS desde el día 1 para mantener los dos modos coherentes.

---

## 9. Seguridad y operación
- Contraseñas hasheadas (Better Auth), sesiones seguras, límite de intentos de login.
- Tokens de agente guardados como **hash**, con caducidad y revocación inmediata.
- *Rate limiting* por token en `/api/mcp`.
- Validación de tipo y tamaño de las evidencias. Archivos privados en MinIO, siempre servidos con URL firmada.
- Copias de seguridad de PostgreSQL y MinIO (Dokploy permite programarlas).
- Logs estructurados y `/api/health` para el healthcheck de Dokploy.

---

## 10. Hoja de ruta

| Fase | Entregable |
|---|---|
| **1. Base** | Docker compose, esquema y migraciones, login, roles, CRUD de proyectos, columnas y actividades, tablero con arrastrar y soltar |
| **2. Flujo** | Máquina de estados, permisos en `/core`, evidencias en MinIO, comentarios, registro de eventos |
| **3. Tiempo real** | SSE + `LISTEN/NOTIFY`, panel de inicio por rol, panel de agentes en vivo |
| **4. MCP** | Agentes y tokens, herramientas MCP, claim/lease/heartbeat, prompt de flujo, pruebas con Codex / Claude Code / OpenCode |
| **5. Reportes** | Métricas, vistas materializadas, gráficas, exportación CSV/XLSX/PDF, reportes programados |
| **6. Diseño y pulido** | Sistema de diseño skeleton completo, modo claro/oscuro, paleta de comandos, filtros de texto y vista de lista, accesibilidad (webhooks descartados: los reportes son solo descargas) |

> Recomendación: implementar el diseño base (tokens y modos) en la fase 1 aunque se pula en la 6, para no rehacer componentes.

---

## 11. Decisiones tomadas
1. **Admin** puede crear y editar proyectos (además del Super Admin). Solo el Super Admin gestiona usuarios.
2. **Agentes** pueden crear subtareas (`parentId` en actividades; herramienta MCP en la fase 4).
3. Se registran **tokens y coste** por ejecución (tabla `runs`, fase 4).
4. Reportes: **solo descarga dentro del sistema** (CSV / XLSX / PDF). Sin correo ni webhooks de reportes.
5. Actividades y proyectos tienen **varios asignados**.
6. Evidencias guardadas **en disco** (volumen Docker `uploads`) en lugar de MinIO: una pieza menos en Dokploy. La interfaz de `src/core/storage.ts` permite cambiar a S3/MinIO más adelante sin tocar el resto.
7. La máquina de estados aplica **también a Admin**: ningún rol puede saltarse fases (p. ej. Proceso → Fin) para que la trazabilidad sea completa.
8. Tokens de agente en tabla propia (`api_tokens`, hash SHA-256, alcances, proyectos, caducidad) en lugar del plugin de API keys de Better Auth: el token pertenece al **agente**, no al usuario, y así los permisos son la intersección agente ∩ responsable ∩ token.
9. MCP **sin estado** (una instancia por petición, respuestas JSON): escala con varias réplicas sin sesiones pegajosas en Dokploy.
