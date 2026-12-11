Feature: Audited activity deletion exposed through the Calibre MCP and manual.
Branch: codex/completo-17-audited-deletion. Delivery: ask-on-risk. Test runner: none available in this worktree; node_modules is absent, and target-controlled execution is not permitted without an OS-enforced sandbox.
The Calibre board activity COMPLETO-17 is the external tracker. This document records its implementation and verification boundaries.

## Specs

### S1 — Audited activity deletion
Scope: Restrict deletion to ADMIN/SUPER_ADMIN and persist immutable deletion audit data atomically with deletion.
Acceptance criteria (verbatim from COMPLETO-17):
- "Solo usuarios con rol ADMIN o SUPER_ADMIN pueden eliminar actividades."
- "Usuarios de cualquier otro rol no pueden eliminar actividades; la autorización se valida en el backend."
- "Cada eliminación genera un evento de auditoría con el ID y nombre del usuario que la ejecutó, la referencia/ID de la actividad eliminada y fecha/hora."
- "El evento queda disponible en el historial/auditoría y no puede alterarse mediante los flujos normales de edición."
- "La eliminación y el registro de auditoría se realizan de forma consistente: no se confirma la eliminación si no puede persistirse su auditoría."
Checks: source-level authorization, descendant snapshot, atomic event insertion, and migration metadata readback; database behavior still needs a safe functional check.

### S2 — MCP support
Scope: "ademas implementa que el mcp tambien sepa de esa eliminacion" and "que el mcp entineda".
Acceptance: expose a destructive delete_activity tool, describe the explicit-intent and Admin/Super Admin constraints, preserve backend authorization, and return the deletion/audit result.
Checks: inspect registration, schema, wrapper, and core call; MCP runtime invocation remains unverified.

### S3 — Manual
Scope: "agregarlo en manual tambine".
Acceptance: list delete_activity and its permissions/irreversible audited effect in the MCP guide; avoid a stale fixed tool count.
Checks: read back the guide change.

### S4 — Main integration, tests, and board evidence
Scope: "si esta bien mueve a revision saca evidenccias comentarios y si todo pasa a terminado si todo esta bien"; later user update: " }pero une a mani y cambiate ahi y haz las pruebas".
Acceptance: retain accurate Calibre evidence/comments; integrate the feature branch into the local main worktree; run applicable checks there when an authorized safe environment is available. Do not push remotely without explicit authorization for the credential/session. Move to FIN only if required checks pass.
Checks: source review, diff check, isolated functional/type/build checks if the OS sandbox permits, merge/status readback, and truthful board phase.


## Tasks
- T1 — S1 — inline — implementation source-reviewed, including cross-project descendants; feature commit a6031b8, integrated by local main merge 69567da; database functional verification pending.
- T2 — S2-S3 — inline — implemented and integrated by local main merge 69567da; MCP runtime behavior unverified.
- T3 — S4 — inline — local main merge and static readback complete; dynamic checks and RDD review remain blocked; no remote push.

## Log
- L1 — User request verbatim: "ya hora revisa el completo  17 que est aen otroworrktree y mira si esa bien si esta bien mueve a revision saca evidenccias comentarios y si todo pasa a terminado si todo esta bien, ademas implementa que el mcp tambien sepa de esa eliminacion y agregarlo en manual tambine y que el mcp entineda"
- L2 — Activity criteria were read from Calibre. Independent review found unjournaled migration 0008 and unaudited cascaded subtasks. This turn added per-descendant immutable snapshots in the transaction, MCP via/agent identity, feed fallbacks, and journal/snapshot metadata. git diff --check and JSON metadata readback passed; dynamic checks remain unavailable because dependencies are absent and no qualifying OS sandbox is available.
- L3 — Scoped independent recheck found that a child may belong to another project; traversal now follows parentId across projects and records each event under the descendant activity's own project. The prior blocker is closed structurally; database/concurrency behavior remains untested.
- L4 — Final static evidence was uploaded (evidence 09869e2e-530c-4edb-aa43-7950518b1b62) and COMPLETO-17 was submitted to REVISION. Dynamic checks remain unavailable; RDD mode/status had a trust/permission failure and exact preflight failed twice with mutation_outcome=not_started. Main merge/push was not performed.
- L5 — User update verbatim: " }pero une a mani y cambiate ahi y haz las pruebas". The local main worktree is E:/desarrollo/2026/frontend/calibre-worktrees/completo-16-toast-hammer; the regular checkout is dirty on a separate feature branch and must remain untouched.

- L6 — Local integration result: feature commit a6031b8 was merged into the clean local main worktree at merge commit 69567da. Main status is clean, git show --check passed, and both migration metadata JSON files parsed successfully. package.json defines no test script. Tests/typecheck/build/migration/MCP runtime were not run because Docker/WSL sandbox access was denied and project-controlled execution is not allowed outside an OS sandbox. RDD assess returned high/unassessable (Access is denied); exact review.status failed safely with mutation_outcome=not_started. COMPLETO-17 remains in REVISION pending dynamic proof; no remote push was made.