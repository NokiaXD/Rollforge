import type { ClientModalProps } from "@rollforge/extension-api";
import type { Document } from "@rollforge/protocol";
import { h, useMemo, useState } from "../../host";
import type { CprInstalledItems } from "../../shared/datamodels";
import {
  getAvailableInstallSlots,
  getEffectiveInstallSlots,
  getInstalledContainer,
  getUsedInstallSlots,
  toAllowedItemTypeKey,
} from "../../shared/items";

export interface ManageInstalledDialogProps {
  actorId: string;
  targetId: string;
  onChanged?: () => Promise<void> | void;
}

export function ManageInstalledDialog({
  api,
  close,
  actorId,
  targetId,
  onChanged,
}: ClientModalProps & ManageInstalledDialogProps) {
  const actor = api.documents.get(actorId);
  const target = api.documents.get(targetId);
  const ownedItems = api.documents.listChildren(actorId);

  const allDocs: Document[] = useMemo(
    () => (actor ? [actor, ...ownedItems] : [...ownedItems]),
    [actor, ownedItems],
  );

  const initialInstalledIds = useMemo(() => {
    const installed = (target?.system as { installedItems?: CprInstalledItems } | undefined)
      ?.installedItems;
    return installed?.list ?? [];
  }, [target]);

  const [selectedIds, setSelectedIds] = useState<string[]>(() => [...initialInstalledIds]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!actor || !target) {
    return (
      <div class="cpr-dialog">
        <p class="cpr-dialog-error">Container or actor not found.</p>
        <div class="cpr-dialog-actions">
          <button type="button" class="cpr-btn" onClick={close}>
            Close
          </button>
        </div>
      </div>
    );
  }

  const targetInstalled = (target.system as { installedItems?: CprInstalledItems }).installedItems;
  const allowedTypes = targetInstalled?.allowedTypes ?? [];
  const targetKey = toAllowedItemTypeKey(target.type);

  const previewTarget: Document = {
    ...target,
    system: {
      ...(target.system as Record<string, unknown>),
      installedItems: {
        ...(targetInstalled ?? { allowed: true, allowedTypes: [], list: [], slots: 0, usedSlots: 0 }),
        list: selectedIds,
      },
    },
  };

  const maxSlots = getEffectiveInstallSlots(previewTarget, allDocs);
  const usedSlots = getUsedInstallSlots(previewTarget, allDocs);
  const availableSlots = getAvailableInstallSlots(previewTarget, allDocs);

  const byId = new Map(ownedItems.map((d) => [d.id, d]));
  const installedItems = initialInstalledIds
    .map((id) => byId.get(id))
    .filter((d): d is Document => Boolean(d));

  const installableItems = ownedItems.filter((item) => {
    if (item.id === target.id) return false;
    if (initialInstalledIds.includes(item.id)) return false;
    const key = toAllowedItemTypeKey(item.type);
    if (!allowedTypes.includes(key)) return false;
    if (item.type === "cpr-item-upgrade") {
      const upgType = (item.system as { type?: string }).type;
      if (upgType && upgType !== targetKey) return false;
    }
    if (item.type === "cpr-cyberware") {
      const cwSys = item.system as { isFoundational?: boolean; type?: string };
      if (cwSys.isFoundational) return false;
      const targetCwType = (target.system as { type?: string }).type;
      if (target.type === "cpr-cyberware" && cwSys.type !== targetCwType) return false;
    }
    const existing = getInstalledContainer(item.id, allDocs);
    if (existing && existing.id !== target.id) {
      if (!(item.type === "cpr-ammo" && target.type === "cpr-weapon")) {
        return false;
      }
    }
    return true;
  });

  const toggleItem = (item: Document) => {
    setError(null);
    setSelectedIds((prev) => {
      if (prev.includes(item.id)) {
        return prev.filter((id) => id !== item.id);
      }
      const size = Math.max(
        0,
        typeof (item.system as { size?: unknown } | undefined)?.size === "number"
          ? (item.system as { size: number }).size
          : 1,
      );
      if (size > availableSlots) {
        setError(`Not enough slots (${availableSlots} available, ${size} required).`);
        return prev;
      }
      return [...prev, item.id];
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const toRemove = initialInstalledIds.filter((id) => !selectedIds.includes(id));
      const toAdd = selectedIds.filter((id) => !initialInstalledIds.includes(id));

      for (const id of toRemove) {
        const doc = byId.get(id);
        if (doc?.type === "cpr-cyberware") {
          await api.rpc.call("cpr:uninstallCyberware", { actorId, itemId: id });
        } else {
          await api.rpc.call("cpr:uninstallItem", { actorId, itemId: id, targetId });
        }
      }

      for (const id of toAdd) {
        const doc = byId.get(id);
        if (doc?.type === "cpr-cyberware") {
          await api.rpc.call("cpr:installCyberware", {
            actorId,
            itemId: id,
            targetId,
            humanityLossType: "static",
          });
        } else {
          await api.rpc.call("cpr:installItem", { actorId, itemId: id, targetId });
        }
      }

      await api.documents.fetchChildren(actorId);
      await onChanged?.();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="cpr-m3-dialog">
      <div class="cpr-m3-dialog-header">
        <div class="cpr-m3-dialog-kicker">Ranuras de instalación</div>
        <div class="cpr-m3-dialog-row">
          <span class="cpr-m3-dialog-title">{target.name}</span>
          <span class="cpr-m3-badge cpr-m3-badge--primary">
            {usedSlots} / {maxSlots} ({availableSlots} libres)
          </span>
        </div>
      </div>

      {error ? <div class="cpr-m3-banner cpr-m3-banner--error">{error}</div> : null}

      <div class="cpr-m3-dialog-scroll">
        <div class="cpr-m3-dialog-section">
          <div class="cpr-m3-dialog-section-title">Instalados ({installedItems.length})</div>
          {installedItems.length === 0 ? (
            <div class="cpr-m3-empty">Sin objetos instalados.</div>
          ) : (
            <div class="cpr-m3-cond-list">
              {installedItems.map((item) => {
                const checked = selectedIds.includes(item.id);
                const size = (item.system as { size?: number }).size ?? 1;
                return (
                  <label
                    key={item.id}
                    class={`cpr-m3-cond-chip${checked ? " is-active" : ""}`}
                  >
                    <span class="cpr-m3-cond-chip-left">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={saving}
                        onChange={() => toggleItem(item)}
                      />
                      <span>{item.name}</span>
                    </span>
                    <span class="cpr-m3-cond-chip-source">
                      {item.type.replace("cpr-", "")} · {size} ranura(s)
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div class="cpr-m3-dialog-section">
          <div class="cpr-m3-dialog-section-title">Disponibles para instalar ({installableItems.length})</div>
          {installableItems.length === 0 ? (
            <div class="cpr-m3-empty">No hay objetos compatibles en el inventario.</div>
          ) : (
            <div class="cpr-m3-cond-list">
              {installableItems.map((item) => {
                const checked = selectedIds.includes(item.id);
                const size = (item.system as { size?: number }).size ?? 1;
                return (
                  <label
                    key={item.id}
                    class={`cpr-m3-cond-chip${checked ? " is-active" : ""}`}
                  >
                    <span class="cpr-m3-cond-chip-left">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={saving}
                        onChange={() => toggleItem(item)}
                      />
                      <span>{item.name}</span>
                    </span>
                    <span class="cpr-m3-cond-chip-source">
                      {item.type.replace("cpr-", "")} · {size} ranura(s)
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div class="cpr-m3-dialog-footer" style={{ justifyContent: "flex-end" }}>
        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--low"
          disabled={saving}
          onClick={close}
        >
          Cancelar
        </button>
        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--primary"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          {saving ? "Guardando..." : "Guardar"}
        </button>
      </div>
    </div>
  );
}
