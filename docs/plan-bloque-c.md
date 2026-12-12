# Plan de Implementación — Bloque C (Experiencia de Mesa en el Canvas)

Este documento recoge las decisiones de diseño acordadas para el **Bloque C** de [plan-vtt-completa.md](./plan-vtt-completa.md).

---

## C.1 — Combat Tracker / Iniciativa

### Modelo y persistencia
- **Documento core (`type: "Combat"`)** en `DocumentStore` (SQLite), aprovechando la sincronización en vivo por Socket (Bloque B.1) y el control de `_rev`.
- Estructura de `CombatSystem`:
  ```ts
  export interface Combatant {
    id: string;
    tokenId?: string;
    actorId?: string;
    name: string;
    img?: string;
    initiative: number | null;
    hidden?: boolean;
  }

  export interface CombatSystem {
    sceneId: string;
    round: number;
    turn: number;
    active: boolean;
    combatants: Combatant[];
  }
  ```

### Iniciativa, turnos y hooks
- **Iniciativa:**
  - Edición numérica manual por GM (o `OWNER` del token/actor).
  - Botón de tirada de iniciativa con fórmula configurable por defecto (p. ej. `1d20`) y hook extensible (`preInitiativeRoll` / `postInitiativeRoll`) para que los sistemas calculen su modificador.
- **Control de turnos (GM):**
  - Intents o `PATCH` controlado para iniciar/finalizar combate, avanzar/retroceder turno y avanzar ronda.
  - Hooks de servidor: `onTurnStart` y `onRoundEnd` (y `onCombatEnd`) con payload `{ combat, combatant, round, turn }`.
- **UI y Canvas:**
  - Panel lateral core `"combat"` con ordenamiento por iniciativa (descendente) y controles de ronda/turno.
  - Anillo/indicador visual en `SceneRenderer` sobre el token correspondiente al turno activo.

---

## C.2 — Capas de mapa y herramientas de Canvas

### Capas ordenadas en Pixi
Orden de contenedores en `Viewport` (`pixiApp` / `App.tsx`):
1. `backgroundLayer` (imagen de fondo de la escena)
2. `tilesLayer` (tiles decorativos)
3. `drawingsLayer` (dibujo libre)
4. `tokensLayer` (tokens de escena)
5. `templatesLayer` (plantillas de área persistentes)
6. `fogLayer` (Niebla de Guerra y Visión)
7. `pingsLayer` (pings efímeros sobre todo lo demás)

### Capa oculta de GM (emboscadas/trampas)
- **`TokenRecord.hidden?: boolean`**:
  - En el servidor (`joinScene`, `createToken`, `UpdateToken`), los tokens con `hidden: true` **no se envían** a sockets no-GM (y si pasan a `hidden: true`, se emite `TokenDeleted` a los jugadores; si pasan a `hidden: false`, se emite `tokenCreated`).
  - En el cliente GM se renderizan con `alpha: 0.45`.
- **Tiles decorativos (`Scene.system.tiles`):**
  - `TileRecord`: `{ id, x, y, w, h, img, hidden?: boolean, zIndex?: number }`.
  - Tiles con `hidden: true` solo se renderizan para el GM (semi-transparentes).

### Pings, Dibujo libre y Plantillas de área
- **Pings:**
  - Intent `PingCanvas { sceneId, x, y, pull?: boolean }` → evento efímero `CanvasPing` a `scene:<sceneId>`.
  - Animación de anillo expansivo (~2s) en `pingsLayer` (con color por usuario/rol; `pull` opcional del GM centra cámara).
- **Dibujo libre y Plantillas persistentes:**
  - Persistidos en `Scene.system.drawings` (`freehand`, `rect`, `circle` con `points/color/strokeWidth`) y `Scene.system.templates` (`circle`, `cone`, `line` con `x, y, angle, distance, color`).
  - Intents dedicados (`AddSceneAnnotation` / `RemoveSceneAnnotation` o `UpdateScene`) para evitar colisiones al editar la escena.
  - Renderizados en `drawingsLayer` y `templatesLayer`, y expuestos vía `api.canvas` para extensiones.

### Selección múltiple y Badges de condiciones
- **Selección múltiple:**
  - Signal `selectedTokenIds` (`Set<string>`).
  - Caja de selección (*marquee* con herramienta de selección o `Shift+drag` en canvas vacío) + `Shift+click` sobre tokens.
  - Arrastre en grupo (envía `MoveToken` con delta a cada token seleccionado) y borrado en grupo (GM).
- **Condiciones sobre tokens:**
  - `TokenRecord.conditions?: string[]` actualizado vía `UpdateToken` (`patch.conditions`).
  - Paleta base extensible de condiciones/iconos renderizada como badges compactos sobre el sprite del token en `SceneRenderer`, con selector en menú contextual / HUD del token.

---

## C.3 — Niebla de Guerra (Fog of War) y Visión

### Fase 1 — Fog of War manual
- Estado en `Scene.system.fog`:
  ```ts
  export interface FogShape {
    id: string;
    kind: "rect" | "circle" | "polygon";
    mode: "reveal" | "hide";
    // coordenadas según kind
  }

  export interface SceneFog {
    enabled: boolean;
    revealed: FogShape[];
  }
  ```
- **Renderizado (`fogLayer`):**
  - Jugadores: máscara negra opaca (`alpha: 1.0`) con recortes para las áreas reveladas.
  - GM: máscara translúcida (`alpha: 0.45`) para distinguir zonas cubiertas sin perder visibilidad.
- **Herramientas GM:** pincel/rectángulo/círculo para revelar u ocultar áreas y botón de "Resetear niebla" / "Revelar todo".

### Fase 2 — Paredes, Puertas, Luz y Visión
- **Paredes (`Scene.system.walls`):**
  ```ts
  export interface WallSegment {
    id: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    blocksMovement: boolean;
    blocksSight: boolean;
    door?: "none" | "closed" | "open" | "locked";
  }
  ```
- **Validación server-side de colisión (`MoveToken`):**
  - Para jugadores no-GM, el servidor valida intersección del segmento `(oldCenter -> newCenter)` contra paredes con `blocksMovement && door !== "open"`. Si intersecta, rechaza el movimiento (`intentRejected` con razón `"blocked-by-wall"`). El GM puede atravesar paredes.
  - Interacción con puertas (clic para abrir/cerrar si `door !== "locked"`, o GM para bloquear/desbloquear).
- **Visión por Token y Fuentes de Luz:**
  - `TokenRecord.vision?: { enabled: boolean; range: number; dimRange?: number }`.
  - `Scene.system.lights?: Array<{ id: string; x: number; y: number; brightRange: number; dimRange?: number; color?: string }>`.
  - Raycast 2D en cliente sobre `blocksSight && door !== "open"` para calcular el polígono de visibilidad desde los tokens propios del jugador y las luces activas, combinándolo con `fogLayer`.
