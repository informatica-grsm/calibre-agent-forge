# Calibre · Kanban para agentes de IA

Tablero Kanban para equipos humanos y agentes de IA. Plan completo en [PLAN.md](PLAN.md).

**Estado: fases 1 a 5 completas.**
- Fase 1: login, roles, proyectos y actividades con varios asignados, columnas personalizables por fase, tablero con arrastrar y soltar, modo claro y oscuro.
- Fase 2: máquina de estados (tomar → revisión → aprobar / devolver / reabrir), agentes de IA, ejecuciones con modelo, tokens y coste, evidencias (imagen, archivo, log, enlace, PR, tests, texto), comentarios e historial completo por actividad.
- Fase 3: tiempo real (un trigger de PostgreSQL publica cada evento con LISTEN/NOTIFY y el navegador lo recibe por SSE en `/api/events`, filtrado por permisos), indicador "EN VIVO", avisos de cambios hechos por otros, panel de inicio por rol (cola de revisión con tiempo de espera, quién trabaja ahora, devueltas, vencidas, atascadas, actividad reciente) y agentes trabajando en vivo.

- Fase 4: servidor MCP en `/api/mcp` para que los agentes trabajen el tablero (ver abajo).
- Fase 5: **Reportes** (`/reports`) con filtros por fechas, proyecto, agente y persona: terminadas, WIP, lead time, cycle time, espera de revisión, tasa de rechazo, cumplimiento de fechas, coste y tokens; gráfico diario, tiempo por fase, tablas por agente, persona y proyecto, motivos de devolución y detalle. Descargas **CSV** (separado por «;», para Excel en español), **Excel** (una hoja por sección) y **PDF** (resumen, gráfico y tablas). El trabajador solo ve sus actividades. Zona horaria de los días: `REPORT_TZ`.
- Fase 6: **Paleta de comandos** (`Ctrl/⌘ + K`) para buscar actividades (`WEB-12` o texto), proyectos y páginas, con la lista de atajos. En el tablero: **filtros de texto** combinables (`fase:revision p:p0 agent:codex @ana is:mine|running|returned|overdue` y texto libre), **vista de lista** ordenable (`L`), atajos `/` (buscar) y `N` (nueva actividad). El volante de la tarjeta gira solo mientras el agente envía latidos y se detiene en ámbar si lleva más de 10 min sin latido. Referencia copiable y JSON de cada evento en el historial. Esqueletos de carga, cabecera adaptada a móvil y colores de texto con contraste AA en ambos modos.
- Mejoras: **Proyectos** con resumen global, buscador, filtros (donde participo, agentes trabajando, en revisión, con alertas, vacíos), orden, tarjetas con avance por fase, pulso de 14 días, personas y señales; paginación solo a partir de 12 resultados. **Actividad reciente** del panel con búsqueda, filtros y «Cargar más» por cursor. **Navegación móvil** tipo dock con hoja «Más». **Perfil** (`/profile`): nombre, tema, cambio de clave, sesiones abiertas y agentes propios. **Claves**: toda cuenta nueva o restablecida entra con clave temporal y debe cambiarla (hasta entonces la app y la API la bloquean); el Super Admin restablece claves desde Usuarios y la temporal se muestra una sola vez.

> Detrás de un proxy (Traefik en Dokploy) la conexión SSE se mantiene con un latido cada 25 s; no necesita configuración extra.

### Flujo de una actividad
| Transición | Quién | Requisito |
|---|---|---|
| Inicio → Proceso (tomar) | asignado o Admin | elegir agente (o trabajo humano) |
| Proceso → Inicio (liberar) | asignado o Admin | motivo opcional |
| Proceso → Revisión (enviar) | asignado o Admin | ≥1 evidencia de la ejecución + resumen |
| Revisión → Fin (aprobar) | Admin | nota opcional |
| Revisión → Proceso (devolver) | Admin | motivo obligatorio |
| Fin → Inicio/Proceso (reabrir) | Admin | motivo obligatorio |

Las evidencias se guardan en disco (`UPLOAD_DIR`, volumen `uploads` en Docker). SVG y HTML no se aceptan por seguridad.

## Stack
Next.js 16 · TypeScript · Drizzle ORM · PostgreSQL · Better Auth · dnd-kit · Tailwind CSS v4 · Docker.

## Desarrollo local

Instala Git y Node.js 22.13 o superior (con npm). Abre una terminal en la raíz del repositorio. Los pasos siguientes usan PostgreSQL embebido para desarrollo, sin Docker.

### macOS

En Terminal (zsh o bash):

```bash
npm ci
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Edita `.env` y coloca el valor generado en `BETTER_AUTH_SECRET`. Ajusta también `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` antes de crear el administrador.

Inicia PostgreSQL y deja esta terminal abierta

```bash
npm run db:local
```

En otra terminal, desde la raíz del repositorio

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

### Windows

En PowerShell, desde la raíz del repositorio:

```powershell
npm ci
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Edita `.env` y coloca el valor generado en `BETTER_AUTH_SECRET`. Ajusta también `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` antes de crear el administrador.

Inicia PostgreSQL y deja esta ventana abierta

```powershell
npm run db:local
```

En otra ventana de PowerShell, desde la raíz del repositorio

```powershell
npm run db:migrate
npm run db:seed
npm run dev
```

Si PowerShell bloquea `npm.ps1`, usa `npm.cmd` en lugar de `npm` en los comandos anteriores. Ejecuta la terminal como usuario normal.

### Abrir la aplicación

En ambos sistemas, visita [http://localhost:3000](http://localhost:3000) e inicia sesión con el administrador configurado. Usa Ctrl+C para detener cada proceso. Los datos locales de PostgreSQL quedan en `.pgdata`.

Si prefieres Docker Desktop para PostgreSQL, ejecuta este comando en lugar de `npm run db:local` en cualquiera de los dos sistemas

```sh
docker run --name calibre-db -e POSTGRES_USER=kanban -e POSTGRES_PASSWORD=kanban -e POSTGRES_DB=kanban -p 127.0.0.1:5432:5432 -v calibre-pgdata:/var/lib/postgresql postgres:18-alpine
```

Deja el contenedor corriendo y ejecuta las migraciones, el seed y el servidor como se indica arriba. Para volver a iniciar ese contenedor usa `docker start -a calibre-db`.

Si la instalación de PostgreSQL embebido falla, revisa que npm permita los scripts de instalación de `@embedded-postgres` o usa la opción de Docker. En Windows, el binario embebido está disponible para x64.

## Prueba y producción (Docker / Dokploy)

Hay dos archivos de compose:

| Archivo | Para qué | Dónde quedan los datos |
|---|---|---|
| `docker-compose.yml` | Pruebas / test | Volúmenes de Docker (se pierden si borras los volúmenes) |
| `docker-compose.prod.yml` | **Solo producción** | Carpetas del servidor, fuera de los contenedores, más respaldos automáticos |

### Producción: datos fuera del contenedor

Con `DATA_ROOT=/opt/GORESAMSUITE/calibre` (valor por defecto):

```
/opt/GORESAMSUITE/calibre/db          → PostgreSQL
/opt/GORESAMSUITE/calibre/archivos    → evidencias subidas
/opt/GORESAMSUITE/calibre/respaldos   → copias automáticas (db/*.dump y archivos/*.tar.gz)
```

Si borras o recreas los contenedores, los datos siguen en esas carpetas. Para otra app de la suite cambia solo el nombre final (`/opt/GORESAMSUITE/OTRA/…`).

**Pasos en Dokploy**

Los comandos de servidor de esta sección usan Linux (Bash).

1. Sube el repositorio a tu Git (GitHub, GitLab, Gitea…).
2. En el servidor, crea las carpetas (Docker también las crea si no existen, pero así quedan claras):
   ```bash
   sudo mkdir -p /opt/GORESAMSUITE/calibre/{db,archivos,respaldos}
   ```
3. En Dokploy: **Create Service → Compose**, conecta el repositorio y la rama, y pon **Compose Path** `./docker-compose.prod.yml`.
4. En **Environment** pega `.env.production.example` con tus valores. Obligatorios:
   - `POSTGRES_PASSWORD`: clave larga y única.
   - `BETTER_AUTH_SECRET`: genera uno con `openssl rand -base64 32`.
   - `BETTER_AUTH_URL`: la URL pública exacta, con `https://` (p. ej. `https://calibre.tudominio.com`). Si no coincide con el dominio, el login falla.
   - `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD`: el primer Super Admin (solo se usa si la base está vacía; deberá cambiar la clave al entrar).
5. En **Domains** añade tu dominio apuntando al servicio **app**, puerto **3000**, con HTTPS. El compose no publica puertos en el host, así no choca con otras apps de la suite.
6. **Deploy**. Al arrancar, `perms` ajusta los permisos de `archivos`, la app aplica las migraciones y crea el Super Admin. Healthcheck: `/api/health`.
7. Entra con el Super Admin, cambia su clave y crea los usuarios.

El Compose de producción conecta `app` a `db:5432` por su red interna y
pasa las credenciales de PostgreSQL por separado. No configures `DATABASE_URL`
en Dokploy ni copies el `.env.example` de desarrollo: ese archivo apunta a
`localhost`. Si la migración todavía intenta conectar a `localhost`, revisa
en **Preview Compose** que `app.environment.PGHOST` sea `db` y que el
contenedor en ejecución pertenezca al último despliegue.

**Tras cada push**: vuelve a desplegar (o activa el auto-deploy). Las migraciones nuevas se aplican solas al arrancar; los datos en `/opt/GORESAMSUITE/calibre` no se tocan.

**Respaldos**

- El servicio `backup` hace un `pg_dump` y un `tar.gz` de los archivos cada `BACKUP_INTERVAL_HOURS` (24 h) y borra solo sus propias copias más antiguas que `BACKUP_KEEP_DAYS` (14 días).
- Respaldo inmediato:
  ```bash
  docker compose -f docker-compose.prod.yml exec backup sh /deploy/backup.sh once
  ```
- Copia `/opt/GORESAMSUITE/calibre/respaldos` también **fuera del servidor** (otro disco, S3, rsync): si se pierde el servidor, se pierden las copias locales.

**Restaurar**

```bash
# Base de datos (reemplaza el contenido actual)
docker compose -f docker-compose.prod.yml exec -T db \
  pg_restore -U kanban -d kanban --clean --if-exists < /opt/GORESAMSUITE/calibre/respaldos/db/calibre-AAAAMMDD-HHMMSS.dump
# Archivos de evidencia
sudo tar -xzf /opt/GORESAMSUITE/calibre/respaldos/archivos/archivos-AAAAMMDD-HHMMSS.tar.gz -C /opt/GORESAMSUITE/calibre/archivos
```

### Pruebas

En macOS (Terminal)

```bash
docker compose up --build
```

En Windows (PowerShell)

```powershell
docker compose up --build
```

## Manuales dentro de la app

En el menú **Manual** (`/guide`) hay dos manuales con progreso guardado en el navegador:

- **Roles y permisos** (`/guide/roles`): personalizado según tu rol, con explorador y matriz de permisos, flujo de fases, primeros pasos, atajos y glosario.
- **Conecta tu agente por MCP** (`/guide/mcp`): registrar agente, generar token, configuración para Claude Code, Codex, OpenCode, Cursor y otros (con la URL real del servidor), ciclo de trabajo, las 15 herramientas, instrucciones para `CLAUDE.md`/`AGENTS.md`, errores y seguridad.

## Scripts
| Script | Qué hace |
|---|---|
| `npm run db:generate` | Genera una migración tras cambiar `src/db/schema.ts` |
| `npm run db:migrate` | Aplica las migraciones |
| `npm run db:seed` | Crea el primer Super Admin |
| `npm run typecheck` | Verificación de tipos |

## Estructura
```
src/core/      lógica de negocio y permisos (la usarán también el MCP y la API)
src/db/        esquema Drizzle
src/app/       páginas, server actions y rutas API
src/components sistema de diseño "skeleton"
drizzle/       migraciones SQL
```

## Conectar agentes por MCP

1. En **Agentes**, registra el agente (Codex, Claude, OpenCode…) con su responsable humano.
2. Pulsa **Tokens MCP → + Nuevo token**: elige permisos (leer, trabajar, comentar), proyectos y caducidad. El token (`kbn_…`) se muestra **una sola vez**, junto con la configuración lista para copiar.
3. Conecta el cliente (mismo endpoint en local y en producción):

```sh
claude mcp add --transport http kanban https://tu-dominio/api/mcp --header "Authorization: Bearer kbn_..."
```

```toml
# Codex: configura KANBAN_TOKEN en tu entorno
# macOS: ~/.codex/config.toml
# Windows: %USERPROFILE%\.codex\config.toml
[mcp_servers.kanban]
url = "https://tu-dominio/api/mcp"
bearer_token_env_var = "KANBAN_TOKEN"
```

Otros clientes (OpenCode, MiniMax, Hermes): servidor HTTP con la URL y la cabecera `Authorization`. Si solo aceptan stdio, usa `npx mcp-remote https://tu-dominio/api/mcp --header "Authorization: Bearer kbn_..."`.

**Herramientas:** `whoami`, `list_projects`, `list_activities`, `get_next_activity`, `get_activity`, `claim_activity`, `heartbeat`, `start_session` y `end_session` (declarar que revisas o pruebas en cualquier columna de Inicio o Revisión; no mueve la actividad), `add_comment`, `upload_evidence`, `submit_for_review`, `release_activity`, `review_activity` (aprobar: solo Admin; devolver: Admin o QA), `create_subtask` (con `due_at` opcional), `list_columns` y `move_activity` (mover entre columnas de la misma fase, p. ej. Revisión → QA; asignados, Admin o QA), `set_due_date` (asignados, Admin o QA), `create_activity` (Admin o QA, con `due_at` y `assignee_emails`), `update_activity` (Admin o QA), `list_users` (Admin o QA: nombre, correo y rol), `create_project` (solo Admin o Super Admin), `get_report`.
**Recursos:** `activity://WEB-12`, `project://WEB/board`. **Prompt:** `work_on_next_task` (flujo completo).

Reglas para los agentes:
- El agente actúa **en nombre de su responsable** y nunca tiene más permisos que él (más las restricciones del token).
- `claim_activity` es atómica: si dos agentes compiten, uno gana y el otro recibe `ALREADY_CLAIMED`.
- La reserva dura `LEASE_MINUTES` (30): sin `heartbeat`, una actividad en Proceso vuelve sola a Inicio con un comentario; una sesión de revisión/QA solo se cierra, sin mover la tarjeta.
- Las acciones aceptan `idempotency_key`: un reintento no duplica evidencias ni transiciones.
- Los errores traen `next_step` (p. ej. `EVIDENCE_REQUIRED` → `upload_evidence`).
- Límite de `MCP_RATE_PER_MIN` peticiones por minuto y token. Revocar un token corta el acceso al instante.

Prueba completa con un cliente MCP real (crea datos de prueba en el proyecto WEB):

En macOS (Terminal)

```bash
node --env-file=.env scripts/mcp-smoke.mjs http://localhost:3000
```

En Windows (PowerShell)

```powershell
node --env-file=.env scripts/mcp-smoke.mjs http://localhost:3000
```
