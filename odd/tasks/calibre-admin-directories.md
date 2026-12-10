# Calibre admin directories
Branch: codex/calibre-admin-directories. Delivery: single-pr; about 450–600 authored changed lines, excluding generated migration metadata. Checks: Node tests, isolated database when available, focused lint and typecheck.

## Specs
S1 (COMPLETO-3): “eliminacion de agentes”. Enforce permissions and delete permanently only if no history; otherwise archive and preserve it.
S2 (COMPLETO-4): “la edicion  y eliminacion de usuarios”. Validate user edits; use the same deletion policy without permitting self-lockout or changing unrelated records.
S3 (COMPLETO-3/4): “paginado tambien para agentes y usuaiors con buscador y fiultotrs en los doos para mejora sin malograr el diseño y lo responsive”. Keep existing responsive structures and provide URL-based search, status and type/role filters, and pagination.
S4 (COMPLETO-3/4): “los archivados que no se vean en la vista prinecipal”. Exclude them by default and expose them through an explicit archive filter.
S5 (delivery): “usas el mcp para hacer tus movicmientos dejando evidencia comentarios y terminas pushenado todo porfa”. Record changes/proof in both activities and keep the unrelated installer candidate untouched.

## Tasks
- T1 — S1–S5 — Inline implementation with shared schema/action seams; commits `eb969a3`, `93720c2`. Independent source verification, local behavior checks and native review passed; push pending.

## Log
- L1: “mejor coluciona esas dos actividades ultimas que te di eliminacion de agentes y la edicion  y eliminacion de usuarios paginado tambien para agentes y usuaiors con buscador y fiultotrs en los doos para mejora sin malograr el diseño y lo responsive”
- Deletion policy accepted: “si esta bienhazlo con criterio pora”.
- Latest: “dale isa en medio y los archivados que no se vean en la vista prinecipal porfa y usas el mcp para hacer tus movicmientos dejando evidencia comentarios y terminas pushenado todo porfa”.
- Baseline e9ade2839dc91c7efd81387a82c710156bc9cd19. Both activities claimed in PROCESO.
- RED: focused directory helper tests failed with the helper absent. GREEN: four tests passed for archive default, search escaping, pagination and strict edit validation.
- Isolated PostgreSQL: migration and integration assertions passed for permission rejection, deletion and archive, saved name/email, session invalidation, attribution, archived filters and pagination. The sandboxed PostgreSQL shutdown initially timed out; the test passed using a temporary loopback instance with an allowlisted process environment.
- Focused ESLint, generated Next route types, typecheck, and diff whitespace check passed. Independent static verification found a historical project-transfer recipient edge case; fixed it and passed the targeted recheck and regression fixture. Independent runtime and visual browser checks were not performed.
- COMPLETO-3 and COMPLETO-4 moved to REVISION with evidence and comments. One coherent change, including generated migration metadata. Native assessment was raised from medium to high because administration can permanently remove records.
- Native review 4-lens finding R1-001/R3-001: agent status and its audit event were separately committed. RED reproduced partial update when the audit insert was rejected; correction commit `93720c2` locks the row and saves both in one transaction. Isolated PostgreSQL GREEN confirmed rollback and audit-history archiving. Final result approved and exact acknowledgement burned; same evidence posted to both Calibre activities.
