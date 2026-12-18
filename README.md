# Calibre

**El tablero Kanban donde personas y agentes de IA trabajan sobre las mismas actividades.**

Organiza proyectos, asigna tareas y sigue el trabajo en tiempo real. Los agentes se conectan por MCP, registran lo que hicieron y adjuntan evidencia; el equipo puede verificar el resultado antes de darlo por terminado. Puedes alojar Calibre en tu propia infraestructura. El código se distribuye bajo la [licencia MIT](LICENSE).

[Instalación](#instalación) · [Primeros pasos](#primeros-pasos) · [Conectar agentes](#conectar-agentes-por-mcp) · [Producción](#despliegue-en-producción) · [Contribuir](#contribuir)

## Qué puedes hacer con Calibre

| Área | Funcionalidades |
| --- | --- |
| **Proyectos y tablero** | Proyectos con miembros, columnas configurables por fase y límites de trabajo en curso (WIP). Actividades con referencias como `WEB-12`, varios responsables, subtareas, prioridad y fecha límite. Tablero con arrastrar y soltar, vista de lista y filtros combinables. |
| **Revisión y trazabilidad** | Envío a revisión con evidencia y resumen; aprobación, devolución con motivo y reapertura según permisos. Cada actividad reúne comentarios, ejecuciones e historial. La eliminación es irreversible y queda auditada, incluidas las subtareas. |
| **Evidencias y ejecuciones** | Adjunta capturas, archivos, enlaces, PR, resultados de pruebas, logs y texto. La galería y el visor permiten consultar imágenes, PDF, vídeo compatible y texto sin salir del detalle. Las ejecuciones pueden registrar modelo, tokens y coste. |
| **Supervisión en tiempo real** | Consulta quién trabaja, en qué actividad y desde cuándo, incluso en sesiones de revisión o QA fuera de **Proceso**. El panel muestra la cola de revisión, tareas devueltas, vencidas o atascadas y actividad reciente. Los avisos pueden llevarte al detalle de la tarjeta. |
| **Reportes** | Filtra por fechas, proyecto, agente o persona. Consulta entregas, WIP, tiempos de entrega y de ciclo, espera de revisión, devoluciones, cumplimiento de plazos, tokens y coste. Exporta en **CSV, Excel o PDF**. Los datos visibles dependen de tu rol. |
| **Navegación y acceso** | Paleta de comandos, navegación móvil, temas claro y oscuro, widget **¿Dónde estoy?**, versión en el pie y perfil con gestión de contraseña, sesiones y agentes propios. Los manuales de la aplicación explican los roles y la conexión por MCP. |

### Mejoras recientes

- **Espera por columna:** cada tarjeta indica cuánto tiempo lleva en su columna actual. Ordena por las más antiguas, por las más recientes o conserva el orden manual. La espera se mide desde el ingreso a esa columna, no desde la creación de la actividad.
- **Menos interrupciones al revisar:** el detalle se cierra al aprobar con éxito desde el tablero, y el editor de comentarios queda accesible al desplazarte por la conversación.
- **Más visibilidad del trabajo:** panel de Supervisión, señales de actividad en el tablero, avisos enlazados al detalle y rediseño de la galería y del visor de evidencias.
- **Más tareas desde MCP:** sesiones de revisión o QA sin mover la tarjeta, movimiento entre columnas de la misma fase, gestión de fechas límite y operaciones de administración según el rol.

## Instalación

**La forma más rápida de probar Calibre es con Docker y Docker Compose.** Si quieres editar el código y ver los cambios al instante, usa el entorno de desarrollo local.

### Probar con Docker

1. Clona el repositorio y entra en la carpeta:

   ```bash
   git clone https://github.com/informatica-grsm/calibre-agent-forge.git
   cd calibre-agent-forge
   ```

2. Crea `.env` a partir de [`.env.example`](.env.example): usa `cp .env.example .env` en Bash o `Copy-Item .env.example .env` en PowerShell. Reemplaza `BETTER_AUTH_SECRET`, `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` antes de arrancar. Si tienes Node.js, puedes generar el secreto con:

   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
   ```

3. Inicia la aplicación:

   ```bash
   docker compose up --build -d
   docker compose logs -f app
   ```

4. Abre [http://localhost:3000](http://localhost:3000). El servicio `migrate` espera a PostgreSQL, aplica las migraciones pendientes y crea el primer Super Admin si la base de datos no tiene usuarios. Compose arranca `app` cuando `migrate` termina correctamente. Entra con el correo y la contraseña temporal de `SEED_ADMIN_*` y cambia la contraseña.

`docker compose down` detiene la instalación sin eliminar los volúmenes. **No añadas `-v`** si quieres conservar la base de datos y las evidencias. Si el puerto 3000 está ocupado, ajusta tanto `APP_PORT` como `BETTER_AUTH_URL` (por ejemplo, `3001` y `http://localhost:3001`).

### Desarrollo local sin Docker

Usa **Node.js 24 y npm**, la versión de Node utilizada por la imagen del proyecto. Después de clonar el repositorio y preparar `.env` como en el paso 2:

```bash
npm ci
npm run db:local
```

Deja abierta esa terminal. El PostgreSQL embebido escucha en el puerto 5432 y guarda sus datos en `.pgdata/`. Desde otra terminal, en la raíz del repositorio:

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000). Si ya tienes PostgreSQL, puedes omitir `db:local` y apuntar `DATABASE_URL` a una base de desarrollo. Si cambias el puerto de la base embebida mediante `PGPORT`, actualiza también `DATABASE_URL`.

## Primeros pasos

1. **Prepara el equipo.** El Super Admin crea las cuentas desde **Usuarios**. Cada persona debe cambiar su contraseña temporal antes de usar la aplicación o la API.
2. **Crea un proyecto.** Desde **Proyectos**, define una clave como `WEB`, añade miembros y configura las columnas que necesita el equipo. Puedes tener, por ejemplo, **Revisión** y **QA** dentro de una misma fase.
3. **Crea una actividad.** Define el resultado esperado y asigna a quien corresponda. Añade prioridad, fecha límite o subtareas si el trabajo lo requiere. Comparte la referencia corta para localizarla rápido.
4. **Toma la actividad.** Trabaja como persona o con un agente. Para entregar, adjunta al menos una evidencia de la ejecución y explica qué se hizo y qué queda pendiente.
5. **Revisa el resultado.** Consulta el detalle y la evidencia. Un Admin o Super Admin puede aprobar; QA también puede devolver con un motivo, sin aprobar ni eliminar la actividad.

**Flujo habitual:** Inicio → Proceso → Revisión → Terminado. Una devolución regresa la actividad a **Proceso**; una liberación la devuelve a **Inicio**. Una actividad terminada se puede reabrir con motivo y permisos.

| Rol | Responsabilidad principal |
| --- | --- |
| **Super Admin** | Administra cuentas, roles y contraseñas, además de operar proyectos y revisar entregas. |
| **Admin** | Configura proyectos y tableros, gestiona actividades y aprueba o devuelve entregas. |
| **QA** | Prueba y devuelve entregas con motivo. Puede crear y editar actividades, pero no aprobarlas ni eliminarlas. |
| **Worker** | Trabaja en sus actividades asignadas, comenta, adjunta evidencias y las envía a revisión. |
| **Viewer** | Consulta información sin cambiar el flujo de las actividades. |

En **Manual → Roles y permisos** (`/guide/roles`) puedes consultar la matriz completa. En el tablero, `Ctrl/⌘ + K` abre la paleta global, `/` enfoca la búsqueda, `L` alterna la vista y `N` crea una actividad si tienes permiso. Prueba un filtro como `fase:revision p:p0 is:overdue` para encontrar actividades críticas y vencidas en revisión.

## Conectar agentes por MCP

El mismo tablero está disponible en **`/api/mcp`** mediante MCP sobre HTTP. Cada agente actúa en nombre de su responsable humano: el rol y los permisos del token determinan qué puede hacer.

1. Ve a **Agentes**, registra tu agente y asígnale un responsable.
2. En **Tokens MCP → Nuevo token**, selecciona los permisos (leer, trabajar y comentar), los proyectos y la caducidad que necesites. El token se muestra una sola vez. Guárdalo fuera del repositorio.
3. Copia la URL desde **Manual → Conecta tu agente por MCP** (`/guide/mcp`). En local es `http://localhost:3000/api/mcp`; si publicas Calibre bajo una subruta, inclúyela antes de `/api/mcp`.
4. Configura el cliente y pídele que ejecute `whoami` de Calibre. Verifica que devuelve el agente y los proyectos esperados.

### Codex CLI y Desktop

Con **Python 3.11 o posterior**, cierra Codex, descarga el [instalador](public/calibre-codex-setup.py) desde el manual o el repositorio y ejecútalo desde su carpeta. Sustituye la URL por la de tu instalación:

```powershell
# Windows (PowerShell)
py -3 .\calibre-codex-setup.py --url 'https://calibre.example.com/api/mcp'
```

```bash
# macOS
python3 ./calibre-codex-setup.py --url 'https://calibre.example.com/api/mcp'
```

Pega el token cuando lo pida el instalador y vuelve a abrir Codex. El instalador guarda el token en texto plano en la configuración local y no sobrescribe una entrada manual existente. Si prefieres que el token no quede en ese archivo, usa la configuración manual con variable de entorno:

```toml
# ~/.codex/config.toml
[mcp_servers.calibre]
url = "https://calibre.example.com/api/mcp"
bearer_token_env_var = "CALIBRE_TOKEN"
```

La variable debe estar disponible para el proceso que inicia Codex. Para Claude Code, OpenCode, Cursor y otros clientes, el manual ofrece ejemplos con la URL de tu instancia. Si el cliente pide una cabecera HTTP directamente, usa `Authorization: Bearer <token>`. Fuera de tu máquina, usa HTTPS.

### Flujo de trabajo del agente

| Etapa | Herramientas MCP |
| --- | --- |
| **Identificar y elegir** | `whoami` → `get_next_activity` → `claim_activity` indicando el modelo → `get_activity` para leer los criterios. |
| **Trabajar y entregar** | `heartbeat` para renovar la reserva, `add_comment` para documentar avances o bloqueos, `upload_evidence` y `submit_for_review` para entregar; `release_activity` si no puede continuar. |
| **Revisar o probar** | `start_session` con tipo `review` o `qa`, `heartbeat` y `end_session`. No cambia la fase de la tarjeta. `review_activity` aprueba o devuelve según el rol. |
| **Consultar y administrar** | `list_projects`, `list_activities`, `list_columns`, `list_users`, `get_report`, `create_project`, `create_activity`, `update_activity`, `create_subtask`, `move_activity`, `set_due_date` y `delete_activity`, según permisos. |

El servidor publica el prompt `work_on_next_task` y recursos como `activity://WEB-12` y `project://WEB/board`. La reserva de cualquier ejecución con agente, incluida la iniciada desde la web, dura por defecto **30 minutos** sin latidos: al vencer, una actividad tomada vuelve a Inicio; una sesión de revisión o QA se cierra sin moverla. Envía un latido aproximadamente cada 10 minutos aunque el progreso no cambie. get_next_activity recupera reservas vencidas antes de ofrecer trabajo. Ante LEASE_EXPIRED, sigue next_step y vuelve a reservar antes de continuar. Si hay un error con `next_step`, sigue la indicación. En un reintento, reutiliza la misma `idempotency_key` cuando la operación la admita.

## Despliegue en producción

Usa [`docker-compose.prod.yml`](docker-compose.prod.yml) y [`.env.production.example`](.env.production.example). Este Compose usa PostgreSQL en la red interna, persiste los archivos en el servidor e incluye respaldos. A diferencia del Compose local, **no publica puertos del servicio `app` en el host**.

### Configurar Dokploy o un proxy HTTPS

1. En Dokploy crea un servicio **Compose**, selecciona el repositorio y configura `./docker-compose.prod.yml` como **Compose Path**. En otro entorno, usa ese mismo archivo y un proxy que alcance al servicio `app` en el puerto 3000.
2. Define las variables del ejemplo de producción en el entorno del servicio. Sustituye todos los valores de ejemplo, especialmente la clave de PostgreSQL, el secreto de autenticación y las credenciales temporales del Super Admin.
3. Configura el dominio con HTTPS y envíalo al servicio `app:3000`. Si usas una subruta, configura el mismo prefijo en el proxy y **conserva ese prefijo** al reenviar peticiones, incluidas las de autenticación, MCP y eventos en tiempo real.
4. Despliega. `perms` prepara el directorio de archivos y `migrate` aplica las migraciones pendientes y, si corresponde, crea el Super Admin. La app arranca cuando los dos servicios terminan correctamente. Comprueba `/api/health` bajo el prefijo configurado y verifica que puedes iniciar sesión.

Drizzle registra las migraciones aplicadas en la base persistente. Si Compose vuelve a ejecutar `migrate`, se aplican únicamente las pendientes. Reiniciar `app` solo arranca el servidor. Si falla la migración, revisa `docker compose -f docker-compose.prod.yml logs migrate`.

| Variable | Uso |
| --- | --- |
| `BETTER_AUTH_URL` | Solo el origen público, por ejemplo `https://calibre.example.com`. **No** añadas la subruta. |
| `BASE_PATH` | Prefijo web definido durante la compilación. En producción, el valor predeterminado es `/frontend/calibre-forge`. Usa `BASE_PATH=` para servir en la raíz. Si lo cambias, reconstruye la imagen. |
| `POSTGRES_PASSWORD` | Contraseña de PostgreSQL. El Compose usa `PGHOST=db` y credenciales separadas; no copies la `DATABASE_URL` local a producción. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Credenciales iniciales. Solo se usan cuando no hay usuarios; cambiar estas variables no restablece una cuenta existente. |
| `DATA_ROOT` | Carpeta persistente del servidor. Define una ubicación propia; allí se crean `db/`, `archivos/` y `respaldos/`. |
| `REPORT_TZ`, `STUCK_HOURS` | Zona horaria de los reportes y umbral para marcar trabajo como atascado. |
| `LEASE_MINUTES`, `MCP_RATE_PER_MIN` | Duración de las reservas y límite de peticiones por minuto y token. |
| `MAX_UPLOAD_MB`, `MCP_MAX_FILE_MB` | Límites de tamaño para la subida de archivos y el envío de archivos en base64 por MCP. |

Con `BASE_PATH=/calibre`, por ejemplo, la aplicación queda en `https://calibre.example.com/calibre` y el endpoint MCP en `https://calibre.example.com/calibre/api/mcp`; `BETTER_AUTH_URL` sigue siendo `https://calibre.example.com`.

### Datos y respaldos

El servicio `backup` genera un volcado de PostgreSQL y un archivo comprimido de evidencias. Por defecto, respalda cada **24 horas** y conserva sus copias durante **14 días**. Ajusta esos valores con `BACKUP_INTERVAL_HOURS` y `BACKUP_KEEP_DAYS`. Para iniciar un respaldo inmediato, ejecuta desde el entorno donde administras el Compose:

```bash
docker compose -f docker-compose.prod.yml exec backup sh /deploy/backup.sh once
```

Conserva copias fuera del servidor y prueba la restauración en una instancia aislada: restaura el volcado en PostgreSQL y descomprime las evidencias en la carpeta de archivos correspondiente al mismo respaldo. Verifica que los adjuntos se puedan abrir antes de usar esa copia en producción.

### Si algo no funciona

| Síntoma | Qué comprobar |
| --- | --- |
| La app no inicia | Consulta `docker compose logs app db` en local. En producción confirma que la aplicación usa `PGHOST=db` y que PostgreSQL está saludable. |
| El inicio de sesión falla detrás del proxy | Comprueba el origen exacto en `BETTER_AUTH_URL`, el prefijo compilado en `BASE_PATH` y que el proxy no lo quite. |
| El agente no aparece o no puede actuar | Comprueba la URL completa, reinicia el cliente y ejecuta `whoami`. Revisa revocación, caducidad, permisos y proyectos del token. |
| Una evidencia no sube | Revisa el límite de tamaño, el formato y los permisos de la carpeta de archivos. Por seguridad, HTML y SVG no se admiten como adjuntos. |

## Contribuir

Consulta la [guía de contribución](CONTRIBUTING.md) para reportar errores, proponer cambios y abrir un pull request.

Calibre utiliza **Next.js, TypeScript, PostgreSQL, Drizzle ORM, Better Auth, Tailwind CSS y dnd-kit**. La interfaz recibe eventos del servidor (SSE), alimentados por PostgreSQL, para actualizar el tablero y las notificaciones.

| Ruta | Contenido |
| --- | --- |
| [`src/app/`](src/app) y [`src/components/`](src/components) | Interfaz, rutas web y componentes compartidos. |
| [`src/core/`](src/core) | Reglas de negocio, permisos y flujo de actividades. |
| [`src/db/`](src/db) y [`drizzle/`](drizzle) | Esquema de base de datos y migraciones. |
| [`src/mcp/`](src/mcp) | Herramientas, recursos y prompt del servidor MCP. |
| [`scripts/`](scripts) y [`deploy/`](deploy) | Desarrollo local, comprobaciones y respaldos. |

```bash
npm run typecheck
npm run lint
npm run build
```

Usa `npm run db:generate` para generar una migración tras cambiar el esquema. Para probar el flujo MCP con un cliente real en una **instancia de desarrollo desechable**, ejecuta `node --env-file=.env scripts/mcp-smoke.mjs http://localhost:3000`. Esta prueba crea y modifica datos: no la ejecutes contra producción.

## Licencia

Calibre se distribuye bajo la [licencia MIT](LICENSE). Si aportas código o documentación, consulta también [CONTRIBUTING.md](CONTRIBUTING.md).
