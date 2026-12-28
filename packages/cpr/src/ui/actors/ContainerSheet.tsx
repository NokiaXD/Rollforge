import type { Document } from "@rollforge/protocol";
import { Fragment, getApi, h, useCallback, useEffect, useMemo, useState } from "../../host";
import type { CprContainerSystem, CprItemType } from "../../shared/datamodels";
import { createDefaultItemSystem } from "../../shared/datamodels";
import { LedgerModal } from "../character/LedgerModal";
import { createActorDropZone } from "../common/actorDrop";

type ContainerType = "shop" | "loot" | "stash" | "custom";

interface ContainerConfig {
  containerType: ContainerType;
  itemsFree: boolean;
  infiniteStock: boolean;
  playersCreate: boolean;
  playersDelete: boolean;
  playersModify: boolean;
  playersSell: boolean;
  playersMove: boolean;
}

const DEFAULT_CONFIG: ContainerConfig = {
  containerType: "shop",
  itemsFree: false,
  infiniteStock: false,
  playersCreate: false,
  playersDelete: false,
  playersModify: false,
  playersSell: false,
  playersMove: true,
};

const INVENTORY_CATEGORIES: Array<{ type: CprItemType; label: string }> = [
  { type: "cpr-weapon", label: "Weapons" },
  { type: "cpr-armor", label: "Armor" },
  { type: "cpr-ammo", label: "Ammo" },
  { type: "cpr-cyberware", label: "Cyberware" },
  { type: "cpr-cyberdeck", label: "Cyberdecks" },
  { type: "cpr-program", label: "Programs" },
  { type: "cpr-drug", label: "Drugs" },
  { type: "cpr-gear", label: "Gear" },
  { type: "cpr-clothing", label: "Clothing" },
  { type: "cpr-item-upgrade", label: "Upgrades" },
  { type: "cpr-vehicle", label: "Vehicles" },
  { type: "cpr-netarch", label: "Net Architectures" },
];

export function ContainerSheet({ documentId }: { documentId: string }) {
  const api = getApi();
  const [actor, setActor] = useState<Document<CprContainerSystem> | null>(() =>
    api.documents.get<Document<CprContainerSystem>>(documentId),
  );
  const [children, setChildren] = useState<readonly Document[]>(() =>
    api.documents.listChildren(documentId),
  );
  const [tradePartnerId, setTradePartnerId] = useState<string>("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [showLedger, setShowLedger] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isGm = api.context.role === "GM";

  const refreshChildren = useCallback(async () => {
    try {
      const list = await api.documents.fetchChildren(documentId);
      setChildren(list);
    } catch {
      setChildren(api.documents.listChildren(documentId));
    }
  }, [api, documentId]);

  useEffect(() => {
    setActor(api.documents.get<Document<CprContainerSystem>>(documentId));
    const unsub = api.documents.subscribe<Document<CprContainerSystem>>(
      documentId,
      (doc) => setActor(doc),
    );
    void refreshChildren();
    return unsub;
  }, [api, documentId, refreshChildren]);

  const tradeTargets = api.documents
    .list()
    .filter(
      (d) =>
        d.id !== documentId &&
        (d.type === "cpr-character" || d.type === "cpr-mook" || d.type === "cpr-container"),
    );

  useEffect(() => {
    if (!tradePartnerId && tradeTargets[0]) {
      setTradePartnerId(tradeTargets[0].id);
    }
  }, [tradePartnerId, tradeTargets]);

  const updateSystem = useCallback(
    async (nextSystem: CprContainerSystem & Record<string, unknown>) => {
      if (!actor) return;
      try {
        setError(null);
        await api.documents.update(actor.id, { system: nextSystem });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update container");
      }
    },
    [api, actor],
  );

  const addItem = useCallback(
    async (type: CprItemType, label: string) => {
      if (!actor) return;
      try {
        setError(null);
        const id = `cpr-${type.replace(/^cpr-/, "")}-${Date.now().toString(36)}`;
        const sys = createDefaultItemSystem(type);
        if (api.rpc) {
          await api.rpc.call("cpr:addItem", {
            actorId: actor.id,
            id,
            type,
            name: `New ${label}`,
            system: sys,
          });
        } else {
          await api.documents.create({
            id,
            type,
            name: `New ${label}`,
            parentId: actor.id,
            system: sys as unknown as Record<string, unknown>,
          });
        }
        await refreshChildren();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to add item");
      }
    },
    [api, actor, refreshChildren],
  );

  const deleteItem = useCallback(
    async (itemId: string) => {
      if (!actor) return;
      try {
        setError(null);
        if (api.rpc) {
          await api.rpc.call("cpr:deleteItem", { actorId: actor.id, itemId });
        } else {
          await api.documents.delete(itemId);
        }
        await refreshChildren();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to delete item");
      }
    },
    [api, actor, refreshChildren],
  );

  const transferItem = useCallback(
    async (itemId: string) => {
      if (!actor || !tradePartnerId) return;
      if (!api.rpc) {
        setError("Transfer requires server RPC");
        return;
      }
      try {
        setError(null);
        await api.rpc.call("cpr:transferItem", {
          fromActorId: actor.id,
          toActorId: tradePartnerId,
          itemId,
        });
        await refreshChildren();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Transfer failed");
      }
    },
    [api, actor, tradePartnerId, refreshChildren],
  );

  if (!actor) {
    return (
      <div class="cpr-root cpr-sheet" style={{ padding: "1rem" }}>
        Loading container...
      </div>
    );
  }

  const sys = actor.system as CprContainerSystem & {
    img?: string;
    containerConfig?: Partial<ContainerConfig>;
  };
  const cfg: ContainerConfig = { ...DEFAULT_CONFIG, ...(sys.containerConfig ?? {}) };
  const ImagePicker = api.ui.imagePicker;

  const patchCfg = (patch: Partial<ContainerConfig>) =>
    void updateSystem({ ...sys, containerConfig: { ...cfg, ...patch } });

  const canCreate = isGm || (cfg.containerType === "custom" && cfg.playersCreate);
  const canDelete = isGm || (cfg.containerType === "custom" && cfg.playersDelete);
  const canMove = isGm || cfg.containerType !== "custom" || cfg.playersMove;

  const dropZone = useMemo(
    () => createActorDropZone(api, documentId, refreshChildren, (msg) => setError(msg)),
    [api, documentId, refreshChildren],
  );

  return (
    <div class="cpr-root cpr-sheet" {...dropZone}>
      {error ? (
        <div style={{ background: "#7f1d1d", color: "#fff", padding: "4px 8px", fontSize: "12px" }}>
          {error}
        </div>
      ) : null}

      <div class="container-sheet">
        <div class="left-pane">
          <div class="image-block">
            <ImagePicker
              value={actor.img ?? ""}
              compact
              onChange={(url: string) =>
                void api.documents.update(actor.id, { img: url }).catch((err) => {
                  setError(err instanceof Error ? err.message : "Failed to update portrait");
                })
              }
            />
          </div>

          <div class="name-section text-hero text-semi text-large">
            {isGm ? (
              <input
                type="text"
                value={actor.name}
                placeholder="Container Name"
                onChange={(e) => {
                  const trimmed = (e.currentTarget as HTMLInputElement).value.trim();
                  if (trimmed && trimmed !== actor.name) {
                    void api.documents.update(actor.id, { name: trimmed });
                  }
                }}
              />
            ) : (
              <span>{actor.name}</span>
            )}
          </div>

          <div class="settings-section">
            <li class="item flexrow">
              <div class="item-name text-nowrap trade-with-label text-semi">
                Trade With:
              </div>
              <div class="item-end trade-with-dropdown">
                <select
                  class="item-end trade-with-dropdown"
                  value={tradePartnerId}
                  onChange={(e) =>
                    setTradePartnerId((e.currentTarget as HTMLSelectElement).value)
                  }
                >
                  {tradeTargets.length === 0 ? (
                    <option value="">(No actors)</option>
                  ) : null}
                  {tradeTargets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </li>
          </div>

          <div class="eurobucks-section">
            <li class="item text-align-last-end flexrow">
              <div class="item-name text-nowrap eurobucks-label text-semi">
                Eurobucks:
              </div>
              <div class="item-end eurobucks-value">
                {cfg.containerType !== "loot" ? (
                  <span>{Number(sys.wealth?.value ?? 0)} eb</span>
                ) : (
                  <span title="Eurobucks not supported for loot containers">N/A</span>
                )}
              </div>
              {isGm && cfg.containerType !== "loot" ? (
                <a
                  class="eurobucks-open-ledger"
                  title="Open Ledger"
                  onClick={() => {
                    const initialLedger = sys.wealth ?? { value: 0, transactions: [] };
                    if (api.ui?.openModal) {
                      api.ui.openModal({
                        id: `cpr-ledger-${actor.id}-wealth`,
                        title: `${actor.name} — Eurobucks Ledger`,
                        component: LedgerModal,
                        initialWidth: 460,
                        props: {
                          actorId: actor.id,
                          actorName: actor.name,
                          field: "wealth",
                          initialLedger,
                          onUpdated: () =>
                            setActor(api.documents.get<Document<CprContainerSystem>>(documentId)),
                        },
                      });
                    } else {
                      setShowLedger(true);
                    }
                  }}
                >
                  <i class="fas fa-note-sticky" />
                </a>
              ) : null}
            </li>
          </div>

          {isGm ? (
            <div class="settings-gm-section">
              <li class="item flexrow">
                <div class="text-center text-semi text-normal">GM Settings</div>
              </li>
              <li class="item flexrow">
                <div class="item-name text-nowrap container-type-label text-semi">
                  Type:
                </div>
                <div class="item-end">
                  <select
                    class="container-type-dropdown"
                    value={cfg.containerType}
                    onChange={(e) =>
                      patchCfg({
                        containerType: (e.currentTarget as HTMLSelectElement)
                          .value as ContainerType,
                      })
                    }
                  >
                    <option value="shop">Shop</option>
                    <option value="loot">Loot</option>
                    <option value="stash">Stash</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
              </li>

              {cfg.containerType === "shop" || cfg.containerType === "custom" ? (
                <li class="item flexrow container-shop-settings">
                  <div class="item-name">
                    <a
                      class="checkbox-toggle"
                      onClick={() => patchCfg({ infiniteStock: !cfg.infiniteStock })}
                    >
                      <i
                        class={`far ${cfg.infiniteStock ? "fa-check-circle" : "fa-circle"}`}
                      />
                    </a>{" "}
                    Infinite Stock
                  </div>
                </li>
              ) : null}

              {cfg.containerType === "custom" ? (
                <>
                  <li class="item flexrow container-type-settings">
                    <div class="item-name">
                      <a
                        class="checkbox-toggle"
                        onClick={() => patchCfg({ itemsFree: !cfg.itemsFree })}
                      >
                        <i
                          class={`far ${cfg.itemsFree ? "fa-check-circle" : "fa-circle"}`}
                        />
                      </a>{" "}
                      Free Items
                    </div>
                  </li>
                  {(
                    [
                      ["playersCreate", "Players Create"],
                      ["playersDelete", "Players Delete"],
                      ["playersModify", "Players Modify"],
                      ["playersMove", "Players Move"],
                    ] as const
                  ).map(([key, label]) => (
                    <li key={key} class="item flexrow container-shop-settings">
                      <div class="item-name">
                        <a
                          class="checkbox-toggle"
                          onClick={() => patchCfg({ [key]: !cfg[key] })}
                        >
                          <i
                            class={`far ${cfg[key] ? "fa-check-circle" : "fa-circle"}`}
                          />
                        </a>{" "}
                        {label}
                      </div>
                    </li>
                  ))}
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        <div class="right-pane">
          <div class="right-content">
            <ol class="items-list">
              {INVENTORY_CATEGORIES.map(({ type, label }) => {
                const items = children.filter((c) => c.type === type);
                const isCollapsed = Boolean(collapsed[type]);
                return (
                  <div key={type} class="collapsible">
                    <li class="items-header flexrow collapsible">
                      <span
                        class="item-name text-nowrap expand-button"
                        onClick={() =>
                          setCollapsed((prev) => ({ ...prev, [type]: !prev[type] }))
                        }
                      >
                        {label} ({items.length}){" "}
                        <i
                          class={`fas ${isCollapsed ? "fa-plus" : "fa-minus"}`}
                        />
                      </span>
                      {canCreate ? (
                        <a
                          class="item-end"
                          title={`Add ${label}`}
                          onClick={() => void addItem(type, label)}
                        >
                          <i class="fas fa-circle-plus" />
                        </a>
                      ) : null}
                    </li>
                    {!isCollapsed
                      ? items.map((it) => {
                          const isys = it.system as Record<string, any>;
                          const price = Number(isys.price?.market ?? 0);
                          return (
                            <li key={it.id} class="item flexrow">
                              <a
                                class="item-name"
                                onClick={() => api.ui.openDocument(it.id)}
                              >
                                {it.name}
                                {typeof isys.amount === "number" && isys.amount > 1
                                  ? ` (x${isys.amount})`
                                  : ""}
                              </a>
                              <div class="item-end flexrow" style={{ gap: "8px", alignItems: "center" }}>
                                {price > 0 && !cfg.itemsFree ? (
                                  <span class="text-small">{price} eb</span>
                                ) : null}
                                {canMove && tradePartnerId ? (
                                  <a
                                    title="Transfer to selected actor"
                                    onClick={() => void transferItem(it.id)}
                                  >
                                    <i class="fas fa-right-left" />
                                  </a>
                                ) : null}
                                {canDelete ? (
                                  <a
                                    title="Delete"
                                    onClick={() => void deleteItem(it.id)}
                                  >
                                    <i class="fas fa-trash-can" />
                                  </a>
                                ) : null}
                              </div>
                            </li>
                          );
                        })
                      : null}
                  </div>
                );
              })}
            </ol>
          </div>
        </div>
      </div>

      {showLedger ? (
        <LedgerModal
          api={api}
          close={() => setShowLedger(false)}
          actorId={actor.id}
          actorName={actor.name}
          field="wealth"
          initialLedger={sys.wealth ?? { value: 0, transactions: [] }}
          onUpdated={() =>
            setActor(api.documents.get<Document<CprContainerSystem>>(documentId))
          }
        />
      ) : null}
    </div>
  );
}
