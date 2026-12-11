# Rollforge VTT — Plan de Maduración (Dogfooding → VTT Completa)

Plan complementario a [`docs/plan-implementacion.md`](./plan-implementacion.md) basado en el estado actual del repositorio (post-commit `36dc12d`).  
Objetivo: llevar Rollforge desde su núcleo actual (Fase 1) hasta una VTT completa, priorizando primero lo que desbloquea el *dogfooding* real de sistemas como Cyberpunk RED (`packages/cpr`).

---

## Bloque A — Higiene, Seguridad y Bugs Actuales

Base mínima antes de construir nuevas primitivas encima.

- [x] **Cerrar XSS en el chat** (`packages/client/src/ui/views/ChatView.tsx`)
  - Actualmente `dangerouslySetInnerHTML` se activa con `/<\/?[a-z][\s\S]*>/i.test(m.text)` sobre mensajes libres de usuario sin sanitización.
  - Sanitizar el HTML (allowlist estricta o `dompurify`) o restringir HTML solo a mensajes confiables marcados en servidor.
  - Añadir test unitario cubriendo payloads maliciosos (`<img onerror=...>`, `<script>`, `javascript:`).
- [x] **Corregir desvinculación en `LinkToken`** (`packages/server/src/sync/socket.ts` ↔ `packages/client/src/state/scene.ts`)
  - Al desvincular (`actorId` vacío/null), `socket.ts` omite `actorId` y `bars` en `TokenUpdatedEvent.patch`, enviando `{}`.
  - Enviar explícitamente la limpieza esperada por `scene.ts` (`"actorId" in ev.patch` / `"bars" in ev.patch` o `null` en protocolo) para que todos los clientes desvinculen en vivo.
  - Añadir test de regresión en `socket.test.ts` / `scene.test.ts`.
- [x] **Alinear scaffold de `packages/cpr`** (`packages/cpr/extension.json`)
  - Limpiar `contributes` y `main` (o restaurar entrypoints no-op) para que coincida con el estado scaffold documentado en `AGENTS.md`.

---

## Bloque B — Primitivas de Core para Dogfooding Real

Lo mínimo genérico en el core para soportar sistemas completos tipo Foundry (fichas + compendios + ítems).

- [x] **Sincronización de `Document` por Socket**
  - Emitir `DocumentCreated`, `DocumentUpdated` y `DocumentDeleted` a los clientes autorizados (respetando `ownership`).
  - Actualizar el store reactivo de `@rollforge/client` (`state/documents.ts`) para que ediciones del GM (HP, armadura, heridas, ítems) se reflejen en vivo sin recargar ni chocar con `stale-rev`.
- [x] **Owned Items / Documentos hijos (`parentId`)**
  - Añadir `parentId?: string` a `Document` (`@rollforge/protocol`) e índice `idx_documents_parent` en `DocumentStore` (SQLite).
  - Heredar `ownership` desde el documento padre cuando no haya override explícito.
  - Implementar listado por padre (`documents.listChildren` / query) y borrado/duplicado en cascada al eliminar o clonar un `Actor`.
  - Extender `POST /api/documents` (`{ sourceId, parentId }`) para instanciar ítems desde compendios directamente dentro de un `Actor`.
- [x] **Drag & Drop genérico (`api.ui`)**
  - Payload estándar de arrastre de documentos (`{ documentId, type, scope }`).
  - Flujo **Compendio/Panel → Ficha** (añadir ítems/habilidades/rasgos).
  - Flujo **Compendio/Actores → Escena** (instanciar Actor si viene de compendio y crear Token en coordenadas del drop).
- [x] **UI de Ownership y completar autorización**
  - Modal/UI en cliente para que el GM asigne `OWNER` / `OBSERVER` / `LIMITED` / `NONE` por jugador en Actores y Tokens.
  - Completar `authorizeAction` en `packages/server/src/security/authorize.ts` y reflejar restricciones de lectura/edición en UI.

---

## Bloque C — Experiencia de Mesa en el Canvas (VTT Completa)

Herramientas de combate, visibilidad y mapa que diferencian una VTT completa.

- [ ] **Combat Tracker / Iniciativa**
  - Documento o estado de combate por escena: lista de combatientes vinculados a tokens/actores, iniciativa, turno actual y ronda.
  - Indicador visual del turno activo en el token del canvas y hooks (`onTurnStart`, `onRoundEnd`) para extensiones.
- [ ] **Capas de mapa y herramientas de Canvas**
  - Separación de capas: fondo, *tiles* decorativos, capa oculta de GM (emboscadas/trampas) y capa de tokens.
  - *Pings* en el mapa sincronizados a todos los jugadores.
  - Dibujo libre y plantillas de área persistentes (círculo, cono, línea) usando `api.canvas`.
  - Selección múltiple de tokens y badges/iconos de estados o condiciones sobre el token.
- [ ] **Niebla de Guerra (Fog of War) y Visión**
  - Fase 1: Fog of War manual (revelar/ocultar áreas por el GM).
  - Fase 2: Paredes (bloqueo de movimiento + línea de visión) y fuentes de luz / visión por token.

---

## Bloque D — Calidad de Vida, Contenido y Producción

- [ ] **Gestión de Assets en disco (`data/assets/`)**
  - Endpoint de subida de archivos e imágenes servidas por Express, reemplazando `data URL`s en base64 para mapas en alta resolución y tiles sin inflar SQLite.
- [ ] **Herramientas de campaña**
  - **Journals / Handouts** con acción *"Mostrar a los jugadores"*.
  - **Carpetas y búsqueda global** para Actores, Ítems, Escenas y Compendios.
  - **Macros / Hotbar** rápida inferior.
  - **Roll Tables** (tablas aleatorias) y **Audio ambiental / SFX** sincronizado.
- [ ] **Producción y Ecosistema**
  - Empaquetado/carga de extensiones cliente sin depender del *import map* del dev server de Vite.
  - Bus real de `api.hooks` en el cliente (tiradas, turnos, cambios de token/escena).
  - Exportar e importar mundos completos (SQLite + `data/assets/`).
