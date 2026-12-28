# Auditoría de `packages/cpr` vs `fvtt-cyberpunk-red-core`

Comparativa exhaustiva entre la implementación actual de Cyberpunk RED en Rollforge ([packages/cpr](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr)) —incluyendo los cambios actuales en el árbol de trabajo— y el sistema oficial de Foundry VTT (`C:/Users/jair2/Desktop/fvtt-cyberpunk-red-core`).

---

## Parte 1 — Bugs detectados en la implementación actual

> [!CAUTION]
> Hay **6 bugs P0** que rompen compilación TypeScript, provocan crashes en tiempo de ejecución al abrir pestañas de la ficha o dejan subsistemas enteros inoperativos (Cyberware, Ledger, Tirada de Muerte y todos los Efectos Activos de los compendios).

### 1.1 Bloqueantes / Crashes / Contratos rotos (P0)

| # | Bug | Causa exacta | Archivos afectados |
|---|---|---|---|
| **P0-1** | **Crash al renderizar Combate / Cyberware (`TypeError: docs is not iterable`) + error TS** | `isInstalledInActor(itemId, actorId, docs)` exige **3 argumentos**, pero las nuevas secciones lo llaman con **2** (`isInstalledInActor(d.id, allDocs)`), pasando `allDocs` como `actorId` y `undefined` como `docs`. Rompe la pestaña **Cyberware** siempre y la pestaña **Combate** (por defecto) en cuanto el actor posee cualquier cyberware con `isWeapon: true`. | [items.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/shared/items.ts#L78-L101), [CombatSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/CombatSection.tsx#L121), [CyberwareSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/CyberwareSection.tsx#L36-L40) |
| **P0-2** | **Ledger (Eurobucks / IP / Reputación) falla 100% en Personaje y Contenedor** | Triple desajuste de contrato:<br>1. El servidor (`cpr:updateLedger`) espera `{ actorId, property, action, value, reason }` y devuelve `{ property, value, transactions, derived }`.<br>2. `LedgerModal` envía `{ actorId, field, mode, value, reason }` → el servidor lanza `Property undefined is not a valid ledger`, y además el cliente hace `setLedger(res.ledger)` (`undefined` → crash en `ledger.value.toLocaleString()`).<br>3. `ContainerSheet` monta `<LedgerModal title=... ledger=... onClose=... onSubmit=... />` con props inexistentes (`FIELD_LABELS[undefined]` → crash inmediato al abrir). | [main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L186-L192), [main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L1528-L1595), [LedgerModal.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/LedgerModal.tsx#L70-L79), [ContainerSheet.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/actors/ContainerSheet.tsx#L459-L473) |
| **P0-3** | **El 100% de los ítems de compendio perdieron sus Active Effects + Drag & Drop borra `flags`** | 1. `convert-packs.mjs` ignora por completo `parsed.effects` de los YAML de Foundry (`mode: 1..5`, `changes`, `disabled`), generando todos los `.json` de `packs/` sin `flags.cpr.effects`. Ninguna lesión crítica (ej. *Broken Leg* `-4 MOVE`), droga (ej. *Boost* `+2 INT`), mejora de ropa ni cyberware (*Pain Editor*, *Sandevistan*, *Kerenzikov*) tiene efectos.<br>2. `actorDrop.ts` y `cpr:addItem` no copian `source.flags` (`flags: {}`), borrando los efectos al arrastrar cualquier ítem.<br>3. En Foundry las skills en efectos usan claves `bonuses.<camelCase>` (ej. `bonuses.wardrobeAndStyle`, `bonuses.perceptionSight`, `bonuses.resistTortureOrDrugs`), pero `derived.ts` solo reconoce `bonuses.<CprActorBonuses>` o `skills.<Nombre>`. | [convert-packs.mjs](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/scripts/convert-packs.mjs#L245-L256), [actorDrop.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/common/actorDrop.ts#L50-L68), [main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L343-L353), [derived.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/shared/derived.ts#L353-L380) |
| **P0-4** | **Death Save totalmente roto (`targetNumber = 1`, explota/implota el d10, gasta Luck y no sube penalizador)** | 1. `StatsSection` llama `onRollPreview("Death Save", "1d10 + ${deathSave.value}")`; `parsePreviewRoll` hace `trimmed.match(/(\d+)/)` que captura el **`1` de `"1d10"`** y fija **`targetNumber = 1`** en vez de `BODY` (muerte casi garantizada).<br>2. En CPR (y `CPRDeathSaveRoll` en Foundry), la tirada de muerte **no explota ni implota** (`calculateCritical: false`), pero `cpr:rollCheck` tira un segundo `1d10` en `1` o `10` (restando `1d10` al sacar `1`).<br>3. Si se pasa `luckSpent`, el servidor descuenta Luck del actor antes de vaciar `modifiers` en la rama `deathSave`.<br>4. Al superar una tirada de muerte, no incrementa `deathSave.penalty` en `+1` como exige el reglamento. | [StatsSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/StatsSection.tsx#L179-L183), [rolls.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/shared/rolls.ts#L254-L260), [main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L1630-L1721) |
| **P0-5** | **Clave inválida `"affectation"` en `LifepathSection` (error TS + campo fantasma)** | `LIFEPATH_FIELDS` usa `key: "affectation"`, pero `CprCharacterSystem["lifepath"]` (y Foundry `character-datamodel.js`) define **`affections`** (además falta `roleLifepath`). | [LifepathSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/LifepathSection.tsx#L10), [datamodels.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/shared/datamodels.ts#L139-L157) |
| **P0-6** | **`ItemSettings` corrompe `system.rez` de `cpr-program` (`NaN` + machaca objeto)** | `CprProgramSystem.rez` es un objeto `{ value, max, transactions }`, pero `ItemSettings.tsx` hace `Number(system.rez ?? 0)` (produce `NaN`) y al editar sobrescribe `system.rez` con un `number` primitivo. | [ItemSettings.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/items/ItemSettings.tsx#L504-L514), [datamodels.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/shared/datamodels.ts#L455) |

---

### 1.2 Bugs graves de reglas, combate y sincronización de estado (P1)

1. **Imposible editar `EMP` base y `LUCK` máxima en `StatsSection`**:
   - En [StatsSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/StatsSection.tsx#L52-L70), para `luck` y `emp` el único `<input>` modifica solo `.value` y nunca `.max`. Acto seguido, `recalculateDerived` recalcula `emp.value = Math.floor(humanity.value / 10)` (que sale de `10 * emp.max`), **revirtiendo inmediatamente cualquier cambio a `EMP`** y dejando `LUCK.max` bloqueado en `6`.
2. **Retratos rotos en 4 hojas de Actor (`Mook`, `Container`, `BlackIce`, `Demon`)**:
   - [MookSheet.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/actors/MookSheet.tsx#L218-L223), [ContainerSheet.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/actors/ContainerSheet.tsx#L211-L215), [BlackIceSheet.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/actors/BlackIceSheet.tsx#L53-L57) y [DemonSheet.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/actors/DemonSheet.tsx#L53-L57) leen y guardan `actor.system.img` en vez de `actor.img` (nivel raíz del `Document`), por lo que el avatar no se refleja en tokens, chat ni directorios.
3. **Controles de Death Save y HP Max en `MookSheet` son no-ops + inconsistencia en Mooks**:
   - [MookSheet.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/actors/MookSheet.tsx#L287-L361) edita `hp.max` y `deathSave.value` (en vez de `deathSave.penalty`) y llama `updateSystem`, que ejecuta `applyDerivedToActorSystem` y **sobrescribe ambos al instante** con los valores derivados.
   - En [main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L375-L420), `cpr:addItem` para Mooks sigue escribiendo los campos obsoletos `isInstalled` / `installedIn` en `item.system`, mientras que `cpr:importItem` ([main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L2218-L2318)) no aplica auto-equipar ni auto-instalar en Mooks.
4. **Tiradas de Habilidad, Atributo, Iniciativa e Interface ignoran stats efectivos y modificadores**:
   - [SkillsSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/SkillsSection.tsx#L169-L214) suma `actor.system.stats[statKey].value + level` crudos: ignora penalización de armadura en `REF`/`DEX`/`MOVE`, efectos activos de stats, `derived.skillBonuses`, herida grave/mortal (`-2` / `-4`), `bonuses.allActions` y bonos de Rol.
   - [StatsSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/StatsSection.tsx#L97-L152) y el hook de servidor `preInitiativeRoll` ([main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L2612-L2644)) usan `stats.ref.value` crudo (ignorando penalización de armadura, `bonuses.initiative`, efectos activos, bonos de Rol como Solo *Combat Awareness* y estado mortal `-4`).
   - Para **Black ICE y Demons**, `preInitiativeRoll` tira `1d10 + spd` para Black ICE y nada para Demons; en CPR oficial (`cpr-combat.js`), ninguno tira dados: entran al tope del turno con `mejorIniciativa + 1` (o `30` si no hay nadie).
   - En Netspace, el botón **Tirada Interface** ([CombatSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/CombatSection.tsx#L409)) pasa `"1d10 + Interface"` a `parsePreviewRoll`, que lo evalúa como **`1d10 + 0`** sin leer el rango de Netrunner.
5. **Discrepancias críticas en Daño, Escudos, Munición y Objetivos**:
   - **Escudo (`location: "shield"`) mal modelado**: en [main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L1799-L1859), el escudo se trata como SP de armadura (`penetrated = rawDamage - shieldCurrent` va al HP del actor y el escudo solo pierde `1` punto por ablación). En CPR, el escudo tiene **HP**: absorbe todo el daño recibido restándolo de `shieldHitPoints.value` hasta llegar a `0`.
   - **Crash al aplicar daño a un Black ICE o Demon**: `cpr:applyDamage` ([main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L1862)) accede a `actor.system.derivedStats.hp.value`, que es `undefined` en `cpr-black-ice` y `cpr-demon` (usan `system.stats.rez.value`).
   - **Falta el `+5` de daño directo por Lesión Crítica y `damageCrit` por arma/munición**: sacar 2+ seises marca `criticalInjury: true`, pero no suma los `+5` de daño directo al HP (que en CPR ignoran armadura y no se multiplican ×2 en cabeza), ni respeta `damageCrit` personalizado (p. ej. `Air Pistol` tiene `damageCrit.count: 0` para no causar lesiones críticas).
   - **Override de daño `"modify"` en munición genera fórmulas inválidas**: en [items.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/shared/items.ts#L351-L352), `mode === "modify"` concatena `` `${damage} + ${dmgOverride.value}` `` (ej. `"3d6 + -1d6"` en munición Rubber/ Biotoxin), en vez de sumar/restar la cantidad de `d6` respetando `minimum` como hace Foundry (`cpr-attackable.js:455-484`).
   - **Penetración de armas cuerpo a cuerpo y munición AP ignorada**: `canIgnoreArmor` / `ignoreArmorPercent` (armas melee ignoran 50% SP automáticamente en sus datos de pack), `ignoreBelowSP`, `ammo.system.ablationValue` (AP ablanda `2` SP), `bonuses.universalDamage` y `bonuses.universalDamageReduction` no se conectan a la tirada/aplicación de daño.
   - **Cambio de modo de fuego dentro de `RollDialog`**: si el arma está en `single` (`Handgun`) y en el modal el jugador cambia el select a `autofire`, `baseMod` sigue calculado con `Handgun` en lugar de la skill `Autofire` y solo valida 1 bala al abrir.
6. **Bugs de Inventario, Armas nuevas, Contenedores core y Edición desde `ItemSheet`**:
   - **`defaultWeaponSystem()` impide instalar munición**: en [datamodels.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/shared/datamodels.ts#L825), `installedItems` se crea con `allowedTypes: ["itemUpgrade"]` (falta `"ammo"`), bloqueando `canInstall` / `cpr:installItem` en armas creadas desde cero.
   - **Borrado de contenedores `core: true` y huérfanos**: `cpr:deleteItem` ([main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L454-L473)) permite borrar los 3 contenedores fundacionales base (`Internal`, `External`, `Fashionware`) dejando al personaje sin forma de instalar cyberware de esas categorías, y al borrar un arma/contenedor con ítems instalados no descarga las balas al stack de munición ni limpia los hijos.
   - **Límite de manos fijo en `2`**: `cpr:equipItem` ([main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L574)) ignora `bonuses.hands` (ej. *Artificial Shoulder Mount* con 4 brazos).
   - **Ediciones en `ItemSheet` desincronizan al Actor padre**: editar cualquier propiedad en [ItemSheet.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/items/ItemSheet.tsx#L120-L145) / [ItemMixinFields.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/items/ItemMixinFields.tsx#L96-L111) (incluyendo el select `Equipped`, SP/penalización de armadura, `deathSaveIncrease` o efectos del ítem) hace `api.documents.update` directo sin pasar por `cpr:equipItem` ni disparar `recomputeActorDerived(parentId)`.
   - **`externalData.currentArmor*` incompleto**: en [main.server.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/main.server.ts#L675-L705) y [CharacterSheet.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/CharacterSheet.tsx#L533-L539) se omite `max`, y en `main.server.ts:702` se lee `getEffectiveArmorStats(...).shieldHp` (propiedad inexistente; se llama `shieldMax`/`shieldCurrent`).

---

### 1.3 Bugs de UI y Regresiones en Secciones de Ficha (P2)

- **`EffectsSection` oculta todos los efectos de ítems**: [EffectsSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/EffectsSection.tsx#L25) solo lee `readAllEffectsFromFlags(actor)`; los efectos provenientes de cyberware, drogas, lesiones críticas, ropa o armas no aparecen en la pestaña Efectos.
- **`CyberwareSection` perdió jerarquía y categorías**: [CyberwareSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/CyberwareSection.tsx#L35-L108) aplana todo el cyberware en una sola lista alfabética (sin agrupar por las 9 categorías de `CPR_CYBERWARE_TYPES` ni anidar `Fundacional → Opción → Subopción`), muestra botones de Desinstalar/Eliminar en contenedores `core: true`, y oculta ranuras `used/max` en opciones contenedoras no fundacionales (ej. *Chipware Socket*).
- **Roles desconectados de la cabecera y mal configurados**:
  - Añadir/editar/borrar un `cpr-role` nunca actualiza `actor.system.roleInfo.activeRole` ni `activeNetRole`, por lo que `SheetHeader` muestra permanentemente `"Sin rol"`.
  - [RoleSection.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/character/RoleSection.tsx) no permite editar el `rank` del rol ni de sus sub-habilidades, y muestra botón de tirar incluso cuando `hasRoll === false`.
  - [combat.ts](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/shared/combat.ts#L218) (`computeRoleRoll`) suma `role.system.rank` aunque `addRoleAbilityRank === false` (ej. Medtech *Medicine*), y no soporta `skill: "varying"`.
  - [ItemSettings.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/items/ItemSettings.tsx#L611-L666) (`cpr-role`) no incluye `"--"` en `Stat`, edita `system.multiplier` en vez de `bonusRatio` y no muestra/edita `abilities[]`.
- **`ItemSettings` de `cpr-item-upgrade` no permite editar ningún modificador**: [ItemSettings.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/items/ItemSettings.tsx#L774-L800) solo muestra `Upgrade Target Type` (donde además faltan `cyberware` y `gear`) y `Size`; no hay campos para `modifiers` (`attackmod`, `damage`, `rof`, `magazine`, `slots`, `bodySp`, `headSp`, `shieldHp`, `sdp`, `seats`, `speedCombat`, `secondaryWeapon`).
- **Descripciones HTML crudas en `ItemSheet`**: [ItemSheet.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/items/ItemSheet.tsx#L350-L368) muestra `sys.description.value` dentro de un `<textarea>`, exponiendo etiquetas `<p>`, `<strong>`, `<ul>` y enlaces `@UUID[Compendium.cyberpunk-red-core...]` sin renderizar.

---

## Parte 2 — Qué falta del port (`fvtt-cyberpunk-red-core` → `packages/cpr`)

```mermaid
flowchart TD
  subgraph Portado["Base ya portada (~60%)"]
    A1["20 DocumentTypes + DataModels"]
    A2["Packs Core/Internal JSON + Iconos SVG + CSS/Tema"]
    A3["CharacterSheet + ItemSheet + DV Token HUD + Settings"]
    A4["RPCs base: inventario, munición, mejoras, tirada 1d10, daño básico"]
  end
  subgraph Parcial["Parcial / Con brechas (~25%)"]
    B1["Motor de Active Effects + Bonos de Rol + Situacionales"]
    B2["Combate avanzado: Autofire 2d6×N, Críticos +5/Tablas, Armas secundarias"]
    B3["MookSheet interactiva + Container Shop/Vendor"]
  end
  subgraph Falta["No portado aún (~15%)"]
    C1["Netrunning completo: Acciones Interface, Ejecución de Programas, Spawn Black ICE"]
    C2["Hojas Black ICE / Demon con tiradas + Iniciativa tope"]
    C3["Generador de NET Architecture + Escenas con Tiles WebP/WebM"]
    C4["Lifestyle mensual, Gasto automático de IP, Macros/Tarjetas de ítem, i18n"]
  end
```

### 2.1 Motor de Efectos Activos y Bonos de Rol
- **Conversión de efectos en `convert-packs.mjs`**: traducir `effects[]` de cada YAML (`mode` numérico de Foundry `1..5` → `MULTIPLY`/`ADD`/`DOWNGRADE`/`UPGRADE`/`OVERRIDE`, iconos de estado, flags `situational` y claves `bonuses.<skillSlug>`).
- **Modificadores situacionales en `RollDialog`**: en Foundry (`cpr-modifiers.js` + `cpr-situational-modifiers.hbs`), los efectos y bonos de rol marcados como `isSituational` aparecen como checkboxes activables en el diálogo antes de tirar (`onByDefault`).
- **Bonos pasivos y universales de Rol (`cpr-role.js::getRoleMods`)**: aplicar bonos de habilidades y combate de cada Rol y sub-habilidad (ej. Solo *Combat Awareness*: iniciativa, daño, *Fumble Recovery*, *Precision Attack*; Medtech, Tech *Maker*, Nomad, Lawman, etc.) + diálogo `cpr-select-role-bonuses-prompt`.
- **Reglas de suelo en stats**: ej. *Broken Leg* reduce `MOVE` en `-4` con mínimo `1`.
- **Iconos de estado / efectos en Tokens**: reflejar drogas activas, lesiones críticas y estados de herida en el token.

### 2.2 Combate, Armas y Automatización de Daño
- **Autofire completo**: tirada de daño `2d6 × multiplicador` (hasta `fireModes.autoFire`, modificado por overrides de munición) y tarjeta de *Suppressive Fire*.
- ** Automatización de Lesiones Críticas**:
  - Aplicar `+5` de daño directo (`damageCrit.bonus`) al sacar `damageCrit.count` dados `>= threshold`.
  - Botón para tirar directamente en las RollTables `internal-critical-injury-tables` (Cuerpo / Cabeza), respetando `preventDuplicateCriticalInjuries` (`off` / `warn` / `reroll`) y añadiendo el ítem `cpr-critical-injury` resultante al actor objetivo.
  - Botones de tirada de **Quick Fix** y **Treatment** (First Aid / Paramedic / Surgery contra el DV de la lesión).
- **Armas secundarias por mejora (`modifiers.secondaryWeapon.configured`)**: mejoras como lanzagranadas o escopeta bajo cañón deben listarse como armas utilizables en Combate (`weapons-schema.js`).
- **Daño sin armas / Artes Marciales automático (`unarmedAutomaticCalculation`)**: escalado `1d6` → `4d6` según `BODY` (y mínimo `2d6` en ataque sin armas si tiene un `cyberArm` fundacional instalado) + acción de ataque *Unarmed* siempre disponible.
- **Efectos especiales de arma/munición**: encasquillamiento en pifia (`critFailEffect: "jammed"`), *Fumble Recovery*, munición no letal (*Rubber* deja a 1 HP sin lesión crítica), *Incendiary*, *Biotoxin*, *EMP* (`empable-items.js`), *Expansive*, *Smart*.
- **Tirada de Facedown**: botón `1d10 + COOL + Reputación` en la ficha (el tipo `"facedown"` y el icono ya existen en código, pero ningún botón de la UI lo invoca).
- **Revertir daño (`_reverseDamage`)**: botón en la tarjeta `CprDamageAppliedChatCard` para deshacer por error una aplicación de daño (restaurando HP/REZ y ablación de armadura/escudo).
- **Medición automática de distancia → DV**: calcular automáticamente la distancia en metros entre el token atacante y el token objetivo (`targetedTokenIds`) para resaltar el DV exacto en tiradas a distancia y en waypoints de la regla (`waypoint-label-dv.hbs`).

### 2.3 Netrunning, Black ICE, Demons y NET Architectures
- **Acciones de Interface en Netspace (`cpr-cyberdeck.js::_createInterfaceRoll`)**: botones de tirada para *Scanner*, *Backdoor*, *Cloak*, *Control*, *Eye-Dee*, *Pathfinder*, *Slide*, *Virus* y *Zap* (ataque + daño `1d6`), sumando el rango de `activeNetRole` + bonos de efectos (`bonuses.speed`, `bonuses.backdoor`, `bonuses.cloak`, `bonuses.pathfinder`, `bonuses.perception_net`, etc.).
- **Ejecución de Programas en Cyberdeck (`_createCyberdeckRoll`)**: tiradas de Ataque (`ATK + Interface + 1d10`), Defensa (`DEF + Interface + 1d10`), Daño (`damage.standard` / `damage.blackIce`), reducir REZ y resetear REZ de programas activos.
- **Invocación de Token de Black ICE al hacer Rez (`_rezBlackIceToken` / `_derezBlackIceToken`)**: crear/vincular automáticamente el token del `cpr-black-ice` en la escena junto al Netrunner al hacer Rez de un programa clase Black ICE, y eliminarlo al hacer Derez o desinstalar.
- **Acciones en `BlackIceSheet` y `DemonSheet`**: en [BlackIceSheet.tsx](file:///C:/Users/jair2/Documents/GitHub/Rollforge/packages/cpr/src/ui/actors/BlackIceSheet.tsx#L116) sigue el placeholder `"Combat & Damage rolls coming in Fase 5"`. Faltan botones para tirar `PER`/`SPD`/`ATK`/`DEF`/daño en Black ICE, tirar `Interface`/`Combat Number` en Demons, aplicar/revertir daño a `stats.rez`, e iniciativa automática al tope (`bestInit + 1` / `30`).
- **Generador de NET Architecture (`cpr-netarch.js`)**:
  - Autogenerar pisos y ramificaciones desde `internal-net-rolltables` por dificultad (*Basic*, *Standard*, *Uncommon*, *Advanced*).
  - Generador de escena visual con tiles de nodos/flechas (`src/tiles/netarch/WebP` y `WebM` + plantillas `other/scenes`, aún no copiadas a `packages/cpr/assets`).

### 2.4 Hojas de Mook y Container (Tienda / Botín / Alijo)
- **`MookSheet` jugable en combate**: hoy solo lista nombres que abren `ItemSheet`; faltan tiradas directas de stats, skills, ataque, daño, recarga, ablación de armadura, tirada de muerte, diálogo rápido de skills de Mook (`mook-skill-dialog`) y vista limitada para jugadores (`cpr-mook-sheet-limited.hbs`).
- **`ContainerSheet` (Comercio real y seguridad en servidor)**:
  - Hoy `transferItem` mueve el ítem gratis sin importar si el contenedor es `shop`, `loot`, `stash` o `custom`.
  - Falta lógica de **compra/venta** en servidor: cobrar/pagar Eurobucks registrando en el `wealth` ledger de ambos actores, aplicar `vendor.itemTypes[type].isPurchasing` y `purchasePercentage` al vender a una tienda, clonar sin agotar inventario cuando `infiniteStock === true`, bloqueo por cerradura (`restricted` / `DV`) y validación autoritativa de permisos `playersCreate`/`playersDelete`/`playersModify`/`playersMove`/`playersSell`.

### 2.5 Ficha de Personaje, Compendios Extra, Macros e i18n
- **Lifestyle y pago mensual**: UI en `CharacterSheet` para editar `lifestyle` (`housing`, `lifeStyle`, `traumaTeam`, `fashion`) y botón para pagar el coste mensual descontando del ledger de Eurobucks.
- **Datos biográficos (`information`)**: campos para `alias` (Handle), `description` e `history` (existen en `CprCharacterSystem`, sin inputs en la UI).
- **Subida de nivel con gasto de IP**: opción para descontar automáticamente `improvementPoints` al subir niveles de habilidad (`×1` típica / `×2` difícil) o rangos de Rol.
- **Tarjetas de Ítem en chat y Macros**: enviar ficha resumen de cualquier ítem/arma/cyberware al chat (`cpr-item-roll-card.hbs`) y arrastrar ítems a la `MacroHotbar` para ejecutar ataques/habilidades con un clic.
- **Navegador de Compendios avanzado (`CPRDocumentBrowser`)**: filtrado multicriterio por tipo, precio/categoría, marca, fuente, calidad y ranuras (respetando `ignoredByBrowser`).
- **Packs restantes e Internacionalización**: packs `other/macros` y `other/scenes`; unificación de idioma o sistema i18n (actualmente la UI mezcla español en `CharacterSheet` con inglés en `MookSheet`/`ContainerSheet`/`ItemSheet`/`RollDialog`/packs, mientras Foundry incluye `lang/es.json` y `lang/en.json` completos).
