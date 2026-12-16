Objective: Add accessible contextual actions to board activity cards.
Branch: codex/completo-27-card-context-menu | Delivery: local commit and Calibre review | Checks: node:test, typecheck, lint, build, isolated Chrome QA.

## Specs
- S1: Right-click opens Editar and Eliminar only as permitted; reuse the existing edit flow and server authorization.
- S2: Confirm irreversible deletion; cancellation leaves data untouched.
- S3: Dismiss on selection, Escape or outside click; keep menu inside viewport.
- S4: Support keyboard and touch button without breaking normal opening or dragging.
- S5: Match the existing board typography, surfaces and colors; verify desktop and mobile with evidence.

## Tasks
- T1 — S1–S5 — inline — implementation and verification complete, Calibre review pending.

## Log
- L1 — User: “empieza con la actividada 27 haz un buen diseño siguiendo la vision que tenemos de la pagina y su diseño tupologia todo”.
- L2 — Reused ActivityDialog and the authorized delete action; added a viewport-clamped portal menu, keyboard controls and a touch trigger. The trigger remains visible on touch tablets and card badges have reserved space.
- L3 — Position test 1/1, typecheck, lint and build passed. Isolated Chrome/PostgreSQL QA verified right-click, edit dialog, delete confirmation/cancel, Shift+F10, Escape and mobile menu. Screenshots saved in artifacts/completo-27/.
- L4 — Independent static review identified touch-tablet visibility and badge overlap; both corrected. Version 1.1.0.
