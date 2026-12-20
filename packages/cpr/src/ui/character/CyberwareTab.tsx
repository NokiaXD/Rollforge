import type { Document } from "@rollforge/protocol";
import { h } from "../../host";
import type { CprCharacterSystem, CprCyberwareSystem } from "../../shared/datamodels";
import { CprIcon } from "./CprIcon";

const CYBERWARE_TYPES: Array<{ type: CprCyberwareSystem["type"]; label: string }> = [
  { type: "cyberwareInternal", label: "Internal Body Cyberware" },
  { type: "cyberwareExternal", label: "External Body Cyberware" },
  { type: "fashionware", label: "Fashionware" },
  { type: "cyberoptics", label: "Cyberoptics" },
  { type: "cyberaudio", label: "Cyberaudio" },
  { type: "neuralware", label: "Neuralware" },
  { type: "cyberarm", label: "Cyberarm" },
  { type: "cyberleg", label: "Cyberleg" },
  { type: "borgware", label: "Borgware" },
];

export interface CyberwareTabProps {
  actor: Document<CprCharacterSystem>;
  cyberwareItems: readonly Document<CprCyberwareSystem>[];
  filterText: string;
  onInstallCyberware: (cyberwareId: string, parentId?: string) => Promise<void>;
  onUninstallCyberware: (cyberwareId: string, parentId?: string) => Promise<void>;
  onOpenItem: (itemId: string) => void;
}

export function CyberwareTab({
  actor,
  cyberwareItems,
  filterText,
  onInstallCyberware,
  onUninstallCyberware,
  onOpenItem,
}: CyberwareTabProps) {
  const normalizedFilter = filterText.trim().toLowerCase();
  const byId = new Map(cyberwareItems.map((cw) => [cw.id, cw]));

  const actorInstalledIds = actor.system.installedItems.list;
  const uninstalledItems = cyberwareItems.filter(
    (cw) => !cw.system.isInstalled && !cw.system.core,
  );

  const renderInstalledOption = (
    opt: Document<CprCyberwareSystem>,
    parentId: string,
    depth: number,
  ) => {
    if (normalizedFilter && !opt.name.toLowerCase().includes(normalizedFilter)) {
      return null;
    }
    return (
      <li
        key={opt.id}
        class="item flexrow"
        data-item-id={opt.id}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
      >
        <div class="item-name cyberware-name text-nowrap">
          <a class="name item-view" onClick={() => onOpenItem(opt.id)}>
            {opt.name}
          </a>
        </div>
        <div class="item-detail cyberware-data text-nowrap">
          {opt.system.humanityLoss.static > 0
            ? `HL ${opt.system.humanityLoss.static} (${opt.system.humanityLoss.roll})`
            : "Option"}
        </div>
        <div class="item-detail cyberware-actions text-nowrap">
          <a
            title="Uninstall option"
            onClick={() => void onUninstallCyberware(opt.id, parentId)}
          >
            <CprIcon name="uninstall" size={12} />
          </a>
        </div>
      </li>
    );
  };

  return (
    <div class="cyberware-tab">
      <ol class="items-list cyberware-list">
        {CYBERWARE_TYPES.map((cat) => {
          const installedOfCat = actorInstalledIds
            .map((id) => byId.get(id))
            .filter((cw): cw is Document<CprCyberwareSystem> => Boolean(cw))
            .filter((cw) => cw.system.type === cat.type);

          return (
            <div key={cat.type}>
              <li class="items-header flexrow">
                <span class="item-name gear-name expand-button">{cat.label}</span>
                <span class="item-detail gear-data">Data</span>
                <span class="item-detail gear-actions">Actions</span>
              </li>

              <ol class="items-list">
                {installedOfCat.map((cw) => {
                  if (cw.system.core) {
                    return cw.system.installedItems.list
                      .map((optId) => byId.get(optId))
                      .filter((opt): opt is Document<CprCyberwareSystem> => Boolean(opt))
                      .map((opt) => renderInstalledOption(opt, cw.id, 0));
                  }

                  const matchesFilter =
                    !normalizedFilter || cw.name.toLowerCase().includes(normalizedFilter);

                  return (
                    <div key={cw.id}>
                      {matchesFilter ? (
                        <li class="item flexrow" data-item-id={cw.id}>
                          <div class="item-name cyberware-name text-nowrap text-semi">
                            <a class="name item-view" onClick={() => onOpenItem(cw.id)}>
                              {cw.name} ({cw.system.installedItems.usedSlots}/
                              {cw.system.installedItems.slots} slots)
                            </a>
                          </div>
                          <div class="item-detail cyberware-data text-nowrap">
                            HL {cw.system.humanityLoss.static}
                          </div>
                          <div class="item-detail cyberware-actions text-nowrap">
                            <a
                              title="Uninstall foundational cyberware"
                              onClick={() => void onUninstallCyberware(cw.id)}
                            >
                              <CprIcon name="uninstall" size={12} />
                            </a>
                          </div>
                        </li>
                      ) : null}
                      {cw.system.installedItems.list
                        .map((optId) => byId.get(optId))
                        .filter((opt): opt is Document<CprCyberwareSystem> => Boolean(opt))
                        .map((opt) => renderInstalledOption(opt, cw.id, 1))}
                    </div>
                  );
                })}
              </ol>
            </div>
          );
        })}

        {uninstalledItems.length > 0 ? (
          <div>
            <li class="items-header flexrow">
              <span class="item-name gear-name expand-button">
                Owned / Uninstalled Cyberware ({uninstalledItems.length})
              </span>
              <span class="item-detail gear-data">Type</span>
              <span class="item-detail gear-actions">Install</span>
            </li>
            <ol class="items-list">
              {uninstalledItems.map((cw) => (
                <li key={cw.id} class="item flexrow" data-item-id={cw.id}>
                  <div class="item-name cyberware-name text-nowrap">
                    <a class="name item-view" onClick={() => onOpenItem(cw.id)}>
                      {cw.name}
                    </a>
                  </div>
                  <div class="item-detail cyberware-data text-nowrap">{cw.system.type}</div>
                  <div class="item-detail cyberware-actions text-nowrap">
                    <a
                      title="Install cyberware"
                      onClick={() => void onInstallCyberware(cw.id)}
                    >
                      <CprIcon name="install" size={12} />
                    </a>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </ol>
    </div>
  );
}
