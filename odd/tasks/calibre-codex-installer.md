# Calibre Codex MCP installer
Branch: codex/calibre-codex-installer. Delivery: single PR-sized work unit; estimated 300–370 authored lines. Runner: Python 3.11 unittest and targeted ESLint.

## Specs
S1. Implement the previously proposed “un instalador de un solo comando” for both platforms: “PowerShell para Windows” and “Terminal para Mac”. The downloaded script runs with one invocation and prompts privately for the token.
S2. The shared user configuration must configure the MCP once for “codex clio codex deskto”; retain unrelated Codex settings and do not expose the token in the command or output. Retain the manual choice for configurations the installer cannot safely edit.
S3. Present both setup commands and read-only `whoami` verification in the existing Calibre setup guide. Report which checks ran in the local environment rather than asserting an end-to-end macOS result.

## Tasks
- T1 — S1–S3 — Inline implementation; independent verifier for writes to user configuration — commit `7fc3062`; native review and platform proof pending.

## Log
- L1: “si dale de una ”
- Prior approved proposal: “¿Querés que implemente ese instalador para ambos sistemas?”
- Calibre: COMPLETO-5 in PROCESO. Baseline: e9ade2839dc91c7efd81387a82c710156bc9cd19.
- RED: installer tests failed because the script did not exist. GREEN: five Windows Python tests passed using dummy tokens and fresh temporary configuration; installer help, targeted ESLint, typecheck and git diff --check passed.
- Independent static verification found no confirmed blocker; independent runtime proof was unavailable in the verifier sandbox. No real Codex Desktop installation or macOS run was performed.
- Native assessment classified the committed range as high risk because the installer crosses a local process boundary.
