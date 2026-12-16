Objective: Implement configurable user-session lifetime and session management.
Branch: codex/completo-26-user-sessions | Delivery: local commit, Calibre review | Tests: node:test, typecheck, lint, build, isolated browser QA.

## Specs
- S1: USER_SESSION_HOURS defaults to 8; invalid values fail; expiry is absolute and existing sessions retain their stored expiry. MCP tokens are unaffected.
- S2: Users can identify and revoke their other sessions without revoking the current session or another user's sessions.
- S3: Only Super Admin can list all active sessions and filter by user; never expose tokens. Expired sessions are excluded.
- S4: Verify duration, expiry, revocation and role isolation; attach screenshots of both views.

## Tasks
- T1 — S1–S4 — inline — implemented and verified; awaiting local commit and Calibre review.

## Log
- L1 — User: “ya ahora imeplemntar esa actividad 26 y seguir el flujo de calibre para mover  las aaactividades”.
- L2 — Claimed COMPLETO-26; implemented absolute expiry, owner-scoped revocation and Super Admin listing. Updated production Compose, environment examples, README and version 1.1.0.
- L3 — Unit tests 2/2, isolated PostgreSQL authentication/revocation integration 1/1, typecheck, lint and build passed. Initial sandbox build could not fetch fonts; build succeeded with network access. Build logged missing test-environment Better Auth settings.
- L4 — Captured both views using disposable local accounts and Chrome; screenshots uploaded to Calibre. Independent static review found no remaining confirmed authorization defect. No production data accessed.
