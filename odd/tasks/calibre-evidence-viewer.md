# Calibre evidence viewer redesign
Objective: Implement COMPLETO-14's ordered evidence list and accessible multimodal viewer while preserving protected evidence access.
Branch: codex/calibre-evidence-viewer | Delivery: ask-on-risk | Forecast: 700–900 authored changed lines; confirm chain strategy before the first commit if the estimate remains above 400.
Checks: focused Node tests via node --import tsx --test; next typegen, npm run typecheck, npm run lint, next build, and the activity's browser scenarios where safely runnable.

## Specs

### S1 — Evidence list and gallery
Source: Calibre COMPLETO-14, section “A) Lista”:
“A) Lista (reemplaza el grid de EvidenceCard)
- Extraer a src/components/evidence-list.tsx (cliente) con las evidencias que ya llegan en detail.evidences; no hace falta tocar la consulta.
- Barra superior con el total y filtros por tipo en forma de chips con contador: Todas, Imágenes, Archivos, Textos y logs, Enlaces. Opción de agrupar por ejecución: «Ejecución actual» primero y las anteriores plegadas (el dato runId ya existe).
- Imágenes: galería de miniaturas uniformes (relación 4:3, object-cover) con el título debajo; al pulsar se abre el visor.
- Textos, logs y resultados de tests: fila de ancho completo, nunca en 2 columnas, con tipo, título, autor y hora, y una vista previa de 4 a 6 líneas con degradado al final y el botón «Ver completo». Sin scrolls anidados ni barra horizontal dentro de la tarjeta.
- Enlaces y PR: fila con el dominio destacado y botón «Abrir».
- Archivos (PDF, zip, json, csv, video): fila con icono por tipo, nombre, tamaño y acciones «Ver» (si se puede) y «Descargar».
- Toda la fila es un botón real (button, no div) con foco visible y área táctil de al menos 44 px.”

### S2 — Modal viewer
Source: Calibre COMPLETO-14, section “B) Visor modal”:
“B) Visor modal: src/components/evidence-viewer.tsx
- Usar <dialog> nativo (showModal) como ya hace src/components/modal.tsx, que da foco atrapado y Escape. Crear una variante grande (ancho hasta ~72rem, alto máx. 90vh) en lugar de reutilizar la de max-w-2xl. Etiquetar con aria-labelledby (título) y devolver el foco al elemento que lo abrió al cerrar.
- Cabecera: tipo, título, autor, fecha y «3 de 24» (con aria-live polite al cambiar). Botones: anterior, siguiente, descargar, abrir en pestaña nueva, copiar (texto) y cerrar. Flechas ← → del teclado navegan entre evidencias; también «Esc» cierra.
- Cuerpo según el tipo:
  • Imagen: ocupa el espacio disponible (object-contain), con alternar «ajustar / tamaño real» y zoom por clic o teclas + / −. alt = el título.
  • PDF: <iframe>/<object> a pantalla completa del modal, con enlace de respaldo «Abrir o descargar» si el navegador no lo muestra.
  • Video mp4/webm: <video controls> nativo.
  • Texto (campo content de type text/log/test): bloque monoespaciado a ancho completo, con ajuste de línea activado por defecto y conmutador «Ajustar líneas», numeración de líneas opcional, botón «Copiar» y un único scroll vertical.
  • Archivos de texto subidos (text/plain, csv, markdown, log, json): leer con fetch con un tope (p. ej. 1 MB); si el archivo es mayor, mostrar el inicio y el enlace «Descargar completo». JSON con indentación.
  • Enlace/PR: tarjeta con la URL completa, el dominio, y botón «Abrir en pestaña nueva» (con rel=\"noopener noreferrer nofollow\").
  • Archivos sin vista previa (zip, gzip, tar): icono, nombre, tamaño y botón «Descargar».
- Estados de carga y error visibles (esqueleto o «No se pudo cargar», con reintento).”

### S3 — Protected file delivery
Source: Calibre COMPLETO-14, section “C) Servidor”:
“C) Servidor: src/app/api/evidence/[id]/route.ts (y INLINE_IMAGE_MIME en src/core/workflow.ts)
- Mantener 401/404 y la verificación de acceso (getEvidenceForDownload). Sin cambios de permisos.
- Servir inline también application/pdf y video/mp4|webm; text/* y json se piden con fetch desde el visor.
- La CSP actual lleva «sandbox» y «default-src 'none'», que impide incrustar PDF. Para PDF usar una CSP propia sin sandbox: «default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'». Para imágenes y el resto se queda como está. Mantener X-Content-Type-Options: nosniff.
- Soportar cabecera Range para video (saltar en el video) o, si se omite, dejar anotado que el video se carga completo.
- SVG y HTML siguen rechazados al subir; no relajar eso.”

### S4 — Accessibility, responsive behavior, and acceptance
Source: Calibre COMPLETO-14, sections “D) Accesibilidad y diseño”, “QUÉ NO HACER”, and “Criterios de aceptación”:
“D) Accesibilidad y diseño
- Contraste suficiente en tema claro y oscuro con las variables existentes (plate, engraved, border-gold-soft, bg-bg-deep); no hardcodear colores.
- Todo operable con teclado, foco visible, orden de tab lógico dentro del modal; botones con aria-label; iconos decorativos aria-hidden.
- Respetar prefers-reduced-motion (sin animaciones de entrada si el usuario lo pidió).
- Móvil (~375 px): el modal ocupa toda la pantalla, botones grandes, sin scroll horizontal.
- Reutilizar withBase() de src/lib/base-path.ts para todas las URLs de /api/evidence (funciona bajo /frontend/calibre-forge); no hardcodear el prefijo.
- Sin librerías nuevas.

QUÉ NO HACER
- No cambiar la consulta ni los permisos de evidencias (canAddEvidence, borrar, etc.).
- No servir SVG/HTML inline ni quitar nosniff.
- No cargar archivos de texto enormes completos en el navegador.

- La pestaña «Evidencias» muestra la lista ordenada con filtros por tipo y contadores; con 24 evidencias se lee sin scrolls anidados ni barras horizontales dentro de las tarjetas.
- Los textos, logs y resultados de tests muestran una vista previa de pocas líneas con «Ver completo»; el texto completo se lee en el modal con ajuste de línea, botón Copiar y un solo scroll.
- Al pulsar una imagen, un PDF, un video, un texto o un enlace se abre un modal grande con la vista adecuada; se puede navegar a la anterior y la siguiente con botones y con las flechas del teclado, y se ve «N de M».
- Las imágenes se ven completas (ajustar / tamaño real) y los PDF se ven incrustados en el modal con enlace de respaldo; los videos se reproducen con controles.
- Los archivos de texto grandes se muestran truncados con «Descargar completo»; JSON con indentación.
- Esc cierra, el foco queda atrapado en el modal y vuelve al elemento que lo abrió; botones con aria-label, foco visible y área táctil de al menos 44 px; respeta prefers-reduced-motion.
- Funciona en tema claro y oscuro, en escritorio y en móvil (~375 px) y bajo el prefijo /frontend/calibre-forge.
- /api/evidence/[id] mantiene 401/404 y los permisos, sirve PDF y video inline con su CSP propia y sigue con nosniff; SVG y HTML siguen rechazados.
- npx tsc --noEmit y npx eslint pasan sin errores nuevos, next build compila y se probó a mano en el navegador con imagen, PDF, video, texto largo, log, enlace y zip.”

## Tasks
- T1 — S3/S4; route: inline; status: implementation complete, board FIN by explicit Super Admin approval, dynamic validation blocked, commit pending — Extend bounded file delivery for text/PDF/video while preserving auth, CSP, MIME, and Range semantics; add focused byte-range parser tests.
- T2 — S1/S2/S4; route: inline; status: implementation complete, board FIN by explicit Super Admin approval, dynamic validation blocked, commit pending — Replace EvidenceCard grid with filtered/grouped list and accessible modal viewers; add focused evidence-list helper tests.

## Log
- L1 (2026-12-11): User request verbatim: “completo 14 porfa pasa a proceso y empieza a trabajar y moveol con esa actividad”.
- L2 (2026-12-11): User model direction verbatim: “usa el gpt 6 luna en muy alto”; clarified “gpt 6-luna esto usa”. Explorer used runtime-supported gpt-6-luna at xhigh.
- L3 (2026-12-11): Claimed COMPLETO-14 in Calibre; activity phase is PROCESO. Branch codex/calibre-evidence-viewer was created from clean main at f97bf817fbc6d94b79feff5da55c05575b7c13d9.
- L4 (2026-12-11): CodeGraph init was attempted once and failed because executable codegraph is not in PATH; delegated read-only map used allowed filesystem fallback. Explorer confirmed activity-panel EvidenceCard grid, full text in detail query, whole-file response and image-only inline allowlist; access check is getEvidenceForDownload/loadActivityAccess.
- L5 (2026-12-11): Security-sensitive work must preserve 401/404 and access checks; security skill guidance prohibits executing target code unless required sandbox controls are available. This is implementation, not a full security audit.
- L6 (2026-12-11): Implemented single-range parsing and bounded file-handle reads for media seeking and capped text previews; the route authenticates before storage reads, preserves the existing image CSP and nosniff, and uses the requested PDF CSP. Added focused byte-range parser tests.
- L7 (2026-12-11): Replaced EvidenceCard with filtered, grouped evidence gallery/rows and a large native-dialog viewer. Independent source verification found and the implementation corrected arrow navigation on focused buttons plus loading/error/retry states for image, PDF, and video previews.
- L8 (2026-12-11): `git diff --check` and a trailing-whitespace scan passed. Focused tests, Next typegen, typecheck, lint, build, and browser scenarios were not run because the required OS-enforced execution sandbox is unavailable; this remains a validation blocker, not a passing result. Source-only independent verification passed S1/S3 and closed both S2 blockers; visual/runtime acceptance remains unverified. Authored changes exceed the 400-line forecast, so the first work-unit commit is waiting for the user's chain-strategy choice.
- L9 (2026-12-11): Calibre heartbeat recorded 78%; attached text evidence c2e91347-9a68-4b86-bd65-a7e86dd96eb0 and added a progress comment. Activity remains PROCESO; no commit, push, or submission to REVISION was made.
- L10 (2026-12-11): At the user's request, re-ran Calibre `whoami`, `get_next_activity`, and `get_activity`; confirmed CODEX's model is codex-6-luna and submitted COMPLETO-14 to REVISION with two text evidences (c2e91347-9a68-4b86-bd65-a7e86dd96eb0 and 0740c590-c53d-4183-a50b-8a040f679f17) and a comment. No screenshot was captured and dynamic checks remain pending; no self-approval was made.
- L11 (2026-12-11): No root `codex.md` exists, so the requested persistent Calibre workflow was added to the active root `AGENTS.md` instruction file. It documents board lookup/claim/heartbeat/evidence/submission, idempotency, truthful proof, and the separate human approval gate.
- L12 (2026-12-11): User request verbatim: “pweo completo 14 si ya revisaste pasa a terminado pz”. Rechecked Calibre; phase remains REVISION with two evidences. Added a comment explaining that the source-only technical review does not replace a separate human board approval; CODEX did not approve its own work.
- L13 (2026-12-11): User clarification verbatim: “soy admin asi que tu puedes aprbar a fializado ,  solo cuando  eres trabajador no te deja akska”. Fresh `whoami` confirmed `actingFor.role=SUPER_ADMIN` and `canReview=true`; after the user's explicit request, `review_activity(approve)` moved COMPLETO-14 to FIN. A comment records that dynamic checks and screenshots are still pending.
- L14 (2026-12-11): Updated the Calibre workflow in `AGENTS.md` to reflect the role-based rule: workers cannot self-approve; a verified ADMIN/SUPER_ADMIN with `canReview:true` may approve only on explicit user request and must disclose pending verification.
