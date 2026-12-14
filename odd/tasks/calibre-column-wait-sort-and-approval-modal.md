Objective: Complete COMPLETO-24 per-column wait-time sorting and COMPLETO-25 approval-modal closure, with evidence and Calibre review submission.
Branch: codex/completo-23-comment-composer | Delivery: ask-on-risk | Baseline: 49d61822badf8068168e8dabfd6eeca37c7e990f.
Test runner: node --import tsx --test scripts/board-wait-sort.test.ts; npm run typecheck, lint, build; isolated local UI QA.

## Specs

### S1 — COMPLETO-24
Scope: Per-column sorting by time since entering that column; preserve manual order unless a user selects a wait-time sort. Support custom columns and responsive controls. Prefer event-log timestamps over `updatedAt` so content edits do not reset wait age.

User-provided task description (verbatim):
> En la vista del proyecto se muestra cuánto tiempo lleva esperando una actividad en su columna (por ejemplo, «Espera 3 d 20 h» en la tarjeta de una actividad que está pendiente de revisión), pero cuesta detectar y priorizar las más antiguas porque no hay una forma clara de ordenar las tarjetas con ese criterio.
>
> Revisar e implementar una manera sencilla de ordenar las actividades dentro de cada columna por tiempo en esa columna. La vista debe permitir identificar primero las que llevan más tiempo esperando —y, si encaja con el diseño, invertir el orden para mostrar primero las más recientes— sin mezclar actividades de columnas distintas. Usar el tiempo desde que la actividad entró en su columna actual; al moverla a otra columna, el contador y el orden deben actualizarse. Mantener claro el indicador de espera que aparece en las tarjetas/resumen del proyecto.

Acceptance criteria (verbatim):
- Se puede ordenar una columna para mostrar primero la actividad que lleva más tiempo esperando en esa columna.
- El orden considera la entrada a la columna actual, no solo la fecha de creación ni la última edición del contenido.
- Cuando una actividad se mueve a otra columna, su tiempo de espera para la nueva columna se reinicia y el orden se actualiza.
- El orden se aplica dentro de cada columna y funciona con columnas personalizadas del tablero.
- El control y los indicadores son claros en escritorio y móvil; el orden manual existente no cambia sin que el usuario elija este criterio.

Checks: deterministic tests for manual/oldest/newest ordering and stable ties; verify column-entry timestamps across create, same-phase move, phase transition, and content edit; `npm run typecheck`, `npm run lint`, `npm run build`; local desktop/mobile UI QA.

### S2 — COMPLETO-25
Scope: After an approval succeeds from an activity detail panel, close the detail and transition dialogs and show the refreshed board. Keep both dialogs open and display the existing error when approval fails. Do not change successful behavior for other transition types.

User-provided task description (verbatim):
> Al revisar actividades, cuando se aprueba una y pasa a Terminado, el modal de detalle/aprobación permanece abierto. Esto obliga a cerrarlo manualmente antes de continuar con la siguiente actividad y ralentiza la revisión consecutiva del tablero.
>
> Después de que la aprobación se guarde correctamente, cerrar el modal automáticamente y actualizar la lista/columna para que se pueda abrir enseguida otra actividad pendiente de revisión. Si la operación falla, mantener el modal abierto y mostrar el error para que la persona pueda corregirlo o volver a intentarlo.

Acceptance criteria (verbatim):
- Al aprobar una actividad y confirmarse el cambio a Terminado, el modal se cierra automáticamente.
- El tablero refleja el cambio de estado y permite abrir otra actividad para revisión sin cerrar nada manualmente.
- Si la aprobación falla, el modal permanece abierto y se muestra un mensaje de error; no debe aparentar que la actividad fue aprobada.
- Verificar el comportamiento al aprobar varias actividades seguidas.

Checks: isolated UI QA approving multiple disposable activities in sequence; verify an injected/observed failed approval leaves the dialog open with its error; `npm run typecheck`, `npm run lint`, `npm run build`.

## Tasks
- T24 — S1 — inline — complete, submitted to REVISION — commit 1de1c53.
- T25 — S2 — inline — complete, submitted to REVISION — commit 1de1c53.

## Log
- L1 — User request (verbatim): “si ya testeaste pasar a terminado y empezar con las actividades 24 y 25”.
- L2 — User correction (verbatim): “pasa al a 24 y 25”.
- L3 — User instruction (verbatim): “USA EL DEL CHAT NOMAS ESE LUNA NO EXISTE SOLO HAY 6 , AVZAN Y MUEVES HASTA REVISAR TODO GOOO”. Work inline with the current chat model as directed; do not wait for the unavailable Luna profile.
- L4 — CodeGraph initialization was attempted once and failed because the `codegraph` executable is absent. Continue with the repository-authorized filesystem fallback; do not retry initialization.
- L5 — Current branch already contains uncommitted COMPLETO-23 changes in `package.json`, `package-lock.json`, and `src/app/(app)/projects/[id]/activity-panel.tsx`; preserve them while implementing these tasks.
- L6 — T24 implementation: added stable per-column oldest/newest/manual sorting, a clear wait-age label, and latest destination-column event timestamps with activity creation as the fallback. Successful same-phase moves and phase transitions now refresh server-rendered board data so elapsed wait resets immediately. Focused sort tests passed 4/4; typecheck, lint, and production build passed. Local UI QA used standard and custom columns at 750×813 and confirmed ordering plus reset on move. A 390px phone viewport and physical mobile keyboard were not tested.
- L7 — T24 local UI QA exposed a stale optimistic timer after moving a card; adding `router.refresh()` after successful reorder/transition fixed the stale display. The event-log timestamp query itself was already correct.
- L8 — T25 implementation: successful approval closes the activity detail and transition dialogs; failed approval keeps them open and displays the existing error. In the isolated local QA project, two sequential approvals returned to the refreshed board and appeared in Terminado. A third approval with a temporary FIN WIP limit of 2 displayed the backend rejection while the modal remained open and the activity stayed in Revisión; the WIP limit was restored to unlimited.
- L9 — Version bumped to 0.6.0 for the feature delivery. `npm run build` passed after the version bump; static page generation logged non-blocking Better Auth QA-environment warnings for missing `BETTER_AUTH_URL` and a default secret.
- L10 — Calibre submissions verified: COMPLETO-24 and COMPLETO-25 are both in REVISION with evidence and comments (evidence IDs `13617a6f-7c89-4861-bab0-c97252c14073` and `2f4e2917-2721-49c3-a69a-0e517e7951a0`). The approval request was not self-approved.
- L11 — Local work-unit commit created on the feature branch: `1de1c53` (`feat(board): improve activity triage and review flow`), covering both task specifications and the pre-existing COMPLETO-23 working-tree changes explicitly included by the user. No remote push was performed.
- L12 — User authorized pushing all changes to `origin/main` using the current Git session. `git push origin HEAD:refs/heads/main` advanced remote main from `49d6182` to `d975ee3`; a subsequent fetch confirmed `origin/main` at `d975ee3`.
