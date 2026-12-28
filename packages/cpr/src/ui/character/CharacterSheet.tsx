import type { Document } from "@rollforge/protocol";
import { getApi, h, useCallback, useEffect, useMemo, useState } from "../../host";
import { computeAttack, computeRoleRoll, getWeaponDvTable } from "../../shared/combat";
import {
  type CprCharacterSystem,
  type CprCyberwareSystem,
  type CprItemType,
  type CprRoleSystem,
  type CprSkillSystem,
  type CprWeaponSystem,
  type CprArmorSystem,
  type CprCriticalInjurySystem,
  createDefaultItemSystem,
} from "../../shared/datamodels";
import {
  applyDerivedToActorSystem,
  computeDerivedActorData,
  type CprActiveEffect,
  readAllEffectsFromFlags,
} from "../../shared/derived";
import { getRecursiveInstalledIds } from "../../shared/items";
import { type CprFireMode, parsePreviewRoll } from "../../shared/rolls";
import { createActorDropZone } from "../common/actorDrop";
import { ConfirmDialog } from "../dialogs/ConfirmDialog";
import { EffectsEditorModal } from "../dialogs/EffectsEditorModal";
import { InstallCyberwareDialog } from "../dialogs/InstallCyberwareDialog";
import { ItemPickerModal } from "../dialogs/ItemPickerModal";
import { LoadAmmoDialog } from "../dialogs/LoadAmmoDialog";
import { ManageInstalledDialog } from "../dialogs/ManageInstalledDialog";
import { RollDialog } from "../dialogs/RollDialog";
import { CombatSection } from "./CombatSection";
import { CprIcon, type CprIconName } from "./CprIcon";
import { CyberwareSection } from "./CyberwareSection";
import { EffectsSection } from "./EffectsSection";
import { GearSection } from "./GearSection";
import { LedgerModal, type LedgerField } from "./LedgerModal";
import { LifepathSection } from "./LifepathSection";
import { SheetHeader } from "./SheetHeader";
import { SkillsSection } from "./SkillsSection";
import { StatsSection } from "./StatsSection";

type SheetTab = "combat" | "stats" | "skills" | "gear" | "cyberware" | "lifepath" | "effects";

const SHEET_TABS: Array<{ id: SheetTab; label: string; icon: CprIconName }> = [
  { id: "combat", label: "Combate", icon: "crosshair" },
  { id: "stats", label: "Ficha", icon: "bolt" },
  { id: "skills", label: "Habilidades", icon: "diamond" },
  { id: "gear", label: "Inventario", icon: "equip" },
  { id: "cyberware", label: "Cyberware", icon: "wrench" },
  { id: "lifepath", label: "Bio", icon: "note" },
  { id: "effects", label: "Efectos", icon: "eye" },
];

const ITEM_DEFAULT_NAMES: Partial<Record<CprItemType, string>> = {
  "cpr-weapon": "Nueva arma",
  "cpr-armor": "Nueva armadura",
  "cpr-ammo": "Nueva municiÃ³n",
  "cpr-cyberware": "Nuevo cyberware",
  "cpr-cyberdeck": "Nuevo cyberdeck",
  "cpr-program": "Nuevo programa",
  "cpr-skill": "Habilidad personalizada",
  "cpr-role": "Nuevo rol",
  "cpr-critical-injury": "LesiÃ³n crÃ­tica",
  "cpr-drug": "Nueva droga",
  "cpr-gear": "Nuevo equipo",
  "cpr-clothing": "Nueva ropa",
  "cpr-item-upgrade": "Nueva mejora",
  "cpr-vehicle": "Nuevo vehÃ­culo",
  "cpr-netarch": "Nueva arquitectura NET",
};

const ITEM_TYPE_LABELS: Partial<Record<CprItemType, string>> = {
  "cpr-weapon": "Armas",
  "cpr-armor": "Armaduras",
  "cpr-ammo": "MuniciÃ³n",
  "cpr-cyberware": "Cyberware",
  "cpr-cyberdeck": "Cyberdecks",
  "cpr-program": "Programas",
  "cpr-skill": "Habilidades",
  "cpr-role": "Roles",
  "cpr-critical-injury": "Lesiones crÃ­ticas",
  "cpr-drug": "Drogas",
  "cpr-gear": "Equipo",
  "cpr-clothing": "Ropa",
  "cpr-item-upgrade": "Mejoras",
  "cpr-vehicle": "VehÃ­culos",
  "cpr-netarch": "Arquitecturas NET",
};

interface StatusBanner {
  kind: "error" | "info" | "success";
  text: string;
}

export function CharacterSheet({ documentId }: { documentId: string }) {
  const api = getApi();
  const [actor, setActor] = useState<Document<CprCharacterSystem> | null>(() =>
    api.documents.get<Document<CprCharacterSystem>>(documentId),
  );
  const [children, setChildren] = useState<readonly Document[]>(() =>
    api.documents.listChildren(documentId),
  );
  const [activeTab, setActiveTab] = useState<SheetTab>("combat");
  const [filterText, setFilterText] = useState("");
  const [banner, setBanner] = useState<StatusBanner | null>(null);

  const showBanner = useCallback((kind: StatusBanner["kind"], text: string) => {
    setBanner({ kind, text });
  }, []);

  const refreshChildren = useCallback(async () => {
    try {
      const list = await api.documents.fetchChildren(documentId);
      setChildren(list);
    } catch {
      setChildren(api.documents.listChildren(documentId));
    }
  }, [api, documentId]);

  const syncActorFromCache = useCallback(() => {
    const fresh = api.documents.get<Document<CprCharacterSystem>>(documentId);
    if (fresh) setActor(fresh);
  }, [api, documentId]);

  // Subscribe to actor updates
  useEffect(() => {
    syncActorFromCache();
    const unsub = api.documents.subscribe<Document<CprCharacterSystem>>(documentId, (doc) => {
      setActor(doc);
    });
    void refreshChildren();
    return unsub;
  }, [api, documentId, refreshChildren, syncActorFromCache]);

  // Subscribe to EVERY child item so external edits (ItemSheet, RollDialog, LoadAmmoDialog, socket) update live
  const childIdsKey = useMemo(
    () => children.map((c) => c.id).sort().join("|"),
    [children],
  );

  useEffect(() => {
    if (!childIdsKey) return;
    const ids = childIdsKey.split("|");
    const unsubs = ids.map((id) =>
      api.documents.subscribe(id, (updatedDoc) => {
        setChildren((prev) => {
          const idx = prev.findIndex((item) => item.id === id);
          if (idx === -1) return prev;
          if (prev[idx]?._rev === updatedDoc._rev) return prev;
          const next = prev.slice();
          next[idx] = updatedDoc;
          return next;
        });
      }),
    );
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [api, childIdsKey]);

  const itemsByType = useMemo(() => {
    const grouped: Record<string, Document[]> = {};
    for (const item of children) {
      const arr = grouped[item.type] ?? [];
      arr.push(item);
      grouped[item.type] = arr;
    }
    return grouped;
  }, [children]);

  const handleUpdateActor = useCallback(
    async (
      patch: Partial<Document<CprCharacterSystem>>,
      recalculateDerived = true,
    ) => {
      if (!actor) return;
      setBanner(null);
      try {
        const nextPatch: Partial<Document<CprCharacterSystem>> = { ...patch };
        if (recalculateDerived) {
          const baseSystem = (patch.system ?? actor.system) as CprCharacterSystem;
          const computed = computeDerivedActorData(
            { ...actor, system: baseSystem },
            children,
          );
          nextPatch.system = applyDerivedToActorSystem(
            baseSystem,
            computed,
          ) as CprCharacterSystem;
        }
        const updated = await api.documents.update<Document<CprCharacterSystem>>(
          actor.id,
          nextPatch,
        );
        setActor(updated);
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al actualizar personaje");
      }
    },
    [actor, api, children, showBanner],
  );

  const handleUpdateItem = useCallback(
    async (itemId: string, systemPatch: Record<string, unknown>) => {
      const item = children.find((c) => c.id === itemId);
      if (!item) return;
      setBanner(null);
      try {
        const updated = await api.documents.update(itemId, {
          system: {
            ...(item.system as Record<string, unknown>),
            ...systemPatch,
          },
        });
        setChildren((prev) => prev.map((c) => (c.id === itemId ? updated : c)));
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al actualizar Ã­tem");
      }
    },
    [api, children, showBanner],
  );

  const handleCreateItem = useCallback(
    async (
      type: CprItemType,
      name?: string,
      systemPatch?: Record<string, unknown>,
    ) => {
      setBanner(null);
      const itemName = name ?? ITEM_DEFAULT_NAMES[type] ?? `Nuevo ${type}`;
      const baseSystem = createDefaultItemSystem(type) as unknown as Record<string, unknown>;
      const system = systemPatch ? { ...baseSystem, ...systemPatch } : baseSystem;
      try {
        if (api.rpc) {
          await api.rpc.call("cpr:addItem", {
            actorId: documentId,
            type,
            name: itemName,
            system,
          });
        } else {
          const suffix = Math.random().toString(36).slice(2, 10);
          await api.documents.create({
            id: `${type}-${suffix}`,
            type,
            name: itemName,
            parentId: documentId,
            system,
          });
        }
        await refreshChildren();
        syncActorFromCache();
        showBanner("success", `Creado: ${itemName}`);
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al crear Ã­tem");
      }
    },
    [api, documentId, refreshChildren, showBanner, syncActorFromCache],
  );

  const openItemPicker = useCallback(
    (
      type: CprItemType,
      defaultName?: string,
      systemPatch?: Record<string, unknown>,
    ) => {
      if (!api.ui.openModal) {
        void handleCreateItem(type, defaultName, systemPatch);
        return;
      }
      const label = ITEM_TYPE_LABELS[type] ?? type;
      api.ui.openModal({
        id: `cpr-picker-${documentId}-${type}`,
        title: `AÃ±adir: ${label}`,
        component: ItemPickerModal,
        initialWidth: 560,
        props: {
          actorId: documentId,
          type,
          label,
          onImported: async (name: string, amount?: number, stacked?: boolean) => {
            await refreshChildren();
            syncActorFromCache();
            if (amount !== undefined && amount > 0) {
              showBanner(
                "success",
                stacked ? `Sumado: +${amount}Ã— ${name}` : `AÃ±adido: ${amount}Ã— ${name}`,
              );
            } else {
              showBanner("success", `AÃ±adido: ${name}`);
            }
          },
          onCreateBlank: async (customName?: string, amount?: number) => {
            const patch =
              amount !== undefined && amount > 0
                ? { ...(systemPatch ?? {}), amount }
                : systemPatch;
            await handleCreateItem(type, customName ?? defaultName, patch);
          },
        },
      });
    },
    [api.ui, documentId, handleCreateItem, refreshChildren, showBanner, syncActorFromCache],
  );

  const runDeleteItem = useCallback(
    async (itemId: string) => {
      setBanner(null);
      try {
        if (api.rpc) {
          await api.rpc.call("cpr:deleteItem", { actorId: documentId, itemId });
        } else {
          await api.documents.delete(itemId);
        }
        await refreshChildren();
        syncActorFromCache();
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al eliminar Ã­tem");
      }
    },
    [api, documentId, refreshChildren, showBanner, syncActorFromCache],
  );

  const handleDeleteItem = useCallback(
    async (itemId: string) => {
      const target = children.find((c) => c.id === itemId);
      const nestedCount = target
        ? getRecursiveInstalledIds(itemId, actor ? [actor, ...children] : children).length
        : 0;
      if (nestedCount > 0 && api.ui.openModal) {
        api.ui.openModal({
          id: `cpr-confirm-delete-${itemId}`,
          title: `Eliminar ${target?.name ?? "Ã­tem"}`,
          component: ConfirmDialog,
          initialWidth: 360,
          props: {
            title: `Eliminar ${target?.name ?? "Ã­tem"}`,
            message: `${target?.name ?? "Este Ã­tem"} tiene ${nestedCount} Ã­tem(s) instalado(s). Si lo eliminas tambiÃ©n se desinstalarÃ¡n. Â¿Continuar?`,
            confirmLabel: "Eliminar",
            onConfirm: () => runDeleteItem(itemId),
          },
        });
        return;
      }
      await runDeleteItem(itemId);
    },
    [actor, api.ui, children, runDeleteItem],
  );

  const handleEquipItem = useCallback(
    async (itemId: string, equipped: "owned" | "carried" | "equipped") => {
      setBanner(null);
      try {
        if (api.rpc) {
          await api.rpc.call("cpr:equipItem", {
            actorId: documentId,
            itemId,
            equipped,
          });
        } else {
          await handleUpdateItem(itemId, { equipped });
        }
        await refreshChildren();
        syncActorFromCache();
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al equipar Ã­tem");
      }
    },
    [api, documentId, handleUpdateItem, refreshChildren, showBanner, syncActorFromCache],
  );

  const runInstallCyberware = useCallback(
    async (
      itemId: string,
      targetId?: string,
      humanityLossType?: "roll" | "static" | "none",
    ) => {
      if (!api.rpc) return;
      setBanner(null);
      try {
        await api.rpc.call("cpr:installCyberware", {
          actorId: documentId,
          itemId,
          ...(targetId ? { targetId } : {}),
          ...(humanityLossType ? { humanityLossType } : {}),
        });
        await refreshChildren();
        syncActorFromCache();
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al instalar cyberware");
        throw err;
      }
    },
    [api, documentId, refreshChildren, showBanner, syncActorFromCache],
  );

  const handleInstallCyberware = useCallback(
    async (itemId: string, targetId?: string) => {
      const item = children.find((c) => c.id === itemId) as
        | Document<CprCyberwareSystem>
        | undefined;
      if (!targetId && actor && item && item.type === "cpr-cyberware" && api.ui.openModal) {
        api.ui.openModal({
          id: `cpr-install-cw-${itemId}`,
          title: `Instalar Cyberware: ${item.name}`,
          component: InstallCyberwareDialog,
          initialWidth: 380,
          props: {
            actor,
            item,
            allItems: children,
            onInstall: runInstallCyberware,
          },
        });
        return;
      }
      await runInstallCyberware(itemId, targetId);
    },
    [actor, api.ui, children, runInstallCyberware],
  );

  const runUninstallCyberware = useCallback(
    async (itemId: string) => {
      if (!api.rpc) return;
      setBanner(null);
      try {
        await api.rpc.call("cpr:uninstallCyberware", {
          actorId: documentId,
          itemId,
        });
        await refreshChildren();
        syncActorFromCache();
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al desinstalar cyberware");
        throw err;
      }
    },
    [api, documentId, refreshChildren, showBanner, syncActorFromCache],
  );

  const handleUninstallCyberware = useCallback(
    async (itemId: string) => {
      const item = children.find((c) => c.id === itemId);
      const nestedCount = item
        ? getRecursiveInstalledIds(itemId, actor ? [actor, ...children] : children).length
        : 0;
      if (item && api.ui.openModal) {
        const msg =
          nestedCount > 0
            ? `Â¿Desinstalar ${item.name}? TambiÃ©n se desinstalarÃ¡n ${nestedCount} opciÃ³n(es) anidadas.`
            : `Â¿Desinstalar ${item.name}?`;
        api.ui.openModal({
          id: `cpr-uninstall-cw-${itemId}`,
          title: `Desinstalar ${item.name}`,
          component: ConfirmDialog,
          initialWidth: 360,
          props: {
            title: `Desinstalar ${item.name}`,
            message: msg,
            confirmLabel: "Desinstalar",
            onConfirm: () => runUninstallCyberware(itemId),
          },
        });
        return;
      }
      await runUninstallCyberware(itemId);
    },
    [actor, api.ui, children, runUninstallCyberware],
  );

  const handleSetActiveArmor = useCallback(
    async (location: "head" | "body" | "shield", armorId: string) => {
      if (!actor) return;
      const item = children.find((c) => c.id === armorId);
      if (!item) return;
      const sys = item.system as {
        headLocation?: { sp?: number; ablation?: number };
        bodyLocation?: { sp?: number; ablation?: number };
        shieldHitPoints?: { value?: number; max?: number };
      };
      const ext = { ...actor.system.externalData };
      if (location === "head") {
        const sp = Math.max(0, (sys.headLocation?.sp ?? 0) - (sys.headLocation?.ablation ?? 0));
        ext.currentArmorHead = { id: armorId, value: sp };
      } else if (location === "body") {
        const sp = Math.max(0, (sys.bodyLocation?.sp ?? 0) - (sys.bodyLocation?.ablation ?? 0));
        ext.currentArmorBody = { id: armorId, value: sp };
      } else {
        ext.currentArmorShield = { id: armorId, value: sys.shieldHitPoints?.value ?? 0 };
      }
      await handleUpdateActor({ system: { ...actor.system, externalData: ext } }, true);
    },
    [actor, children, handleUpdateActor],
  );

  const handleAblateArmor = useCallback(
    async (location: "head" | "body" | "shield", delta = 1) => {
      if (!actor || !api.rpc) return;
      setBanner(null);
      try {
        await api.rpc.call("cpr:ablateArmor", {
          actorId: actor.id,
          location,
          delta,
        });
        await refreshChildren();
        syncActorFromCache();
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al actualizar armadura");
      }
    },
    [actor, api, refreshChildren, showBanner, syncActorFromCache],
  );

  const handleRepairArmor = useCallback(
    async (itemId: string) => {
      if (!actor || !api.rpc) return;
      setBanner(null);
      try {
        await api.rpc.call("cpr:repairArmor", {
          actorId: actor.id,
          itemId,
        });
        await refreshChildren();
        syncActorFromCache();
        showBanner("success", "Armadura reparada al mÃ¡ximo.");
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al reparar armadura");
      }
    },
    [actor, api, refreshChildren, showBanner, syncActorFromCache],
  );

  const handleManageInstalled = useCallback(
    (targetId: string) => {
      if (!actor) return;
      const target = children.find((c) => c.id === targetId);
      api.ui.openModal({
        id: `cpr-manage-installed-${targetId}`,
        title: `Gestionar instalados: ${target?.name ?? "Ãtem"}`,
        component: ManageInstalledDialog,
        initialWidth: 460,
        props: {
          actorId: actor.id,
          targetId,
          onChanged: async () => {
            await refreshChildren();
            syncActorFromCache();
          },
        },
      });
    },
    [actor, api, children, refreshChildren, syncActorFromCache],
  );

  const handleLoadAmmo = useCallback(
    (weaponId: string) => {
      if (!actor) return;
      const weapon = children.find((c) => c.id === weaponId);
      api.ui.openModal({
        id: `cpr-load-ammo-${weaponId}`,
        title: `MuniciÃ³n: ${weapon?.name ?? "Arma"}`,
        component: LoadAmmoDialog,
        initialWidth: 440,
        props: {
          actorId: actor.id,
          weaponId,
          onChanged: async () => {
            await refreshChildren();
            syncActorFromCache();
          },
        },
      });
    },
    [actor, api, children, refreshChildren, syncActorFromCache],
  );

  const handleReloadWeapon = useCallback(
    async (weaponId: string) => {
      if (!actor || !api.rpc) return;
      const weapon = children.find((c) => c.id === weaponId);
      setBanner(null);
      try {
        const res = (await api.rpc.call("cpr:reloadWeapon", {
          actorId: actor.id,
          weaponId,
        })) as { loaded?: number; magazineValue?: number; magazineMax?: number };
        await refreshChildren();
        syncActorFromCache();

        const loaded = res?.loaded ?? 0;
        const magVal = res?.magazineValue ?? 0;
        const magMax = res?.magazineMax ?? 0;
        if (loaded > 0) {
          const msg = `${weapon?.name ?? "Arma"}: +${loaded} bala(s) (${magVal}/${magMax}).`;
          showBanner("success", msg);
          api.ui.notify(msg);
        } else if (magMax > 0 && magVal >= magMax) {
          showBanner("info", `${weapon?.name ?? "Arma"} ya tiene el cargador lleno (${magVal}/${magMax}).`);
        } else {
          const msg = `No queda municiÃ³n en reserva para ${weapon?.name ?? "esta arma"}.`;
          showBanner("error", msg);
          api.ui.notify(msg);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (msg.toLowerCase().includes("no ammo loaded")) {
          showBanner("info", `Selecciona un tipo de municiÃ³n para ${weapon?.name ?? "el arma"}.`);
          handleLoadAmmo(weaponId);
        } else {
          showBanner("error", msg || "No se pudo recargar el arma.");
        }
      }
    },
    [actor, api, children, handleLoadAmmo, refreshChildren, showBanner, syncActorFromCache],
  );

  const handleRezProgram = useCallback(
    async (programId: string, rezzed: boolean) => {
      if (!actor || !api.rpc) return;
      setBanner(null);
      try {
        await api.rpc.call("cpr:rezProgram", {
          actorId: actor.id,
          programId,
          rezzed,
        });
        await refreshChildren();
        syncActorFromCache();
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al actualizar programa");
      }
    },
    [actor, api, refreshChildren, showBanner, syncActorFromCache],
  );

  const writeActorEffects = useCallback(
    async (nextEffects: CprActiveEffect[]) => {
      if (!actor) return;
      const prevCpr = (actor.flags?.cpr as Record<string, unknown> | undefined) ?? {};
      await handleUpdateActor(
        {
          flags: {
            ...(actor.flags ?? {}),
            cpr: { ...prevCpr, effects: nextEffects },
          },
        },
        true,
      );
    },
    [actor, handleUpdateActor],
  );

  const handleToggleActorEffect = useCallback(
    async (effectId: string) => {
      if (!actor) return;
      const next = readAllEffectsFromFlags(actor).map((eff) =>
        eff.id === effectId ? { ...eff, disabled: !eff.disabled } : eff,
      );
      await writeActorEffects(next);
    },
    [actor, writeActorEffects],
  );

  const handleDeleteActorEffect = useCallback(
    async (effectId: string) => {
      if (!actor) return;
      const next = readAllEffectsFromFlags(actor).filter((eff) => eff.id !== effectId);
      await writeActorEffects(next);
    },
    [actor, writeActorEffects],
  );

  const handleCopyActorEffect = useCallback(
    async (effectId: string) => {
      if (!actor) return;
      const current = readAllEffectsFromFlags(actor);
      const source = current.find((eff) => eff.id === effectId);
      if (!source) return;
      const copy: CprActiveEffect = {
        ...source,
        id: `eff-${Math.random().toString(36).slice(2, 10)}`,
        name: `${source.name} (Copia)`,
        changes: source.changes.map((c) => ({ ...c })),
      };
      await writeActorEffects([...current, copy]);
    },
    [actor, writeActorEffects],
  );

  const handleEditActorEffect = useCallback(
    (effect: CprActiveEffect) => {
      if (!actor || !api.ui.openModal) return;
      api.ui.openModal({
        id: `cpr-effect-edit-${actor.id}-${effect.id}`,
        title: `Editar efecto â€” ${effect.name}`,
        component: EffectsEditorModal,
        initialWidth: 520,
        props: {
          effect,
          onSave: async (updated: CprActiveEffect) => {
            const next = readAllEffectsFromFlags(actor).map((eff) =>
              eff.id === updated.id ? updated : eff,
            );
            await writeActorEffects(next);
          },
        },
      });
    },
    [actor, api, writeActorEffects],
  );

  const handleCreateActorEffect = useCallback(async () => {
    if (!actor) return;
    if (api.ui.openModal) {
      api.ui.openModal({
        id: `cpr-effect-new-${actor.id}`,
        title: `Nuevo efecto â€” ${actor.name}`,
        component: EffectsEditorModal,
        initialWidth: 520,
        props: {
          onSave: async (created: CprActiveEffect) => {
            const next = [...readAllEffectsFromFlags(actor), created];
            await writeActorEffects(next);
          },
        },
      });
      return;
    }
    const newEffect: CprActiveEffect = {
      id: `eff-${Math.random().toString(36).slice(2, 10)}`,
      name: "Nuevo efecto",
      disabled: false,
      changes: [],
    };
    await writeActorEffects([...readAllEffectsFromFlags(actor), newEffect]);
  }, [actor, api, writeActorEffects]);

  const handleOpenLedger = useCallback(
    (field: LedgerField) => {
      if (!actor) return;
      api.ui.openModal({
        id: `cpr-ledger-${actor.id}-${field}`,
        title: `${actor.name} â€” Historial`,
        component: LedgerModal,
        initialWidth: 460,
        props: {
          actorId: actor.id,
          actorName: actor.name,
          field,
          initialLedger: actor.system[field],
          onUpdated: () => syncActorFromCache(),
        },
      });
    },
    [actor, api, syncActorFromCache],
  );

  const handleRollPreview = useCallback(
    (title: string, formula: string) => {
      if (!actor) return;
      const parsed = parsePreviewRoll(title, formula);
      const deathSaveTarget =
        parsed.rollKind === "deathSave" && parsed.targetNumber === undefined
          ? computeDerivedActorData(actor, children).effectiveStats.body
          : parsed.targetNumber;
      api.ui.openModal({
        id: `cpr-roll-${actor.id}-${Date.now().toString(36)}`,
        title: `Tirada: ${title}`,
        component: RollDialog,
        initialWidth: 380,
        props: {
          actorId: actor.id,
          actorName: actor.name,
          title,
          kind: parsed.rollKind,
          baseMod: parsed.baseMod,
          maxLuck: actor.system.stats?.luck?.value ?? 0,
          ...(parsed.damageFormula ? { formula: parsed.damageFormula } : {}),
          ...(deathSaveTarget !== undefined ? { targetNumber: deathSaveTarget } : {}),
          onRolled: () => {
            syncActorFromCache();
            void refreshChildren();
          },
        },
      });
    },
    [actor, api, children, refreshChildren, syncActorFromCache],
  );

  const handleAttackRoll = useCallback(
    (weapon: Document) => {
      if (!actor) return;
      const computed = computeAttack(actor, weapon, children);
      if (computed.hasMagazine && computed.magazineValue < computed.ammoCost) {
        const msg = `Sin municiÃ³n suficiente en ${weapon.name} (necesita ${computed.ammoCost}, tiene ${computed.magazineValue}).`;
        showBanner("error", msg);
        api.ui.notify(msg);
        return;
      }
      setBanner(null);
      api.ui.openModal({
        id: `cpr-roll-${actor.id}-${Date.now().toString(36)}`,
        title: `Ataque: ${weapon.name}`,
        component: RollDialog,
        initialWidth: 380,
        props: {
          actorId: actor.id,
          actorName: actor.name,
          title: `Ataque: ${weapon.name}`,
          kind: "attack",
          baseMod: computed.baseMod,
          maxLuck: actor.system.stats?.luck?.value ?? 0,
          weaponId: weapon.id,
          weaponDamage: computed.damageFormula,
          initialFireMode: computed.fireMode,
          allowedFireModes: computed.allowedFireModes,
          onRolled: () => {
            syncActorFromCache();
            void refreshChildren();
          },
        },
      });
    },
    [actor, api, children, refreshChildren, showBanner, syncActorFromCache],
  );

  const handleDamageRoll = useCallback(
    (weapon: Document) => {
      if (!actor) return;
      const computed = computeAttack(actor, weapon, children);
      api.ui.openModal({
        id: `cpr-roll-${actor.id}-${Date.now().toString(36)}`,
        title: `Daño: ${weapon.name}`,
        component: RollDialog,
        initialWidth: 380,
        props: {
          actorId: actor.id,
          actorName: actor.name,
          title: `Daño: ${weapon.name}`,
          kind: "damage",
          baseMod: 0,
          maxLuck: 0,
          formula: computed.damageFormula,
          onRolled: () => syncActorFromCache(),
        },
      });
    },
    [actor, api, children, syncActorFromCache],
  );

  const handleRoleRoll = useCallback(
    (role: Document<CprRoleSystem>, abilityIndex: number | null) => {
      if (!actor) return;
      const computed = computeRoleRoll(actor, role, abilityIndex, children);
      api.ui.openModal({
        id: `cpr-roll-${actor.id}-${Date.now().toString(36)}`,
        title: `Tirada: ${computed.title}`,
        component: RollDialog,
        initialWidth: 380,
        props: {
          actorId: actor.id,
          actorName: actor.name,
          title: computed.title,
          kind: "role",
          baseMod: computed.baseMod,
          maxLuck: actor.system.stats?.luck?.value ?? 0,
          onRolled: () => syncActorFromCache(),
        },
      });
    },
    [actor, api, children, syncActorFromCache],
  );

  const handleSetFireMode = useCallback(
    async (weaponId: string, mode: CprFireMode) => {
      if (!actor) return;
      try {
        setBanner(null);
        if (api.rpc) {
          await api.rpc.call("cpr:setFireMode", { actorId: actor.id, weaponId, mode });
        } else {
          const prevFlags = actor.flags ?? {};
          const prevCpr = (prevFlags["cpr"] ?? {}) as Record<string, unknown>;
          const prevModes = (prevCpr["fireModes"] ?? {}) as Record<string, unknown>;
          await api.documents.update(actor.id, {
            flags: {
              ...prevFlags,
              cpr: { ...prevCpr, fireModes: { ...prevModes, [weaponId]: mode } },
            },
          });
        }
        syncActorFromCache();
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al cambiar modo de fuego");
      }
    },
    [actor, api, showBanner, syncActorFromCache],
  );

  const handleSetWeaponDvTable = useCallback(
    async (weapon: Document, mode: CprFireMode) => {
      if (!actor || !api.rpc) return;
      const dvTable = getWeaponDvTable(weapon, mode);
      if (!dvTable) {
        api.ui.notify(`${weapon.name} no tiene tabla DV configurada.`);
        return;
      }
      const sceneId = api.context.sceneId;
      if (!sceneId) {
        api.ui.notify("Abre una escena para asignar una tabla DV.");
        return;
      }
      const selectedIds = api.scene.selectedTokenIds?.() ?? [];
      const fallbackToken = api.scene.tokens().find((t) => t.actorId === actor.id);
      const tokenId = selectedIds[0] ?? fallbackToken?.id;
      if (!tokenId) {
        api.ui.notify("Selecciona primero un token en la escena.");
        return;
      }
      try {
        setBanner(null);
        await api.rpc.call("cpr:setTokenDvTable", { sceneId, tokenId, dvTable });
        api.ui.notify(`Tabla DV: ${dvTable}`);
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al asignar tabla DV");
      }
    },
    [actor, api, showBanner],
  );

  const handleSnortDrug = useCallback(
    async (item: Document) => {
      if (!actor || !api.rpc) return;
      try {
        setBanner(null);
        await api.rpc.call("cpr:snortDrug", { actorId: actor.id, itemId: item.id });
        await refreshChildren();
        showBanner("success", `Consumida: ${item.name}`);
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al consumir droga");
      }
    },
    [actor, api, refreshChildren, showBanner],
  );

  const handleSplitItem = useCallback(
    async (item: Document) => {
      if (!actor || !api.rpc) return;
      const currentAmount = Number((item.system as { amount?: number }).amount ?? 1);
      if (currentAmount <= 1) return;
      const splitAmount = Math.floor(currentAmount / 2);
      try {
        setBanner(null);
        await api.rpc.call("cpr:splitItem", {
          actorId: actor.id,
          itemId: item.id,
          amount: splitAmount,
        });
        await refreshChildren();
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : "Error al dividir Ã­tem");
      }
    },
    [actor, api, refreshChildren, showBanner],
  );

  const handleToggleFavorite = useCallback(
    async (item: Document) => {
      const current = Boolean((item.system as { favorite?: boolean }).favorite);
      await handleUpdateItem(item.id, { favorite: !current });
    },
    [handleUpdateItem],
  );

  const handleRecalcHp = useCallback(() => {
    if (!actor) return;
    const derived = computeDerivedActorData(actor, children);
    const nextHp = {
      ...actor.system.derivedStats.hp,
      max: derived.maxHp,
      value: Math.min(actor.system.derivedStats.hp.value, derived.maxHp),
    };
    void handleUpdateActor(
      {
        system: {
          ...actor.system,
          derivedStats: { ...actor.system.derivedStats, hp: nextHp },
        },
      },
      true,
    );
  }, [actor, children, handleUpdateActor]);

  const handleRecalcHumanity = useCallback(() => {
    if (!actor) return;
    const derived = computeDerivedActorData(actor, children);
    const nextHum = {
      ...actor.system.derivedStats.humanity,
      max: derived.humanity.max,
      value: Math.min(actor.system.derivedStats.humanity.value, derived.humanity.max),
    };
    void handleUpdateActor(
      {
        system: {
          ...actor.system,
          derivedStats: { ...actor.system.derivedStats, humanity: nextHum },
        },
      },
      true,
    );
  }, [actor, children, handleUpdateActor]);

  const dropZone = useMemo(
    () =>
      createActorDropZone(
        api,
        documentId,
        async () => {
          await refreshChildren();
          syncActorFromCache();
        },
        (msg) => showBanner("error", msg),
      ),
    [api, documentId, refreshChildren, showBanner, syncActorFromCache],
  );

  const derived = useMemo(
    () => (actor ? computeDerivedActorData(actor, children) : null),
    [actor, children],
  );

  const selectTab = (next: SheetTab) => {
    setActiveTab(next);
    setBanner(null);
  };

  if (!actor || !derived) {
    return (
      <div class="cpr-m3 cpr-m3-loading">
        <span>Cargando personajeâ€¦</span>
      </div>
    );
  }

  const weapons = (itemsByType["cpr-weapon"] ?? []) as readonly Document<CprWeaponSystem>[];
  const armors = (itemsByType["cpr-armor"] ?? []) as readonly Document<CprArmorSystem>[];
  const injuries = (itemsByType["cpr-critical-injury"] ?? []) as readonly Document<CprCriticalInjurySystem>[];
  const cyberdecks = itemsByType["cpr-cyberdeck"] ?? [];
  const programs = itemsByType["cpr-program"] ?? [];
  const skills = (itemsByType["cpr-skill"] ?? []) as readonly Document<CprSkillSystem>[];
  const cyberware = (itemsByType["cpr-cyberware"] ?? []) as readonly Document<CprCyberwareSystem>[];
  const roles = (itemsByType["cpr-role"] ?? []) as readonly Document<CprRoleSystem>[];

  return (
    <div class="cpr-m3" {...dropZone}>
      <SheetHeader
        api={api}
        actor={actor}
        derived={derived}
        onUpdateActor={handleUpdateActor}
        onOpenLedger={handleOpenLedger}
        onAblateArmor={handleAblateArmor}
        onRecalcHp={handleRecalcHp}
        onRecalcHumanity={handleRecalcHumanity}
      />

      <nav class="cpr-m3-nav" aria-label="Secciones de la hoja">
        {SHEET_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            class={activeTab === t.id ? "cpr-m3-tab is-active" : "cpr-m3-tab"}
            aria-current={activeTab === t.id ? "page" : undefined}
            onClick={() => selectTab(t.id)}
          >
            <CprIcon name={t.icon} size={14} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      {banner ? (
        <div
          class={`cpr-m3-banner cpr-m3-banner--${banner.kind}`}
          role={banner.kind === "error" ? "alert" : "status"}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
            aria-label="Cerrar aviso"
            onClick={() => setBanner(null)}
          >
            <CprIcon name="xmark" size={13} />
          </button>
        </div>
      ) : null}

      <main class="cpr-m3-main">
        {activeTab === "combat" ? (
          <CombatSection
            actor={actor}
            derived={derived}
            allItems={children}
            weapons={weapons}
            armors={armors}
            criticalInjuries={injuries}
            cyberdecks={cyberdecks}
            programs={programs}
            onUpdateActor={handleUpdateActor}
            onCreateInjury={async () => openItemPicker("cpr-critical-injury", "LesiÃ³n crÃ­tica")}
            onDeleteItem={handleDeleteItem}
            onUpdateItem={handleUpdateItem}
            onSetActiveArmor={handleSetActiveArmor}
            onAblateArmor={handleAblateArmor}
            onRepairArmor={handleRepairArmor}
            onLoadAmmo={handleLoadAmmo}
            onReloadWeapon={handleReloadWeapon}
            onRezProgram={handleRezProgram}
            onOpenItem={(id) => api.ui.openDocument(id)}
            onRollPreview={handleRollPreview}
            onAttackRoll={handleAttackRoll}
            onDamageRoll={handleDamageRoll}
            onSetFireMode={handleSetFireMode}
            onSetWeaponDvTable={handleSetWeaponDvTable}
            onToggleFavorite={handleToggleFavorite}
          />
        ) : null}

        {activeTab === "stats" ? (
          <StatsSection
            actor={actor}
            derived={derived}
            roles={roles}
            onUpdateActor={handleUpdateActor}
            onOpenLedger={handleOpenLedger}
            onRollPreview={handleRollPreview}
            onCreateRole={async () => openItemPicker("cpr-role", "Nuevo rol")}
            onDeleteItem={handleDeleteItem}
            onOpenItem={(id) => api.ui.openDocument(id)}
            onRoleRoll={handleRoleRoll}
          />
        ) : null}

        {activeTab === "skills" ? (
          <SkillsSection
            actor={actor}
            derived={derived}
            skills={skills}
            filterText={filterText}
            onFilterChange={setFilterText}
            onUpdateItem={handleUpdateItem}
            onDeleteItem={handleDeleteItem}
            onCreateSkill={async (category) =>
              openItemPicker("cpr-skill", "Habilidad personalizada", {
                category,
                core: false,
                stat: "int",
                level: 0,
              })
            }
            onOpenItem={(id) => api.ui.openDocument(id)}
            onRollPreview={handleRollPreview}
          />
        ) : null}

        {activeTab === "gear" ? (
          <GearSection
            itemsByType={itemsByType}
            filterText={filterText}
            onFilterChange={setFilterText}
            onCreateItem={async (type) => openItemPicker(type)}
            onUpdateItem={handleUpdateItem}
            onDeleteItem={handleDeleteItem}
            onEquipItem={handleEquipItem}
            onManageInstalled={handleManageInstalled}
            onSnortDrug={handleSnortDrug}
            onSplitItem={handleSplitItem}
            onToggleFavorite={handleToggleFavorite}
            onOpenItem={(id) => api.ui.openDocument(id)}
          />
        ) : null}

        {activeTab === "cyberware" ? (
          <CyberwareSection
            actor={actor}
            derived={derived}
            allItems={children}
            cyberware={cyberware}
            onCreateCyberware={async () => openItemPicker("cpr-cyberware", "Nuevo cyberware")}
            onDeleteItem={handleDeleteItem}
            onInstallCyberware={(id) => handleInstallCyberware(id)}
            onUninstallCyberware={(id) => handleUninstallCyberware(id)}
            onManageInstalled={handleManageInstalled}
            onOpenItem={(id) => api.ui.openDocument(id)}
          />
        ) : null}

        {activeTab === "lifepath" ? (
          <LifepathSection actor={actor} onUpdateActor={handleUpdateActor} />
        ) : null}

        {activeTab === "effects" ? (
          <EffectsSection
            actor={actor}
            allItems={children}
            onOpenItem={(id) => api.ui.openDocument(id)}
            onCreateEffect={handleCreateActorEffect}
            onToggleEffect={handleToggleActorEffect}
            onEditEffect={handleEditActorEffect}
            onCopyEffect={handleCopyActorEffect}
            onDeleteEffect={handleDeleteActorEffect}
          />
        ) : null}
      </main>
    </div>
  );
}
