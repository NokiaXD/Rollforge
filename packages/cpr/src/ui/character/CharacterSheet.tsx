import type { Document } from "@rollforge/protocol";
import { getApi, h, useCallback, useEffect, useMemo, useState } from "../../host";
import {
  type CprActiveEffect,
  type CprCharacterSystem,
  type CprItemType,
  createDefaultItemSystem,
} from "../../shared/datamodels";
import { applyDerivedToActorSystem, computeDerivedActorData } from "../../shared/derived";
import { parsePreviewRoll } from "../../shared/rolls";
import { createActorDropZone } from "../common/actorDrop";
import { RollDialog } from "../dialogs/RollDialog";
import { BottomPane } from "./BottomPane";
import { LedgerModal, type LedgerField } from "./LedgerModal";
import { LeftPane } from "./LeftPane";
import { RightPane } from "./RightPane";

const ITEM_DEFAULT_NAMES: Partial<Record<CprItemType, string>> = {
  "cpr-weapon": "New Weapon",
  "cpr-armor": "New Armor",
  "cpr-ammo": "New Ammo",
  "cpr-cyberware": "New Cyberware",
  "cpr-cyberdeck": "New Cyberdeck",
  "cpr-program": "New Program",
  "cpr-skill": "Custom Skill",
  "cpr-role": "New Role",
  "cpr-critical-injury": "Critical Injury",
  "cpr-drug": "New Drug",
  "cpr-gear": "New Gear",
  "cpr-clothing": "New Clothing",
  "cpr-item-upgrade": "New Upgrade",
  "cpr-vehicle": "New Vehicle",
  "cpr-netarch": "New Net Architecture",
};

export function CharacterSheet({ documentId }: { documentId: string }) {
  const api = getApi();
  const [actor, setActor] = useState<Document<CprCharacterSystem> | null>(() =>
    api.documents.get<Document<CprCharacterSystem>>(documentId),
  );
  const [children, setChildren] = useState<readonly Document[]>(() =>
    api.documents.listChildren(documentId),
  );
  const [filterText, setFilterText] = useState("");
  const [busyError, setBusyError] = useState<string | null>(null);

  const refreshChildren = useCallback(async () => {
    try {
      const list = await api.documents.fetchChildren(documentId);
      setChildren(list);
    } catch {
      setChildren(api.documents.listChildren(documentId));
    }
  }, [api, documentId]);

  useEffect(() => {
    setActor(api.documents.get<Document<CprCharacterSystem>>(documentId));
    const unsub = api.documents.subscribe<Document<CprCharacterSystem>>(documentId, (doc) => {
      setActor(doc);
    });
    void refreshChildren();
    return unsub;
  }, [api, documentId, refreshChildren]);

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
      setBusyError(null);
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
        setBusyError(err instanceof Error ? err.message : "Failed to update actor");
      }
    },
    [actor, api, children],
  );

  const handleUpdateItem = useCallback(
    async (itemId: string, systemPatch: Record<string, unknown>) => {
      const item = children.find((c) => c.id === itemId);
      if (!item) return;
      setBusyError(null);
      try {
        await api.documents.update(itemId, {
          system: {
            ...(item.system as Record<string, unknown>),
            ...systemPatch,
          },
        });
        await refreshChildren();
      } catch (err) {
        setBusyError(err instanceof Error ? err.message : "Failed to update item");
      }
    },
    [api, children, refreshChildren],
  );

  const handleCreateItem = useCallback(
    async (
      type: CprItemType,
      name?: string,
      systemPatch?: Record<string, unknown>,
    ) => {
      setBusyError(null);
      const itemName = name ?? ITEM_DEFAULT_NAMES[type] ?? `New ${type}`;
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
        const freshActor = api.documents.get<Document<CprCharacterSystem>>(documentId);
        if (freshActor) setActor(freshActor);
      } catch (err) {
        setBusyError(err instanceof Error ? err.message : "Failed to create item");
      }
    },
    [api, documentId, refreshChildren],
  );

  const handleDeleteItem = useCallback(
    async (itemId: string) => {
      setBusyError(null);
      try {
        if (api.rpc) {
          await api.rpc.call("cpr:deleteItem", { actorId: documentId, itemId });
        } else {
          await api.documents.delete(itemId);
        }
        await refreshChildren();
        const freshActor = api.documents.get<Document<CprCharacterSystem>>(documentId);
        if (freshActor) setActor(freshActor);
      } catch (err) {
        setBusyError(err instanceof Error ? err.message : "Failed to delete item");
      }
    },
    [api, documentId, refreshChildren],
  );

  const handleEquipItem = useCallback(
    async (itemId: string, equipped: "owned" | "carried" | "equipped") => {
      setBusyError(null);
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
        const freshActor = api.documents.get<Document<CprCharacterSystem>>(documentId);
        if (freshActor) setActor(freshActor);
      } catch (err) {
        setBusyError(err instanceof Error ? err.message : "Failed to equip item");
      }
    },
    [api, documentId, handleUpdateItem, refreshChildren],
  );

  const handleInstallCyberware = useCallback(
    async (cyberwareId: string, parentId?: string) => {
      if (!api.rpc) return;
      setBusyError(null);
      try {
        await api.rpc.call("cpr:installCyberware", {
          actorId: documentId,
          cyberwareId,
          ...(parentId ? { parentId } : {}),
        });
        await refreshChildren();
        const freshActor = api.documents.get<Document<CprCharacterSystem>>(documentId);
        if (freshActor) setActor(freshActor);
      } catch (err) {
        setBusyError(err instanceof Error ? err.message : "Failed to install cyberware");
      }
    },
    [api, documentId, refreshChildren],
  );

  const handleUninstallCyberware = useCallback(
    async (cyberwareId: string, parentId?: string) => {
      if (!api.rpc) return;
      setBusyError(null);
      try {
        await api.rpc.call("cpr:uninstallCyberware", {
          actorId: documentId,
          cyberwareId,
          ...(parentId ? { parentId } : {}),
        });
        await refreshChildren();
        const freshActor = api.documents.get<Document<CprCharacterSystem>>(documentId);
        if (freshActor) setActor(freshActor);
      } catch (err) {
        setBusyError(err instanceof Error ? err.message : "Failed to uninstall cyberware");
      }
    },
    [api, documentId, refreshChildren],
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
        const sp = Math.max(
          0,
          (sys.headLocation?.sp ?? 0) - (sys.headLocation?.ablation ?? 0),
        );
        ext.currentArmorHead = { id: armorId, value: sp };
      } else if (location === "body") {
        const sp = Math.max(
          0,
          (sys.bodyLocation?.sp ?? 0) - (sys.bodyLocation?.ablation ?? 0),
        );
        ext.currentArmorBody = { id: armorId, value: sp };
      } else {
        ext.currentArmorShield = {
          id: armorId,
          value: sys.shieldHitPoints?.value ?? 0,
        };
      }
      await handleUpdateActor(
        { system: { ...actor.system, externalData: ext } },
        true,
      );
    },
    [actor, children, handleUpdateActor],
  );

  const handleToggleActorEffect = useCallback(
    async (effectId: string) => {
      if (!actor) return;
      const nextEffects = (actor.system.effects ?? []).map((eff) =>
        eff.id === effectId ? { ...eff, disabled: !eff.disabled } : eff,
      );
      await handleUpdateActor(
        { system: { ...actor.system, effects: nextEffects } },
        true,
      );
    },
    [actor, handleUpdateActor],
  );

  const handleDeleteActorEffect = useCallback(
    async (effectId: string) => {
      if (!actor) return;
      const nextEffects = (actor.system.effects ?? []).filter((eff) => eff.id !== effectId);
      await handleUpdateActor(
        { system: { ...actor.system, effects: nextEffects } },
        true,
      );
    },
    [actor, handleUpdateActor],
  );

  const handleCreateActorEffect = useCallback(async () => {
    if (!actor) return;
    const id = `eff-${Math.random().toString(36).slice(2, 10)}`;
    const newEffect: CprActiveEffect = {
      id,
      name: "New Effect",
      disabled: false,
      changes: [],
    };
    const nextEffects = [...(actor.system.effects ?? []), newEffect];
    await handleUpdateActor(
      { system: { ...actor.system, effects: nextEffects } },
      true,
    );
  }, [actor, handleUpdateActor]);

  const handleOpenLedger = useCallback(
    (field: LedgerField) => {
      if (!actor) return;
      api.ui.openModal({
        id: `cpr-ledger-${actor.id}-${field}`,
        title: `${actor.name} — Ledger`,
        component: LedgerModal,
        initialWidth: 460,
        props: {
          actorId: actor.id,
          actorName: actor.name,
          field,
          initialLedger: actor.system[field],
          onUpdated: () => {
            const fresh = api.documents.get<Document<CprCharacterSystem>>(actor.id);
            if (fresh) setActor(fresh);
          },
        },
      });
    },
    [actor, api],
  );

  const handleRollPreview = useCallback(
    (title: string, formula: string) => {
      if (!actor) return;
      const parsed = parsePreviewRoll(title, formula);
      api.ui.openModal({
        id: `cpr-roll-${actor.id}-${Date.now().toString(36)}`,
        title: `Roll: ${title}`,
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
          ...(parsed.targetNumber !== undefined ? { targetNumber: parsed.targetNumber } : {}),
          onRolled: () => {
            const fresh = api.documents.get<Document<CprCharacterSystem>>(actor.id);
            if (fresh) setActor(fresh);
          },
        },
      });
    },
    [actor, api],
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

  if (!actor) {
    return (
      <div class="cpr-sheet cpr-sheet-loading">
        Cargando personaje...
      </div>
    );
  }

  const dropZone = useMemo(
    () =>
      createActorDropZone(
        api,
        documentId,
        async () => {
          await refreshChildren();
          const fresh = api.documents.get<Document<CprCharacterSystem>>(documentId);
          if (fresh) setActor(fresh);
        },
        (msg) => setBusyError(msg),
      ),
    [api, documentId, refreshChildren],
  );

  return (
    <div class="cpr-sheet" {...dropZone}>
      {busyError ? <div class="cpr-panel-status">{busyError}</div> : null}
      <div class="actor-sheet character">
        <LeftPane
          api={api}
          actor={actor}
          filterText={filterText}
          onFilterChange={setFilterText}
          onUpdateActor={handleUpdateActor}
          onOpenLedger={handleOpenLedger}
          onRecalcHp={handleRecalcHp}
          onRecalcHumanity={handleRecalcHumanity}
          onRollPreview={handleRollPreview}
        />

        <RightPane
          actor={actor}
          items={children}
          itemsByType={itemsByType}
          filterText={filterText}
          onUpdateItem={handleUpdateItem}
          onCreateItem={handleCreateItem}
          onDeleteItem={handleDeleteItem}
          onEquipItem={handleEquipItem}
          onInstallCyberware={handleInstallCyberware}
          onUninstallCyberware={handleUninstallCyberware}
          onToggleActorEffect={handleToggleActorEffect}
          onDeleteActorEffect={handleDeleteActorEffect}
          onCreateActorEffect={handleCreateActorEffect}
          onOpenItem={(itemId) => api.ui.openDocument(itemId)}
          onRollPreview={handleRollPreview}
        />

        <BottomPane
          actor={actor}
          itemsByType={itemsByType}
          onUpdateActor={handleUpdateActor}
          onUpdateItem={handleUpdateItem}
          onDeleteItem={handleDeleteItem}
          onCreateInjury={() => handleCreateItem("cpr-critical-injury", "Critical Injury")}
          onCreateRole={() => handleCreateItem("cpr-role", "New Role")}
          onSetActiveArmor={handleSetActiveArmor}
          onOpenItem={(itemId) => api.ui.openDocument(itemId)}
          onRollPreview={handleRollPreview}
        />
      </div>
    </div>
  );
}
