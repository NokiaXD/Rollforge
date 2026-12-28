# Plan — Ficha de personaje CPR: paridad pendiente con `fvtt-cyberpunk-red-core`

Referencia (Foundry VTT): `C:\Users\jair2\Desktop\fvtt-cyberpunk-red-core`
Destino: `packages/cpr` (`@rollforge/cpr`)

Objetivo: completar en la ficha de personaje (`cpr-character`) lo que ya existe en el sistema de Foundry y todavía falta o está roto en Rollforge: **instalar/desinstalar cyberware, equipar y rastrear armas y armaduras, instalar mejoras/munición/programas en ítems, efectos activos reales y tiradas de combate correctas**, con paridad razonable de datos y UI.

> Estado de partida: la ficha visual ya está (CharacterSheet, LeftPane, RightPane, BottomPane, vistas móviles, ItemSheet, packs y assets). Lo que falta es la **capa de acciones y reglas** entre los ítems y el actor.

---

## 0. Bugs que bloquean lo ya escrito (P0)

Antes de añadir features hay que arreglar esto; si no, lo nuevo se construye sobre contratos que no coinciden.

| # | Síntoma | Causa | Dónde |
|---|---|---|---|
| 0.1 | Instalar/desinstalar cyberware desde la ficha siempre falla | El cliente envía `{ actorId, cyberwareId, parentId }` y el servidor lee `{ actorId, itemId, targetId }`. Móvil también pasa `cyberwareId` | `ui/character/CharacterSheet.tsx` (líneas ~228-266), `ui/character/mobile/MobileMoreView.tsx` (~283), `main.server.ts` `InstallCyberwareInput` / `UninstallCyberwareInput` y handlers `cpr:installCyberware` / `cpr:uninstallCyberware` |
| 0.2 | El cyberware instalado no aparece en su categoría | `CyberwareTab.tsx` usa `cyberoptics`, `cyberaudio`, `neuralware`, `cyberarm`, `cyberleg`; los packs usan `cyberEye`, `cyberAudioSuite`, `neuralWare`, `cyberArm`, `cyberLeg`, `cyberwareInternal`, `cyberwareExternal`, `fashionware`, `borgware`. Además `ItemSettings.tsx` tiene otra lista distinta (`internalCyberware`, `externalCyberware`, `cyberwareType` que no existe en el esquema) | `ui/character/CyberwareTab.tsx`, `ui/items/ItemSettings.tsx`, lista correcta ya en `shared/coreDefaults.ts::CprCyberwareType` |
| 0.3 | Los datos de instalación no están en el esquema | `CprCyberwareSystem` no declara `isInstalled`/`installedIn`, y los packs no los traen (igual que fvtt, donde son getters derivados de `installedItems.list`). El servidor los escribe a mano y quedan obsoletos al borrar/mover | `shared/datamodels.ts`, `main.server.ts`, `shared/derived.ts` |
| 0.4 | Secciones de la hoja de ítem nunca se muestran | `ItemMixinFields.tsx` condiciona `Physical` a `weight` (no existe en el esquema), `Loadable` a `ammoData` (no está en defaults; en fvtt está deprecado), `Upgradable` a `isUpgraded`/`upgrades` (son getters en fvtt, no campos), `Installable` a `isInstalled`, y `Attackable` lee `canHold`/`ignoresArmor` que no existen (son `handsReq`, `canIgnoreArmor`, `ignoreArmorPercent`, `ignoreBelowSP`) | `ui/items/ItemMixinFields.tsx` |
| 0.5 | La pestaña Effects de ítem y los efectos derivados no coinciden | `derived.ts` lee `item.flags.cpr.effects`; `EffectsTab.tsx` lee `item.system.effects`; `ItemSheet.tsx` lee/escribe `sys.reveal` cuando el esquema y los packs usan `revealed`. Nadie crea/edita cambios de efecto | `shared/derived.ts`, `ui/character/EffectsTab.tsx`, `ui/items/ItemSheet.tsx` |
| 0.6 | Equipar no aplica reglas | `cpr:equipItem` solo cambia `equipped`: no valida manos (`handsReq`), no limita cyberdeck único, no auto-rastrea armadura en `externalData`, no propaga el estado a ítems instalados | `main.server.ts` `cpr:equipItem`, `ui/character/CharacterSheet.tsx` |
| 0.7 | Humanidad máxima ignora cyberware anidado | `derived.ts` solo mira cyberware instalado directo en el actor (`actor.installedItems.list` o `installedIn`), no opciones dentro de fundacionales ni dentro de contenedores anidados (fvtt: `isInstalledInActor` sube la cadena) | `shared/derived.ts` |
| 0.8 | Tiradas de ataque/rol usan textos, no cálculos | `FightTab.tsx` arma `1d10 + Handgun` (concatena el nombre de la skill como número); `RoleTab.tsx` usa `1d10 + Rank (N)`; `SkillsTab.tsx` lee `system.skillmod` que no está en el esquema | `ui/character/FightTab.tsx`, `RoleTab.tsx`, `SkillsTab.tsx`, `shared/rolls.ts` |
| 0.9 | El daño solo ablanda una armadura | `cpr:applyDamage` toma `armorRef` único (`currentArmor*`) y ablanda solo ese ítem; fvtt ablanda **todas** las armaduras equipadas de la ubicación y actualiza `externalData` | `main.server.ts` (`cpr:applyDamage`), `ui/character/FightTab.tsx` (`ablateArmor`) |

---

## Mapa de brechas (fvtt → Rollforge)

| Funcionalidad de ficha | fvtt (referencia) | Estado en `packages/cpr` | Fase |
|---|---|---|---|
| Instalar cyberware con selección de fundacional/opción y modo de pérdida de humanidad (roll/static/none) | `actor/cpr-actor.js::installCyberware`, `dialog/cpr-install-cyberware-prompt.hbs` | RPC existe con contrato roto; UI instala sin diálogo y el servidor elige el primer candidato | 1 |
| Desinstalar cyberware (confirmación, recursivo en opciones anidadas, recalcular humanidad/EMP) | `cpr-actor.js::uninstallCyberware`, `container.js::uninstallItems({recursive})` | RPC básico; no recursivo, no pide confirmación | 1 |
| Render anidado de cyberware (fundacional → opciones → opciones de opciones) | `right-pane/cpr-cyberware-foundational-content.hbs` + `cpr-cyberware-optional-content.hbs` | Solo 2 niveles; categorías rotas (0.2) | 1 |
| Ciclo equipar (`owned → carried → equipped`), manos, un cyberdeck, auto-track de armadura, cascada a instalados | `character-sheet.js::_cycleEquipState`, `cpr-actor.js::updateTrackedArmor` | Solo `equipped/carried`; sin reglas ni track | 2 |
| Armas de cyberware instalado + armas cuerpo a cuerpo/sin arma en Fight | `datamodels/actor/components/weapons-schema.js`, `fight/mixin/cpr-weapon.hbs` | Fight solo lista `cpr-weapon` con `equipped` | 2 |
| Penalización de armadura en REF/DEX/MOVE y SP con mejoras | `cpr-actor.js::_calculateDerivedStats`, `cpr-attackable.js`, `cpr-upgradable.js` | Parcial: cuenta penalty de armaduras equipadas, sin mejoras | 2 |
| Ablación/reparación de armadura a todas las equipadas de la ubicación | `cpr-actor.js::_ablateArmor`, `_repairArmor` | Ablación por ítem individual y RPC de daño solo una | 2 |
| Instalar mejoras (`itemUpgrade`) en arma/armadura/ropa/gear/cyberdeck/cyberware/vehículo con slots | `item/mixins/cpr-upgradable.js`, `cpr-item-sheet.js::_manageInstalledItems`, `_selectInstallableItems` | Sin UI ni RPC; `installedItems` existe en datos pero no se gestiona | 3 |
| Cargar/cambiar/descargar munición y recargar (`magazine.value`, `loadedAmmo`, overrides) | `item/mixins/cpr-loadable.js`, `item/types/cpr-ammo.js`, `cpr-changeAmmo-glyph.hbs`, `cpr-reload-glyph.hbs` | Sin UI ni lógica; `CprLoadableMixin` no tiene `loadedAmmo` | 3 |
| Instalar programas en cyberdeck, rez/derez en Netspace | `cpr-character-sheet.js::_cyberdeckProgramExecution`, `netrunning/*.hbs` | Fight/Netspace lista programas sin instalación ni estado | 3 |
| Efectos activos: creación/edición/toggle, `usage`, supresión | `item/mixins/cpr-effects.js`, `effects-tab`, AE de Foundry | Toggle/borrar efecto del actor; ítems no muestran efectos reales | 4 |
| Ataque con arma: stat + skill + attackmod (mejoras) + modo de fuego + bonos de efectos/heridas | `cpr-attackable.js::_createAttackRoll` | Preview con fórmula inválida | 5 |
| Daño con overrides de munición/mejoras y crítica (2+ seises) | `cpr-attackable.js`, `rolls/cpr-rolls.js` | `calculateDamageApplication` ya existe; falta alimentar stats efectivos | 5 |
| Acciones varias de ficha: snort droga, dividir stack, favorito, reparar, DV por arma, borrar con confirmación recursiva | `cpr-actor-sheet.js::_itemAction`, `cpr-drug.js::snort`, `character-sheet.js::_repairArmor`, `cpr-dv-glyph.hbs` | No existen (salvo DV en HUD de token) | 5 |
| Mook: auto-instalar/auto-equipar al arrastrar | `cpr-actor.js::handleMookDraggedItem` | No | 5 |
| Paridad móvil de todo lo anterior | — | Vistas móviles replican solo el estado actual | 1-5 |

---

## Decisiones de diseño

1. **Fuente única de verdad para lo instalado: `installedItems.list` del contenedor** (como fvtt). `isInstalled`, `installedIn` e `isInstalledInActor` se calculan con helpers puros; **no se persisten**. Se eliminan las escrituras actuales de `isInstalled`/`installedIn` del servidor y los tests que las afirman pasan a comprobar la lista del contenedor.
2. **Helpers compartidos en `packages/cpr/src/shared/items.ts`** (puros, testeables con vitest, usados por servidor y cliente):
   - `isInstalled(itemId, items)`, `getInstalledIn(itemId, items)`, `isInstalledInActor(itemId, actorId, items)` (sube la cadena de contenedores, como `CyberwareDataModel.isInstalledInActor`).
   - `getRecursiveInstalledIds(containerId, items)` (BFS), `getAvailableInstallSlots(container, items)` (aplica mejora `slots`: `override` gana; `modifier` suma), `canInstall(container, item, items)`.
   - `getInstalledUpgrades(item, items)` y `getTotalUpgradeValues(item, dataPoint, items)` con la semántica de `cpr-upgradable.js::getTotalUpgradeValues`/`applyUpgradeValue`: suma modificadores, el `override` mayor gana; sobre daño no numérico concatena `base + mod`.
   - `getLoadedAmmo(weapon, items)` (primer `ammo` en `installedItems.list`), `getEffectiveWeaponStats(weapon, items)` (attackmod, damage con override de munición, rof, magazine capacity, handsReq, `damageCrit` override).
   - `getTrackedArmor(actor, location)` / `isArmorTracked(armor)` leyendo `externalData.currentArmor*`.
3. **RPCs con contrato único**: todos los ítems usan `{ actorId, itemId, ... }`; contenedor destino = `targetId`; nunca `cyberwareId`/`parentId`. Las confirmaciones/diálogos viven en el cliente; el servidor valida y escribe.
4. **Estado `equipped` de ítems instalados**: al instalar algo equipable dentro de un contenedor equipado, hereda `equipped` (fvtt `installItems`); al equipar un contenedor, se propaga en cascada a lo instalado (fvtt `_cycleEquipState`).
5. **Efectos en `flags.cpr.effects`** (ya leído por `derived.ts`) para actor e ítems; se unifica la UI sobre esa fuente.

---

## Fases

### Fase 0 — Higiene de contratos y esquema (P0)

**Objetivo:** que instalar/equipar deje de fallar y que la hoja de ítem muestre sus campos reales.

Cambios:
- `ui/character/CharacterSheet.tsx`: enviar `{ actorId, itemId, targetId? }` en `cpr:installCyberware` / `cpr:uninstallCyberware`; y `{ actorId, itemId, equipped }` ya está bien.
- `ui/character/mobile/MobileMoreView.tsx` y cadenas de callbacks: usar la misma firma `(itemId, targetId?)`.
- `shared/coreDefaults.ts`: exportar `CPR_CYBERWARE_TYPES` (valores reales de los packs) y etiquetas es/en; usar en `CyberwareTab.tsx`, `ItemSettings.tsx` y packs/convert.
- `shared/datamodels.ts`: añadir a `CprCyberwareSystem` los campos calculados? **No**: declarar solo lo que se persiste; los helpers de `shared/items.ts` cubren los getters. Corregir defaults para que incluyan lo que espera la UI real: `reveal`→`revealed` (ya está `revealed`), `magazine` con `max`, `installedItems.usedSlots`, y en armas `installedItems.allowedTypes: ["itemUpgrade", "ammo"]` si son `isRanged`.
- `ui/items/ItemMixinFields.tsx`: condicionar por claves reales (`"brand" in system && "concealable" in system` para físico; `"magazine" in system` para loadable; `"installedItems" in system` para contenedor; `"modifiers" in system` para upgrade; usar `handsReq`, `canIgnoreArmor`, `ignoreArmorPercent`, `ignoreBelowSP`, `ammoVariety`, `fireModes`).
- `ui/items/ItemSheet.tsx`: `revealed` en vez de `reveal`; la pestaña Effects se rehará en Fase 4.
- Tests: actualizar `main.server.test.ts` (instalación comprueba lista del contenedor y humanidad), añadir `shared/items.test.ts` con casos de cadena anidada/slots.

**Aceptación (la corre el usuario):** `pnpm --filter @rollforge/cpr test` y build de `cpr`; instalar cyberware desde escritorio y móvil llega al servidor con contrato válido.

---

### Fase 1 — Instalación de cyberware completa

**Objetivo:** flujo fiel a fvtt: elegir destino y modo de pérdida de humanidad, instalar en fundacional u opción compatible, desinstalar recursivo y recalcular humanidad/EMP.

Referencia fvtt: `actor/cpr-actor.js::installCyberware` (~510-620), `uninstallCyberware` (~632-660), `_calcMaxHumanity` (~1868), `loseHumanityValue` (~1920); `item/mixins/cpr-container.js`; `templates/dialog/cpr-install-cyberware-prompt.hbs`.

Cambios:
- **Servidor** (`main.server.ts`):
  - `cpr:installCyberware { actorId, itemId, targetId?, humanityLossType?: "roll"|"static"|"none" }`:
    - si es fundacional: destino = actor; si ya hay uno del mismo `type` instalado en actor, rechazar (fvtt exige fundacional única por tipo? verificar con `cpr-actor.js`; como mínimo validar tipo y duplicado).
    - si es opción: buscar contenedores instalados (cadena BFS) con `installedItems.allowed && allowedTypes.includes("cyberware")`, tipo de fundacional coincidente (`type`) y `availableSlots >= size`. Con `targetId` usar ese y validar; sin `targetId` error claro (el cliente siempre manda uno desde el diálogo).
    - escribir `installedItems.list` y `usedSlots` del contenedor (servidor valida <= slots), herencia de `equipped` si equipable.
    - pérdida de humanidad: `static` = suma de `humanityLoss.static` del ítem **y sus opciones ya instaladas recursivamente**; `roll` = tirada con la suma de fórmulas (`api.dice.roll`) y mensaje/chat card; `none` = 0. Aplicar a `derivedStats.humanity.value` con clamp a 0 y transacción en ledger, luego `recomputeActorDerived`.
  - `cpr:uninstallCyberware { actorId, itemId }`: quitar del `installedItems.list` de todos sus contenedores; **recursivo** en opciones instaladas dentro de él; actualizar `usedSlots`; recalcular humanidad máxima y EMP (subir máximo si la humanidad actual estaba al máximo, como `setMaxHumanity`).
  - `cpr:deleteItem`: si el ítem tiene instalados, confirmación en cliente y desinstalación recursiva (no dejar ids huérfanos).
- **Derived** (`shared/derived.ts`): calcular `cyberwarePenalty` usando `isInstalledInActor` (cadena completa) para humanidad máxima; efectos de cyberware instalado anidado; armas de cyberware (`isWeapon && isInstalledInActor`) disponibles en Fight.
- **UI** (`ui/character/CyberwareTab.tsx` + nuevo `ui/dialogs/InstallCyberwareDialog.tsx`):
  - Lista de destinos compatibles (fundacional propia o contenedores instalados con slots libres), mostrando slots disponibles; selector de modo de pérdida con previsualización estática/roll.
  - Render recursivo de la cadena instalada (indentación por profundidad), categorías correctas, slots `usados/total`; lista "Owned / Uninstalled" con botón Instalar; botón Desinstalar con modal de confirmación (`ui/dialogs/ConfirmDialog.tsx` reutilizable).
  - Tras RPC, refrescar children y actor (ya lo hace `CharacterSheet`).
  - Propagación a `ui/character/mobile/MobileMoreView.tsx` (mismos props/diálogos).
- **Solo lectura de ítems instalados**: en fvtt, la hoja de un ítem instalado se abre read-only; en Rollforge `api.ui.openDocument` no permite pasarlo; opcional: mostrar un aviso en `ItemSheet` si el ítem está instalado. No bloqueante.
- **Tests** (`main.server.test.ts` / nuevo `inventory.test.ts`): instalar fundacional + opción + opción anidada en slot (chipware socket), humanidad estática vs rolled vs none, slots y `usedSlots`, desinstalación recursiva, humanidad máxima/EMP tras desinstalar, rechazo sin fundacional/sin slots.

---

### Fase 2 — Equipar y "aplicar" armas y armaduras

**Objetivo:** que equipar en la ficha aplique las reglas del manual y la Fight muestre lo que corresponde.

Referencia fvtt: `character-sheet.js::_cycleEquipState`, `_repairArmor`; `cpr-actor.js::updateTrackedArmor` (~1081), `_ablateArmor` (~1713); `datamodels/actor/components/weapons-schema.js`; `templates/actor/mixin/fight/*`.

Cambios:
- **Servidor** (`main.server.ts`):
  - `cpr:equipItem { actorId, itemId, equipped }` ampliado:
    - `carried → equipped`: validar manos totales (suma `handsReq` de armas equipadas ≤ 2; ignorar armas de cyberware si aplica); rechazar segundo cyberdeck equipado; si es armadura, fijar `externalData.currentArmorHead/Body/Shield` (id, value, max) como rastreada; si es contenedor, propagar `equipped` a los instalados equipables.
    - `equipped → owned`: si era armadura rastreada, limpiar su `currentArmor*`; al desequipar un arma con munición cargada, descargar (`unload`) devolviendo balas al ítem munición; si es cyberdeck, `isRezzed=false` en programas instalados.
    - `carried` se guarda tal cual.
  - Nuevos RPC:
    - `cpr:ablateArmor { actorId, location: "head"|"body"|"shield", delta }` que aplique a **todas** las armaduras equipadas de la ubicación (clamp 0..SP efectivo incluyendo mejoras `headSp`/`bodySp`/`shieldHp`) y actualice `externalData.currentArmor*` en una sola operación (como `_ablateArmor`).
    - `cpr:repairArmor { actorId, itemId }` que ponga `ablation=0` en head/body y `shieldHitPoints.value=max` (con mejora `shieldHp`) y actualice `externalData` si está rastreada; además resetear `headLocation.ablation`/`bodyLocation.ablation` aunque la armadura no cubra esa ubicación (fvtt lo hace en `_repairArmor`).
  - `cpr:applyDamage`: ablandar todas las armaduras equipadas de la ubicación (con SP efectivo = sp ± mejoras `headSp`/`bodySp`; escudo = `shieldHitPoints.value`), respetar `autoAblation`/`defaultAblationAmount`/`headshotMultiplier` existentes; actualizar `externalData` rastreado.
  - `cpr:equipItem` y montaje de armas: los `cpr:rollCheck` de ataque (Fase 5) consumirán `weapons` resueltas.
- **Datos/Derived** (`shared/derived.ts` + `shared/items.ts`):
  - Dejar de re-elegir armadura por "mejor SP": `externalData.currentArmor*` se actualiza por tracking explícito (equipar/rastrear/ablandar/reparar). En `computeDerivedActorData`, para la armadura rastreada, calcular `value` con ablación/mejoras; penalización de armadura de las equipadas de head/body (una vez por ítem).
  - SP de armadura con mejoras (`bodySp`, `headSp`, `shieldHp`) al mostrar y al aplicar daño.
- **UI FightTab** (`ui/character/FightTab.tsx`, `MobileFightView.tsx`):
  - Lista de armas: `cpr-weapon` equipadas + cyberware con `isWeapon && isInstalledInActor` (marcadas "Cyberware") + arma sin arma si aplica; mostrar munición cargada (`loadedAmmo` + `magazine.value`), ROF/daño/attackmod **efectivos** (con mejoras y munición; pills existentes), manos requeridas.
  - Armaduras: mostrar las equipadas; la estrella (activa/rastreada) se refleja desde `externalData.currentArmor*`; botones de ablar (-1) y reparar (+1) / reparar total llaman a los RPC nuevos (afectan a todas las de la ubicación, no solo a la mostrada); indicador de penalización en REF/DEX/MOVE.
  - GearTab: ciclo de equipar `owned → carried → equipped` (un clic), mostrando estado; icono de armadura rastreada.
- **Tests**: equipar arma de 2 manos + otra de 1 → rechazo; auto-track de armadura al equipar y limpieza al desequipar; cascada de `equipped` a upgrades instalados; ablate/reparar con múltiples armaduras equipadas; `derived` con penalización y mejoras `bodySp`; daño a cabeza/escudo con armaduras múltiples.

---

### Fase 3 — Instalar mejoras, munición y programas (contenedores)

**Objetivo:** que `itemUpgrade`, `ammo` y `program` se instalen de verdad en sus contenedores y afecten las estadísticas.

Referencia fvtt: `container.js` (`installItems`, `uninstallItems`, `availableInstallSlots`, `getInstallableItems`), `cpr-upgradable.js`, `cpr-loadable.js`, `cpr-item-sheet.js::_manageInstalledItems`/`_selectInstallableItems`, `netrunning/*.hbs`.

Cambios:
- **Servidor** (`main.server.ts`):
  - `cpr:installItem { actorId, itemId, targetId }` y `cpr:uninstallItem { actorId, itemId, targetId? }`:
    - validar contenedor: `installedItems.allowed`, `allowedTypes.includes(item.type)`, `availableSlots >= size` (con mejora `slots`), `itemUpgrade.system.type === container.type`, no instalarse en sí mismo, norobar ítem ya instalado en otro contenedor (excepto munición, que puede ir en un arma).
    - escribir `installedItems.list` + `usedSlots`; herencia de `equipped` (si el contenedor está equipado, el upgrade instalado queda `equipped`).
    - desinstalar actualiza slots y, si procede: munición descargada devuelve balas (`cpr:unloadWeapon`), mejora de cargador reduce `magazine.value` devolviendo exceso a munición, programa instalado → `isRezzed=false`.
  - `cpr:loadWeaponAmmo { actorId, weaponId, ammoId | null }`: instala/desinstala munición en `installedItems` (0 slots); herencia de equipado; `null` descarga.
  - `cpr:reloadWeapon { actorId, weaponId }`: recarga balas desde la munición instalada hasta `getMagazineCapacity()` (base `magazine.max` + mejora `magazine`), decrementa `ammo.system.amount`; si no hay munición instalada, error indicando que el cliente debe abrir el diálogo de carga.
  - `cpr:rezProgram { actorId, programId, rezzed, amount? }` (o `rez`/`derez`/`reduce`/`reset` como fvtt si se replica Netspace completo).
- **Datos**: `CprLoadableMixin` añadir nada persistido; `getLoadedAmmo` por helper. Añadir en `shared/items.ts` `getMagazineCapacity(weapon, items)` y `applyUpgradeValue`.
- **UI**:
  - Nuevo `ui/dialogs/ManageInstalledDialog.tsx` (estilo fvtt `_selectInstallableItems`): lista instalados (desmarcables) e instalables compatibles (marcables) con slots disponibles; un solo guardado con RPCs.
  - `GearTab.tsx` y vistas móviles: botón "gestionar" en armas/armaduras/ropa/gear/cyberdeck/cyberware/vehículos; `ItemSheet` puede enlazar al mismo diálogo si se abre desde el actor.
  - `LoadAmmoDialog.tsx` para arma: elegir munición compatible por `weapon.ammoVariety.includes(ammo.variety)` (mostrar `xN` y opción "Descargar"), y botón recargar.
  - FightTab: mostrar munición cargada y tipo; pills de daño/autofire con override de munición y mejoras; ROF/attackmod efectivos; acciones recargar/cambiar munición (arma a distancia).
  - Netspace (`FightTab`/`MobileFightView`): listar cyberdeck equipado, slots usados/total, programas instalados y rezzed; acciones rez/derez; al desinstalar programa `isRezzed=false`.
- **Derived** (`shared/derived.ts`): efectos de mejoras instaladas y munición en el cálculo de stats efectivos donde aplique (p. ej. `bonuses` de armas/armaduras no se agregan a stats del actor salvo `slots`, `bodySp`, `headSp`, `shieldHp`, `maxHp`? Seguir fvtt: `getTotalUpgradeValues` se consulta por ítem, no en derived del actor salvo slots/armor; el resto se resuelve en UI/rolls).
- **Tests**: instalar/quitar upgrade en arma y armadura con slots; rechazo tipo/slots; capacidad de cargador con mejora `magazine`; recargar consume `ammo.amount`; descargar devuelve balas; instalar programa en cyberdeck y rez/derez.

---

### Fase 4 — Efectos activos reales

**Objetivo:** que los efectos de actor e ítems se puedan crear/editar/activar y que se apliquen según `usage`.

Referencia fvtt: `item/mixins/cpr-effects.js` (`areEffectsSuppressed`, `getAllowedUsage`), `datamodels/item/mixins/effects-schema.js`, `right-pane/cpr-effects.hbs`; efectos como documentos embebidos de Foundry.

Cambios:
- **Fuente única**: `flags.cpr.effects` (ya leída por `derived.ts::readEffectsFromFlags`). `EffectsTab.tsx` deja de leer `item.system.effects` y muestra los efectos de actor + ítems desde flags; corrige keys duplicadas (`${sourceName}-${effect.id}`).
- **UI de efectos**: nuevo `ui/dialogs/EffectsEditorModal.tsx` (o sección en pestaña Effects) para crear/editar/copiar/borrar/toggle efectos y sus `changes` (`key`, `mode`: ADD/MULTIPLY/OVERRIDE/UPGRADE/DOWNGRADE, `value`) y nombre. En `ItemSheet.tsx`, pestaña Effects con la misma lista y editor; persistir `revealed` (no `reveal`) y `usage`.
- **Supresión** (`shared/derived.ts`): implementar `areEffectActive(item, effect, context)` según `usage`:
  - `always` → activo; `toggled` → según `disabled`;
  - `carried` → activo salvo `equipped === "owned"`;
  - `equipped` → solo `equipped === "equipped"`;
  - `installed` → solo si está instalado en actor (o en contenedor equipado/instalado según fvtt; caso ropa: upgrade instalado en ropa equipada);
  - `rezzed` → solo si `isRezzed`;
  - `snorted` → droga consumida (efecto habilitado); `getAllowedUsage(type)` para limitar opciones en UI (physical → carried/equipped; cyberware → installed; program → rezzed; drug → snorted; siempre always/toggled).
- **Aplicación**: `computeDerivedActorData` recorre efectos activos de actor + ítems activos; soportar como mínimo las keys que ya usa (`bonuses.*`, `system.stats.*`, `skills.*`) y documentar/extender si se necesitan (`system.derivedStats.*`); reutilizar `applyNumericChange`.
- **Tests**: `derived.test.ts`: efecto `equipped` se apaga al pasar a `owned`/`carried`; efecto `installed` solo con cyberware instalado; efecto `rezzed`; actor effect toggle; `skills.*`.

---

### Fase 5 — Combate, tiradas y acciones restantes de ficha

**Objetivo:** que los botones de la ficha calculen tiradas reales y completar las acciones menores de fvtt.

Cambios:
- **Ataque** (`shared/combat.ts` + `FightTab.tsx`/`MobileFightView.tsx` + `RollDialog.tsx`):
  - `computeAttack(actor, weapon, items)` devuelve `{ skillName, skillLevel, statKey, statValue, attackMod, baseMod, fireModes }`:
    - skill = `weapon.system.weaponSkill` (para autofire/suppressive usar `Autofire` como fvtt `_createAttackRoll`);
    - stat = `ref` si `isRanged && weaponType !== "thrownWeapon"`, si no `dex`;
    - stat efectivo = `computeDerivedActorData(...).effectiveStats[stat]` (incluye penalización de armadura); skill level del ítem `cpr-skill` con ese nombre + `bonuses` de efectos; `attackMod` efectivo (mejoras + munición si aplica); modificadores de modo de fuego (`getFireModeModifier`); woundStateMod y bonos de efectos (`bonuses.universalAttack`, `ranged`/`melee`, `aimedShot`, `autofire`, `suppressive`, `singleShot`, `allActions`) y de rol si se cubren.
    - Pasar `baseMod` a `RollDialog` en vez de la fórmula string; el resultado ya usa `cpr:rollCheck` y `fireMode`.
  - Consumo de balas al atacar: 1 bala (single/aimed), 10 (autofire/suppressive) si hay munición cargada; validar `magazine.value >= consumo` antes de tirar; descontar tras la tirada (como `dischargeItem`).
- **Daño**: usar `getEffectiveWeaponStats` para la fórmula de daño (override de munición/mejoras) y `damageCrit` override de munición; `FightTab` "Roll Damage" usa `formula` efectiva. El botón "Aplicar daño" del chat ya usa `cpr:applyDamage` (actualizado en Fase 2).
- **Modo de fuego por arma**: persistir selección en `actor.flags.cpr.fireModes[weaponId]` (como flags `firetype-${id}` de fvtt) y `cpr:setFireMode { actorId, weaponId, mode }` o escritura directa vía RPC; la UI de `FightTab` muestra los radios Aimed / Autofire (si `fireModes.autoFire>0`) / Suppressive (si `suppressiveFire`).
- **DV por arma**: botón en cada arma a distancia que llame a `cpr:setTokenDvTable` (RPC existente) con `weapon.dvTable` y, si el modo es autofire, `" (Autofire)"` (fvtt `_setDvTable`); reutilizar el token seleccionado como hace `DvHudWidget`.
- **Acciones varias** (RPCs pequeños + botones en GearTab/FightTab y móvil):
  - `cpr:snortDrug { actorId, itemId }`: confirmar, decrementar `amount` (≥1), `usage="snorted"`, habilitar efectos del ítem (todos si `consumed` es "None", o el efecto con ese nombre).
  - `cpr:splitItem { actorId, itemId, amount }`: crea copia con `amount` y resta al original (para `stackable` con `amount>1`).
  - Favorito: toggle `system.favorite` (ya está en esquema; la SkillsTab ya lo usa); pin visual en GearTab/FightTab.
  - `cpr:updateRoleAbility` o reutilizar `cpr:updateLedger`-style: editar rango de habilidad de rol y subhabilidad desde `RoleTab` (input falta en subhabilidades) y tirada de rol usando `rank + stat + bonuses` en vez de `1d10 + Rank`.
  - Reparar armadura (Fase 2) y gestor de instalados (Fase 3) ya cubiertos.
- **Mook** (`ui/actors/MookSheet.tsx`): al añadir ítem por drag/creación: auto-instalar cyberware en fundacional compatible (si falla, rechazar/borrar como `handleMookDraggedItem`), auto-equipar ítems equipables, ignorar lesiones críticas.
- **Tests**: `rolls.test.ts`/nuevo `combat.test.ts`: ataque con REF/skill/attackmod/modo/bonos; consumo de balas; daño con override de munición; `snort`; `split`; `setFireMode`; auto-instalación de mook.

---

## Orden recomendado y esfuerzo

1. **Fase 0** (imprescindible, pequeño): contratos, categorías, gates de ItemMixinFields, `revealed`.
2. **Fase 1** (alto valor, medio): instalación de cyberware completa.
3. **Fase 2** (alto valor, medio): equipar/rastrear armas y armaduras, ablación múltiple, derivados.
4. **Fase 3** (alto valor, grande): mejoras, munición, programas.
5. **Fase 4** (medio): editor real de efectos y supresión por `usage`.
6. **Fase 5** (medio): tiradas de combate y acciones menores; paridad móvil y mook en cada fase.

## Fuera de alcance (no hace falta para esto)

- Tarjetas de ítem en chat por Ctrl+clic, venta/compra en contenedores (vendor), generación de Net Architecture, Black ICE/demonios, migraciones de compendios, ni duplicar 1:1 todos los diálogos de Foundry si el equivalente de Rollforge ya cubre la acción.

## Verificación

El usuario ejecuta y reporta:
- `pnpm --filter @rollforge/cpr test` (incluye `main.server.test.ts`, `derived.test.ts`, `items.test.ts`, `combat.test.ts` nuevos).
- `pnpm --filter @rollforge/cpr build` / `pnpm -r build`.
- Prueba manual en la ficha: instalar cyberware (fundacional → opción → opción), equipar arma de dos manos + armadura (ver SP y penalización), cargar munición y recargar, instalar mejora, efecto con `usage: equipped`, atacar y aplicar daño.
