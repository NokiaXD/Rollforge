import type { Document } from "@rollforge/protocol";
import { h, useMemo } from "../../host";
import { CPR_CYBERWARE_TYPES } from "../../shared/coreDefaults";
import type { CprCharacterSystem, CprCyberwareSystem } from "../../shared/datamodels";
import type { CprDerivedComputation } from "../../shared/derived";
import {
  getEffectiveInstallSlots,
  getInstalledContainer,
  getUsedInstallSlots,
  isInstalledInActor,
} from "../../shared/items";
import { CprIcon } from "./CprIcon";

const CYBERWARE_TYPE_LABELS: Record<string, string> = {
  fashionware: "Fashionware",
  neuralWare: "Neuralware",
  cyberEye: "Ciberópticos",
  cyberAudioSuite: "Ciberaudio",
  cyberwareInternal: "Interno",
  cyberwareExternal: "Externo",
  cyberArm: "Ciberbrazo",
  cyberLeg: "Ciberpierna",
  borgware: "Borgware",
};

export interface CyberwareSectionProps {
  actor: Document<CprCharacterSystem>;
  derived: CprDerivedComputation;
  allItems: readonly Document[];
  cyberware: readonly Document<CprCyberwareSystem>[];
  onCreateCyberware: () => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onInstallCyberware: (itemId: string) => Promise<void>;
  onUninstallCyberware: (itemId: string) => Promise<void>;
  onManageInstalled: (targetId: string) => void;
  onOpenItem: (itemId: string) => void;
}

interface TreeEntry {
  doc: Document<CprCyberwareSystem>;
  depth: number;
}

export function CyberwareSection({
  actor,
  derived,
  allItems,
  cyberware,
  onCreateCyberware,
  onDeleteItem,
  onInstallCyberware,
  onUninstallCyberware,
  onManageInstalled,
  onOpenItem,
}: CyberwareSectionProps) {
  const allDocs = useMemo(() => [actor, ...allItems], [actor, allItems]);

  const { installedGroups, installedCount, uninstalled } = useMemo(() => {
    const inst: Document<CprCyberwareSystem>[] = [];
    const uninst: Document<CprCyberwareSystem>[] = [];
    for (const cw of cyberware) {
      if (isInstalledInActor(cw.id, actor.id, allDocs)) {
        inst.push(cw);
      } else {
        uninst.push(cw);
      }
    }
    uninst.sort((a, b) => a.name.localeCompare(b.name));

    const instById = new Map(inst.map((c) => [c.id, c]));
    const byType = new Map<string, Document<CprCyberwareSystem>[]>();
    for (const cw of inst) {
      const t = cw.system.type || "other";
      const arr = byType.get(t) ?? [];
      arr.push(cw);
      byType.set(t, arr);
    }

    const orderedTypeKeys: string[] = CPR_CYBERWARE_TYPES.map((t) => t.type);
    for (const key of byType.keys()) {
      if (!orderedTypeKeys.includes(key)) orderedTypeKeys.push(key);
    }

    const groups: Array<{ type: string; label: string; rows: TreeEntry[] }> = [];

    for (const typeKey of orderedTypeKeys) {
      const items = byType.get(typeKey);
      if (!items || items.length === 0) continue;

      const itemSet = new Set(items.map((i) => i.id));
      const roots = items
        .filter((cw) => {
          const parent = getInstalledContainer(cw.id, allDocs);
          return !parent || parent.id === actor.id || !itemSet.has(parent.id);
        })
        .sort(
          (a, b) =>
            Number(Boolean(b.system.isFoundational)) -
              Number(Boolean(a.system.isFoundational)) ||
            a.name.localeCompare(b.name),
        );

      const rows: TreeEntry[] = [];
      const visited = new Set<string>();

      const walk = (node: Document<CprCyberwareSystem>, depth: number) => {
        if (visited.has(node.id)) return;
        visited.add(node.id);
        rows.push({ doc: node, depth });

        const childIds = node.system.installedItems?.list ?? [];
        const childDocs = childIds
          .map((id) => instById.get(id))
          .filter((d): d is Document<CprCyberwareSystem> => Boolean(d))
          .sort((a, b) => a.name.localeCompare(b.name));
        for (const child of childDocs) {
          walk(child, depth + 1);
        }
      };

      for (const r of roots) {
        walk(r, 0);
      }
      for (const leftover of items) {
        if (!visited.has(leftover.id)) {
          walk(leftover, 0);
        }
      }

      groups.push({
        type: typeKey,
        label: CYBERWARE_TYPE_LABELS[typeKey] ?? typeKey,
        rows,
      });
    }

    return {
      installedGroups: groups,
      installedCount: inst.length,
      uninstalled: uninst,
    };
  }, [actor, allDocs, cyberware]);

  const renderCyberwareRow = (
    cw: Document<CprCyberwareSystem>,
    isInst: boolean,
    depth = 0,
  ) => {
    const used = getUsedInstallSlots(cw, allDocs);
    const max = getEffectiveInstallSlots(cw, allDocs);
    const hl = cw.system.humanityLoss?.static ?? 0;
    const isContainer = Boolean(cw.system.installedItems?.allowed) && max > 0;
    const rowClass = depth > 0 ? "cpr-m3-list-row cpr-m3-cw-child" : "cpr-m3-list-row";

    return (
      <div key={cw.id} class={rowClass}>
        <div class="cpr-m3-row-main">
          {depth > 0 ? <span class="cpr-m3-cw-branch">└</span> : null}
          <div class="cpr-m3-row-info">
            <button
              type="button"
              class="cpr-m3-title-btn"
              onClick={() => onOpenItem(cw.id)}
            >
              {cw.name}
            </button>
            <div class="cpr-m3-badges">
              {!isInst && cw.system.type ? (
                <span class="cpr-m3-badge">
                  {CYBERWARE_TYPE_LABELS[cw.system.type] ?? cw.system.type}
                </span>
              ) : null}
              {hl > 0 ? (
                <span class="cpr-m3-badge cpr-m3-badge--tertiary">HL {hl}</span>
              ) : null}
              {isContainer ? (
                <span class="cpr-m3-badge cpr-m3-badge--primary">
                  {used}/{max} ranuras
                </span>
              ) : !cw.system.isFoundational && (cw.system.size ?? 0) > 0 ? (
                <span class="cpr-m3-sub">
                  {cw.system.size} ranura{cw.system.size === 1 ? "" : "s"}
                </span>
              ) : null}
              {cw.system.isWeapon ? (
                <span class="cpr-m3-badge cpr-m3-badge--secondary">Arma</span>
              ) : null}
            </div>
          </div>
        </div>

        <div class="cpr-m3-row-actions">
          {isInst && cw.system.installedItems?.allowed ? (
            <button
              type="button"
              class="cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
              title="Gestionar opciones instaladas"
              onClick={() => onManageInstalled(cw.id)}
            >
              <CprIcon name="wrench" size={12} />
              <span>Opciones</span>
            </button>
          ) : null}

          {!cw.system.core ? (
            <button
              type="button"
              class={
                isInst
                  ? "cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
                  : "cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
              }
              onClick={() =>
                void (isInst
                  ? onUninstallCyberware(cw.id)
                  : onInstallCyberware(cw.id))
              }
            >
              <CprIcon name={isInst ? "uninstall" : "install"} size={12} />
              <span>{isInst ? "Quitar" : "Instalar"}</span>
            </button>
          ) : null}

          {!cw.system.core ? (
            <button
              type="button"
              class="cpr-m3-icon-btn cpr-m3-icon-btn--danger"
              title={`Eliminar ${cw.name}`}
              aria-label={`Eliminar ${cw.name}`}
              onClick={() => void onDeleteItem(cw.id)}
            >
              <CprIcon name="trash" size={14} />
            </button>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div class="cpr-m3-stack">
      <div class="cpr-m3-quick-bar">
        <div class="cpr-m3-badges">
          <span class="cpr-m3-badge cpr-m3-badge--tertiary">
            Humanidad {derived.humanity.value}/{derived.humanity.max}
          </span>
          <span class="cpr-m3-badge">EMP efectiva {derived.effectiveStats.emp}</span>
          {derived.humanity.cyberwarePenalty > 0 ? (
            <span class="cpr-m3-badge cpr-m3-badge--warning">
              −{derived.humanity.cyberwarePenalty} HUM máx
            </span>
          ) : null}
        </div>

        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
          onClick={() => void onCreateCyberware()}
        >
          <CprIcon name="plus" size={12} />
          <span>Añadir cyberware</span>
        </button>
      </div>

      {installedGroups.length === 0 ? (
        <div class="cpr-m3-empty">
          Sin cyberware instalado ({installedCount}).
        </div>
      ) : (
        installedGroups.map((group) => (
          <section key={group.type} class="cpr-m3-section">
            <h3 class="cpr-m3-eyebrow">
              {group.label} ({group.rows.length})
            </h3>
            <div class="cpr-m3-list-card">
              {group.rows.map(({ doc, depth }) =>
                renderCyberwareRow(doc, true, depth),
              )}
            </div>
          </section>
        ))
      )}

      {uninstalled.length > 0 ? (
        <section class="cpr-m3-section">
          <h3 class="cpr-m3-eyebrow">
            En inventario · Sin instalar ({uninstalled.length})
          </h3>
          <div class="cpr-m3-list-card">
            {uninstalled.map((cw) => renderCyberwareRow(cw, false, 0))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
