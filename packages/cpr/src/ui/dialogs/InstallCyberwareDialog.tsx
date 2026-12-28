import type { ClientModalProps } from "@rollforge/extension-api";
import type { Document } from "@rollforge/protocol";
import { h, useState } from "../../host";
import type { CprActorCommonSystem, CprCyberwareSystem } from "../../shared/datamodels";
import {
  getAvailableInstallSlots,
  getEffectiveInstallSlots,
  getRecursiveInstalledIds,
  isInstalledInActor,
} from "../../shared/items";

export interface InstallCyberwareDialogProps {
  actor: Document<CprActorCommonSystem>;
  item: Document<CprCyberwareSystem>;
  allItems: readonly Document[];
  onInstall: (
    itemId: string,
    targetId: string | undefined,
    humanityLossType: "roll" | "static" | "none",
  ) => Promise<void>;
}

export function InstallCyberwareDialog({
  close,
  actor,
  item,
  allItems,
  onInstall,
}: ClientModalProps & InstallCyberwareDialogProps) {
  const allDocs: Document[] = [actor, ...allItems];
  const isFoundational = Boolean(item.system.isFoundational);
  const size = Math.max(0, item.system.size ?? 1);

  const candidates = isFoundational
    ? []
    : allItems.filter((doc): doc is Document<CprCyberwareSystem> => {
        if (doc.id === item.id || doc.type !== "cpr-cyberware") return false;
        if (!isInstalledInActor(doc.id, actor.id, allDocs)) return false;
        if (!doc.system.installedItems?.allowed) return false;
        if (!doc.system.installedItems.allowedTypes.includes("cyberware")) return false;
        if (doc.system.type !== item.system.type) return false;
        return getAvailableInstallSlots(doc, allDocs) >= size;
      });

  const [targetId, setTargetId] = useState<string>(
    isFoundational ? actor.id : (candidates[0]?.id ?? ""),
  );
  const [humanityLossType, setHumanityLossType] = useState<"roll" | "static" | "none">("static");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const byId = new Map(allItems.map((d) => [d.id, d]));
  const nestedIds = getRecursiveInstalledIds(item.id, allDocs);
  let totalStaticHl = Math.max(0, item.system.humanityLoss?.static ?? 0);
  const rollParts: string[] = [];
  if (item.system.humanityLoss?.roll && item.system.humanityLoss.roll !== "0") {
    rollParts.push(item.system.humanityLoss.roll);
  }
  for (const nid of nestedIds) {
    const child = byId.get(nid) as Document<CprCyberwareSystem> | undefined;
    if (!child || child.type !== "cpr-cyberware") continue;
    totalStaticHl += Math.max(0, child.system.humanityLoss?.static ?? 0);
    if (child.system.humanityLoss?.roll && child.system.humanityLoss.roll !== "0") {
      rollParts.push(child.system.humanityLoss.roll);
    }
  }
  const rollFormula = rollParts.length > 0 ? rollParts.join(" + ") : "0";

  const canSubmit = isFoundational || Boolean(targetId);

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await onInstall(item.id, isFoundational ? undefined : targetId, humanityLossType);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to install cyberware");
      setSubmitting(false);
    }
  };

  return (
    <div class="cpr-m3-dialog">
      <div class="cpr-m3-dialog-header">
        <div class="cpr-m3-dialog-kicker">
          {isFoundational ? "Ciberware fundacional" : `Opción · ${size} ranura${size === 1 ? "" : "s"}`}
        </div>
        <div class="cpr-m3-dialog-title">{item.name}</div>
      </div>

      {!isFoundational ? (
        <div class="cpr-m3-dialog-section">
          <label class="cpr-m3-dialog-field">
            <span class="cpr-m3-dialog-label">Instalar en</span>
            {candidates.length > 0 ? (
              <select
                class="cpr-m3-select"
                value={targetId}
                onChange={(e) => setTargetId((e.currentTarget as HTMLSelectElement).value)}
              >
                {candidates.map((c) => {
                  const avail = getAvailableInstallSlots(c, allDocs);
                  const total = getEffectiveInstallSlots(c, allDocs);
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name} ({avail}/{total} ranuras libres)
                    </option>
                  );
                })}
              </select>
            ) : (
              <div class="cpr-m3-banner cpr-m3-banner--error">
                No hay ciberware fundacional compatible con {size} ranura(s) libre(s).
              </div>
            )}
          </label>
        </div>
      ) : null}

      <div class="cpr-m3-dialog-section">
        <label class="cpr-m3-dialog-field">
          <span class="cpr-m3-dialog-label">Pérdida de Humanidad</span>
          <select
            class="cpr-m3-select"
            value={humanityLossType}
            onChange={(e) =>
              setHumanityLossType(
                (e.currentTarget as HTMLSelectElement).value as "roll" | "static" | "none",
              )
            }
          >
            <option value="static">Estática ({totalStaticHl} HL)</option>
            <option value="roll">Tirar ({rollFormula})</option>
            <option value="none">Ninguna (0 HL)</option>
          </select>
        </label>
      </div>

      {error ? <div class="cpr-m3-banner cpr-m3-banner--error">{error}</div> : null}

      <div class="cpr-m3-dialog-footer" style={{ justifyContent: "flex-end" }}>
        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--low"
          onClick={() => close()}
          disabled={submitting}
        >
          Cancelar
        </button>
        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--primary"
          onClick={() => void handleSubmit()}
          disabled={!canSubmit || submitting}
        >
          {submitting ? "Instalando..." : "Instalar"}
        </button>
      </div>
    </div>
  );
}
