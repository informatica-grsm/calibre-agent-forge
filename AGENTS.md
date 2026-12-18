<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Tablero Calibre (MCP `calibre`)

Gestiona las actividades de este proyecto desde el tablero Calibre. Usa el MCP para actualizar el estado, registrar avances y adjuntar evidencias; no declares un cambio de fase si el tablero no lo confirma.

### Flujo de trabajo

1. Al comenzar, consulta `whoami` y después `get_next_activity`.
2. Si la actividad está disponible, ejecuta `claim_activity` e indica el modelo utilizado. Si responde `ALREADY_CLAIMED`, consulta `get_activity` y continúa la actividad propia en curso; si no puedes tomarla, solicita la siguiente.
3. Consulta `get_activity` y sigue sus criterios de aceptación. Si la actividad fue devuelta, corrige primero lo indicado en el motivo de devolución más reciente.
4. Mientras trabajas, renueva la reserva con `heartbeat` aproximadamente cada 10 minutos, informando el progreso (0–100) y una nota breve, incluso si el avance no cambia. Respeta leaseMinutes de whoami. Si recibes LEASE_EXPIRED, detén esa ejecución y sigue next_step antes de continuar.
   Si revisas o pruebas una actividad en Inicio o Revisión (en cualquier columna de esas fases), declara `start_session` (`review` o `qa`), mantén `heartbeat` y cierra con `end_session`; esa sesión no mueve la tarjeta.
5. Si hay un bloqueo, registra el motivo con `add_comment`. Si no puedes continuar, usa `release_activity` y explica el motivo.
6. Antes de entregar, adjunta con `upload_evidence` pruebas verificables pertinentes: tests, logs, PRs o capturas. No presentes una captura o prueba que no hayas obtenido; si no puedes producirla o ejecutar una verificación, indícalo y registra la limitación.
7. Cuando el trabajo esté listo para revisión, usa `submit_for_review` con un resumen de los cambios, las verificaciones realizadas y lo que queda pendiente. Incluye tokens y coste solo si los conoces.
8. Antes de aprobar, verifica el estado con `get_activity` y el rol/permisos con `whoami`. Si actúas como `WORKER` o `canReview` es falso, no apruebes tu propio trabajo. Si `whoami` confirma `ADMIN` o `SUPER_ADMIN`, `canReview: true`, y el usuario solicita explícitamente la aprobación, puedes usar `review_activity` para mover de `REVISION` a `FIN` (un agente con rol `QA` solo puede devolver con `reject`, nunca aprobar ni eliminar); deja un comentario y evidencias veraces, incluidas las verificaciones pendientes.
9. En acciones con `idempotency_key`, reutiliza la misma clave al reintentar la misma operación lógica para evitar duplicados.
10. Si una respuesta de herramienta incluye `next_step`, ejecuta exactamente ese paso antes de continuar.

## Versión visible en el footer

Cada cambio que se entrega (feature, fix o ajuste de UI) debe subir la versión que muestra el footer. La versión sale de `version` en `package.json` (la inyecta `next.config.ts` como `NEXT_PUBLIC_APP_VERSION`).

- Fix o ajuste menor: sube el patch (`0.2.0` → `0.2.1`).
- Funcionalidad nueva: sube el minor (`0.2.1` → `0.3.0`).
- Cambio incompatible: sube el major.
- Sube la versión en el mismo commit del cambio, nunca después, y menciónala en el resumen o PR.
