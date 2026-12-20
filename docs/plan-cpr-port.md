# Cyberpunk RED (`packages/cpr`) — Plan Fragmentado 1:1

## Repositorios de Referencia y Destino

- **Código fuente original (Foundry VTT)**: `C:\Users\jair2\Desktop\fvtt-cyberpunk-red-core` (`src/`)
- **Destino en Rollforge**: `C:\Users\jair2\Documents\GitHub\Rollforge\packages\cpr` (`@rollforge/cpr`)

## Goal Description

Portear **`fvtt-cyberpunk-red-core`** a `packages/cpr` buscando **paridad visual y mecánica 1:1** (reutilizando y encapsulando el CSS, fuentes e iconografía originales de `src/css/` y `src/fonts/`), dividido en **7 fases independientes y verificables** para avanzar sin romper nada ni acumular deuda.

> [!NOTE]
> **Por qué el CSS 1:1 es viable directamente**: `fvtt-cyberpunk-red-core/src/css/` está escrito en CSS modular estándar (`variables/default.css`, `variables/themes/dark.css`, `elements/fonts.css`, `layout/*.css`, `sheets/actor/*.css`, `sheets/item/item.css`, `chat/*.css`, `apps/*.css`). Podemos copiarlo a `packages/cpr/assets/` y aplicarlo con un scope `.cpr-app` / `.cpr-sheet` / `.cpr-chat-card` sin contaminar el resto de Rollforge.

---

## Mapa de Fases

```mermaid
flowchart LR
  F1["Fase 1: CSS 1:1 + DataModels"] --> F2["Fase 2: Reglas y RPCs"]
  F2 --> F3["Fase 3: Hoja Character 1:1"]
  F3 --> F4["Fase 4: Mook/Container/ICE/Demon + 15 Items"]
  F4 --> F5["Fase 5: Tiradas, Combate y Chat Cards"]
  F5 --> F6["Fase 6: Token HUD DV + Compendios"]
  F6 --> F7["Fase 7: World Settings y Pulido"]
```

---

### Fase 1 — Identidad Visual (CSS 1:1 + Fuentes) y Contratos Base
**Objetivo**: Que al abrir `cpr`, el tema visual, tipografía y los 20 `documentTypes` (5 actores + 15 ítems) ya existan y se puedan crear/listar.
- **Assets y CSS**:
  - Copiar `C:\Users\jair2\Desktop\fvtt-cyberpunk-red-core\src\fonts\` y `C:\Users\jair2\Desktop\fvtt-cyberpunk-red-core\src\css\` (adaptado bajo scope `.cpr-root`, `.cpr-sheet`, `.cpr-chat-card`, `.cpr-dialog` y corrigiendo variables Foundry que falten) a `packages/cpr/assets/css/` y `packages/cpr/assets/fonts/`.
  - `main.client.ts`: inyectar la hoja de estilos desde `api.assets.url("css/main.css")` al activar.
- **Manifiesto (`packages/cpr/extension.json`)**:
  - Registrar los 5 tipos de Actor (`cpr-character`, `cpr-mook`, `cpr-container`, `cpr-blackIce`, `cpr-demon`) y los 15 tipos de Item (`cpr-weapon`, `cpr-armor`, `cpr-ammo`, `cpr-cyberware`, `cpr-cyberdeck`, `cpr-program`, `cpr-skill`, `cpr-role`, `cpr-criticalInjury`, `cpr-drug`, `cpr-gear`, `cpr-clothing`, `cpr-itemUpgrade`, `cpr-vehicle`, `cpr-netarch`), todos con `schemaVersion: 1`.
- **DataModels TypeScript (`packages/cpr/src/shared/datamodels.ts`)**:
  - Templates por defecto fieles a `src/template.json` y `src/modules/datamodels/`.
- **Panel lateral inicial**: panel `cpr-actors` para crear personajes/mooks/contenedores con el estilo CPR.

---

### Fase 2 — Motor de Reglas, Datos Derivados y RPCs de Servidor
**Objetivo**: Toda la matemática de Cyberpunk RED calculada de forma determinista y autoritativa.
- **Cálculos derivados (`packages/cpr/src/shared/derived.ts`)**:
  - `maxHp` (`10 + 5 * Math.ceil((BODY + WILL) / 2)`), `seriouslyWoundedThreshold`, `deathSave`, `humanity` / pérdida de empatía por cyberware, `armor` (head/body/shield SP actual vs máx), `encumbrance`, penalizaciones por heridas graves (`-2`) y `criticalInjuries`.
  - Sistema de modificadores/efectos (`activeEffects` simplificado compatible con `CPRActiveEffect`).
- **Servidor (`packages/cpr/src/main.server.ts` + RPCs)**:
  - `cpr:createActorWithDefaults` (crea actor + skills base de CPR automáticamente).
  - `cpr:addItem` / `cpr:deleteItem` / `cpr:transferItem` / `cpr:equipItem`.
  - `cpr:installCyberware` / `cpr:uninstallCyberware` (actualiza humanidad y slots).
  - `cpr:updateLedger` (eurobucks + historial de transacciones).

---

### Fase 3 — Hoja de Personaje (`cpr-character`) 1:1
**Objetivo**: Réplica fiel de `cpr-character-sheet.hbs` + `character.css` + `common/*.css`.
- **Header + Barra superior**: retrato (`api.ui.imagePicker`), handle/alias, HP bar, Humanity/Empathy, Armor (Head/Body/Shield), Wound state, Luck pool, Death Save.
- **Bloque de 10 Stats**: INT, REF, DEX, TECH, COOL, WILL, LUCK, MOVE, BODY, EMP (valor base + modificado).
- **Pestañas principales**:
  - **Fight**: armas equipadas, selector de modo de fuego / munición cargada, botón de ataque/daño, armaduras y heridas críticas.
  - **Skills**: lista agrupada por categoría (`Awareness`, `Body`, `Control`, `Education`, `Fighting`, `Performance`, `Ranged Weapon`, `Social`, `Technique`), niveles, stat asociado y total clicable para tirar.
  - **Gear**: inventario completo, eurobucks + ledger modal, equipar/vender/dividir/borrar.
  - **Cyberware**: slots (`Cyberoptics`, `Cyberaudio`, `Neuralware`, `Cyberarm`, `Cyberleg`, `Internal`, `External`, `Borgware`, `Fashionware`) + opciones instaladas.
  - **Role**: habilidad de rol activa y sub-habilidades.
  - **Lifepath** y **Effects**.

---

### Fase 4 — Otros 4 Actores + 15 Hojas de Ítem 1:1
**Objetivo**: Cobertura completa de todos los documentos de CPR.
- **Actores**:
  - `cpr-mook`: hoja compacta estilo Foundry (`mook.css`) para NPCs rápidos.
  - `cpr-container`: hoja de alijo/botín/vendedor (`container.css`) con eurobucks e ítems.
  - `cpr-blackIce` y `cpr-demon`: hojas de Netrunning (`black-ice.css`, `demon.css`).
- **Ítems (`cpr-item-sheet`)**:
  - Marco unificado (`item.css`) con header, descripción, efectos y sub-panel de settings específico para cada uno de los 15 tipos (`weapon`, `armor`, `ammo`, `cyberware`, `cyberdeck`, `program`, `skill`, `role`, `criticalInjury`, `drug`, `gear`, `clothing`, `itemUpgrade`, `vehicle`, `netarch`).

---

### Fase 5 — Tiradas, Combate y Tarjetas de Chat 1:1
**Objetivo**: Replicar el flujo completo de combate y chat (`chat.css`, `item-card.css`, `dialog.css`).
- **Diálogos de tirada**:
  - Skill / Stat / Attack / Damage / Initiative / Death Save / Facedown con selector de Luck gastada, modificadores situacionales y tipo de fuego (Single, Aimed Shot, Autofire, Suppressive).
  - Regla oficial **1d10 crítico** (10 explota sumando `1d10`; 1 resta `1d10` por pifia).
- **Tarjetas de Chat (`ui.registerChatCardRenderer`)**:
  - Render 1:1 con `chat.css` y `item-card.css`.
  - Botón **Aplicar Daño** al token/objetivo seleccionado (`api.scene.selectedTokenIds()` + RPC servidor): calcula SP, penetración, ablación (-1 SP), multiplicador x2 en cabeza, y detección de Critical Injury (2+ seises en dados de daño).
- **Combate**: integración con `api.combat` para iniciativa CPR (`REF + 1d10`, más reglas de Black ICE / Demon).

---

### Fase 6 — Token HUD (Tabla de DV) + Compendios Core
**Objetivo**: Paridad de herramientas en mesa y contenido listo para jugar.
- **DV Token HUD**: portear `hud/dv.hbs` usando `api.ui.registerTokenHudButton` (widget interactivo sobre el token seleccionado con las tablas de DV por distancia y arma).
- **Compendios Core**: script de conversión/carga para importar los packs de `C:\Users\jair2\Desktop\fvtt-cyberpunk-red-core\src\packs\` (skills, roles, weapons, armor, cyberware, ammo, programs, critical injuries, gear) como compendios de `cpr`.

---

### Fase 7 — World Settings y Pulido Final
**Objetivo**: Reglas opcionales configurables por campaña y estabilidad.
- `api.worldSettings`: panel de configuración del sistema (reglas de daño, automatización de munición/ablación, moneda).
- Suite de tests unitarios para `derived.ts`, tiradas 1d10 críticas, cálculo de daño/ablación y RPCs de inventario/cyberware.

---

## Estrategia de Trabajo
Implementaremos **una fase a la vez**, validando build, tests y vista en navegador después de cada fase antes de pasar a la siguiente.
