import type { Document } from "@rollforge/protocol";
import { Fragment, getApi, h, useCallback, useEffect, useState } from "../../host";
import type { CprItemType } from "../../shared/datamodels";
import {
  type CprActiveEffect,
  getAllowedUsage,
  readAllEffectsFromFlags,
} from "../../shared/derived";
import { CprIcon } from "../character/CprIcon";
import { EffectsEditorModal } from "../dialogs/EffectsEditorModal";
import { ManageInstalledDialog } from "../dialogs/ManageInstalledDialog";
import { ItemSettings } from "./ItemSettings";

const ITEM_TYPE_LABELS: Record<CprItemType, string> = {
  "cpr-weapon": "Weapon",
  "cpr-armor": "Armor",
  "cpr-ammo": "Ammo",
  "cpr-cyberware": "Cyberware",
  "cpr-cyberdeck": "Cyberdeck",
  "cpr-program": "Program",
  "cpr-skill": "Skill",
  "cpr-role": "Role",
  "cpr-critical-injury": "Critical Injury",
  "cpr-drug": "Drug",
  "cpr-gear": "Gear",
  "cpr-clothing": "Clothing",
  "cpr-item-upgrade": "Item Upgrade",
  "cpr-vehicle": "Vehicle",
  "cpr-netarch": "Net Architecture",
};

function getPriceCategory(price: number): string {
  if (price <= 0) return "Free";
  if (price <= 10) return "Cheap";
  if (price <= 20) return "Everyday";
  if (price <= 50) return "Costly";
  if (price <= 100) return "Premium";
  if (price <= 500) return "Expensive";
  if (price <= 1000) return "Very Expensive";
  if (price <= 5000) return "Luxury";
  return "Super Luxury";
}

function buildItemChips(type: CprItemType, system: Record<string, any>): string[] {
  const chips: string[] = [];
  if (system.quality && system.quality !== "standard") {
    chips.push(String(system.quality).toUpperCase());
  }
  if (system.equipped === "equipped") chips.push("Equipped");
  if (system.damage && typeof system.damage === "string") {
    chips.push(`DMG ${system.damage}`);
  }
  if (system.rof) chips.push(`ROF ${system.rof}`);
  if (type === "cpr-armor") {
    if (system.isHeadLocation) chips.push(`Head SP ${system.headLocation?.sp ?? 0}`);
    if (system.isBodyLocation) chips.push(`Body SP ${system.bodyLocation?.sp ?? 0}`);
    if (system.isShield) chips.push(`Shield ${system.shieldHitPoints?.value ?? 0}/${system.shieldHitPoints?.max ?? 0}`);
  }
  if (type === "cpr-cyberware" && system.humanityLoss?.static) {
    chips.push(`HL ${system.humanityLoss.static}`);
  }
  if (type === "cpr-skill") {
    chips.push(`${String(system.stat ?? "int").toUpperCase()} · LVL ${system.level ?? 0}`);
  }
  if (type === "cpr-role") {
    chips.push(`Rank ${system.rank ?? 0}`);
  }
  if (typeof system.amount === "number" && system.amount > 1) {
    chips.push(`x${system.amount}`);
  }
  return chips;
}

function sanitizeItemDescriptionHtml(raw: string): string {
  if (!raw) return "";
  let html = raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<(object|embed)[\s\S]*?>[\s\S]*?<\/\1>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
  html = html.replace(/@UUID\[([^\]]+)\](?:\{([^}]+)\})?/g, (_m, target: string, label?: string) => {
    const text = (label && label.trim()) || target.split(".").pop() || target;
    return `<span class="cpr-m3-item-uuid">${text.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</span>`;
  });
  return html;
}

export function ItemSheet({ documentId }: { documentId: string }) {
  const api = getApi();
  const [doc, setDoc] = useState<Document<Record<string, any>> | null>(() =>
    api.documents.get<Document<Record<string, any>>>(documentId),
  );
  const [activeTab, setActiveTab] = useState<"description" | "settings" | "effects">(
    "settings",
  );
  const [editingDesc, setEditingDesc] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [compendiumUnlocked, setCompendiumUnlocked] = useState(false);
  const [currencyLabel, setCurrencyLabel] = useState<string>("eb");
  const isGM = api.context.role === "GM";

  useEffect(() => {
    let active = true;
    void api.worldSettings
      ?.get<string>("currencyLabel")
      .then((val) => {
        if (active && typeof val === "string" && val.trim().length > 0) {
          setCurrencyLabel(val.trim());
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(() => {
    setDoc(api.documents.get<Document<Record<string, any>>>(documentId));
    return api.documents.subscribe<Document<Record<string, any>>>(documentId, (next) => {
      setDoc(next);
    });
  }, [api, documentId]);

  const writeDoc = useCallback(
    async (patch: Partial<Document<Record<string, any>>>) => {
      if (!doc) return;
      const isComp = doc.type.startsWith("cpr-compendium-");
      if (isComp && (!isGM || !compendiumUnlocked)) return;
      if (isComp) {
        await api.documents.update(doc.id, patch, { unlockCompendium: true });
      } else {
        await api.documents.update(doc.id, patch);
        if (doc.parentId && api.rpc) {
          await api.rpc.call("cpr:recomputeActor", { actorId: doc.parentId }).catch(() => {});
        }
      }
    },
    [api, compendiumUnlocked, doc, isGM],
  );

  const patchSystem = useCallback(
    async (patch: Record<string, unknown>) => {
      if (!doc) return;
      try {
        setError(null);
        const isComp = doc.type.startsWith("cpr-compendium-");
        if (
          !isComp &&
          doc.parentId &&
          api.rpc &&
          Object.prototype.hasOwnProperty.call(patch, "equipped")
        ) {
          const { equipped, ...rest } = patch;
          await api.rpc.call("cpr:equipItem", {
            actorId: doc.parentId,
            itemId: doc.id,
            equipped,
          });
          if (Object.keys(rest).length > 0) {
            await writeDoc({ system: { ...(doc.system ?? {}), equipped, ...rest } });
          }
          return;
        }
        await writeDoc({ system: { ...(doc.system ?? {}), ...patch } });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update item");
      }
    },
    [api.rpc, doc, writeDoc],
  );

  const patchImage = useCallback(
    async (url: string) => {
      if (!doc) return;
      try {
        setError(null);
        await writeDoc({ img: url });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update item image");
      }
    },
    [doc, writeDoc],
  );

  const handleRename = useCallback(
    async (nextName: string) => {
      if (!doc) return;
      const trimmed = nextName.trim();
      if (!trimmed || trimmed === doc.name) return;
      try {
        setError(null);
        await writeDoc({ name: trimmed });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to rename item");
      }
    },
    [doc, writeDoc],
  );

  if (!doc) {
    return (
      <div class="cpr-root cpr-sheet" style={{ padding: "1rem" }}>
        Loading item...
      </div>
    );
  }

  const isCompendium = doc.type.startsWith("cpr-compendium-");
  const itemType = doc.type.replace(/^cpr-compendium-/, "cpr-") as CprItemType;
  const sys = (doc.system ?? {}) as Record<string, any>;
  const itemImg = typeof doc.img === "string" && doc.img ? doc.img : typeof sys.img === "string" ? sys.img : "";
  const hasEffects = "revealed" in sys || "usage" in sys;
  const hasPrice = sys.price && typeof sys.price.market === "number";
  const priceMarket = hasPrice ? Number(sys.price.market) : 0;
  const chips = buildItemChips(itemType, sys);
  const sourcesText = Array.isArray(sys.sources)
    ? sys.sources
        .filter((s: any) => s?.book)
        .map((s: any) => (s.page ? `${s.book} p.${s.page}` : s.book))
        .join(", ")
    : "";

  const ImagePicker = api.ui.imagePicker;

  return (
    <div class="cpr-root cpr-sheet">
      {error ? (
        <div
          style={{
            background: "#7f1d1d",
            color: "#fff",
            padding: "4px 8px",
            fontSize: "12px",
          }}
        >
          {error}
        </div>
      ) : null}

      <div class="item-sheet">
        <div class="item-top-pane">
          <div class="item-header-body">
            <div class="item-header-top">
              <div class="item-image item-image-block">
                <ImagePicker
                  value={itemImg}
                  compact
                  onChange={(url: string) => void patchImage(url)}
                />
              </div>

              <div class="item-header-top-details">
                <div class="item-header-row item-header-row-top">
                  <div class="item-header-breadcrumb">
                    <span class="item-header-breadcrumb-segment">
                      {ITEM_TYPE_LABELS[itemType] ?? itemType}
                    </span>
                    {sys.category ? (
                      <>
                        <span class="item-header-breadcrumb-sep">/</span>
                        <span class="item-header-breadcrumb-segment">
                          {String(sys.category)}
                        </span>
                      </>
                    ) : null}
                  </div>
                  <div class="item-header-sources">{sourcesText}</div>
                </div>

                <div class="item-header-name text-large text-hero">
                  <span class="item-header-name-text">{doc.name}</span>
                </div>
              </div>
            </div>

            <div class="item-header-divider" />

            <div class="item-header-row item-header-row-bottom">
              <div class="item-header-chips">
                {isCompendium ? (
                  isGM ? (
                    <button
                      type="button"
                      class="cpr-browser-chip"
                      style={{ cursor: "pointer" }}
                      title={
                        compendiumUnlocked
                          ? "Edición de compendio activa (clic para bloquear)"
                          : "Desbloquear edición directa en el compendio (GM)"
                      }
                      onClick={() => setCompendiumUnlocked((v) => !v)}
                    >
                      {compendiumUnlocked ? "🔓 COMPENDIO (editable)" : "🔒 COMPENDIO (bloqueado)"}
                    </button>
                  ) : (
                    <span class="cpr-browser-chip" title="Importa este ítem desde el compendio para editarlo">
                      COMPENDIO (solo lectura)
                    </span>
                  )
                ) : null}
                {chips.map((c) => (
                  <span key={c} class="cpr-browser-chip">
                    {c}
                  </span>
                ))}
                {doc.parentId && Boolean(sys.installedItems?.allowed) ? (
                  <button
                    type="button"
                    class="cpr-btn"
                    style={{ fontSize: "11px", padding: "2px 8px" }}
                    onClick={() =>
                      api.ui.openModal({
                        id: `cpr-manage-installed-${doc.id}`,
                        title: `Manage Installed: ${doc.name}`,
                        component: ManageInstalledDialog,
                        initialWidth: 460,
                        props: {
                          actorId: doc.parentId!,
                          targetId: doc.id,
                        },
                      })
                    }
                  >
                    Manage Installed ({sys.installedItems?.usedSlots ?? 0}/{sys.installedItems?.slots ?? 0})
                  </button>
                ) : null}
              </div>
              {hasPrice ? (
                <div class="item-header-price">
                  <span class="item-header-price-value">{priceMarket} {currencyLabel}</span>
                  <span class="item-header-price-category">
                    ({getPriceCategory(priceMarket)})
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div class="item-bottom-pane">
          <div class="item-bottom-tabs-section">
            <nav class="navtabs-item cpr-tabs nav text-semi">
              <div class="tab-pink-underlay">
                <a
                  class={`tab-label text-small tab-indent${activeTab === "description" ? " active" : ""}`}
                  onClick={() => setActiveTab("description")}
                >
                  Description
                </a>
              </div>
              <div class="tab-pink-underlay">
                <a
                  class={`tab-label text-small tab-indent${activeTab === "settings" ? " active" : ""}`}
                  onClick={() => setActiveTab("settings")}
                >
                  Settings
                </a>
              </div>
              {hasEffects ? (
                <div class="tab-pink-underlay">
                  <a
                    class={`tab-label text-small tab-indent${activeTab === "effects" ? " active" : ""}`}
                    onClick={() => setActiveTab("effects")}
                  >
                    Effects
                  </a>
                </div>
              ) : null}
            </nav>
          </div>

          <div class="item-bottom-content-section">
            {activeTab === "description" ? (
              <div class="tab item-description-grid active">
                <div class="item-description-tab">
                  <div class="item-description-section" style={{ padding: "0.5rem" }}>
                    <div
                      class="flexrow"
                      style={{ justifyContent: "flex-end", marginBottom: "0.4rem" }}
                    >
                      <button
                        type="button"
                        class="cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
                        onClick={() => setEditingDesc((v) => !v)}
                      >
                        {editingDesc ? "Vista previa" : "Editar"}
                      </button>
                    </div>
                    {editingDesc ? (
                      <textarea
                        style={{
                          width: "100%",
                          minHeight: "14rem",
                          resize: "vertical",
                          padding: "0.5rem",
                        }}
                        value={sys.description?.value ?? ""}
                        placeholder="Descripción del objeto..."
                        onChange={(e) =>
                          void patchSystem({
                            description: {
                              ...(sys.description ?? {}),
                              value: (e.currentTarget as HTMLTextAreaElement).value,
                            },
                          })
                        }
                      />
                    ) : sys.description?.value ? (
                      <div
                        class="cpr-m3-item-desc"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeItemDescriptionHtml(String(sys.description.value)),
                        }}
                      />
                    ) : (
                      <div class="cpr-m3-empty">Sin descripción.</div>
                    )}
                  </div>
                </div>
              </div>
            ) : null}

            {activeTab === "settings" ? (
              <div class="tab item-settings-grid active">
                <ItemSettings
                  name={doc.name}
                  type={itemType}
                  system={sys}
                  onRename={(n) => void handleRename(n)}
                  onPatch={(p) => void patchSystem(p)}
                />
              </div>
            ) : null}

            {activeTab === "effects" && hasEffects ? (
              <div class="tab item-effects-grid active" style={{ padding: "0.5rem" }}>
                <div class="flexrow" style={{ gap: "1rem", alignItems: "center", marginBottom: "0.5rem" }}>
                  <label class="text-semi">
                    <input
                      type="checkbox"
                      checked={Boolean(sys.revealed)}
                      onChange={() => void patchSystem({ revealed: !sys.revealed })}
                    />{" "}
                    Reveal Effects
                  </label>
                  <label class="text-semi">
                    Usage:{" "}
                    <select
                      value={sys.usage ?? getAllowedUsage(itemType)[0] ?? "toggled"}
                      onChange={(e) =>
                        void patchSystem({
                          usage: (e.currentTarget as HTMLSelectElement).value,
                        })
                      }
                    >
                      {getAllowedUsage(itemType).map((usageOpt) => (
                        <option key={usageOpt} value={usageOpt}>
                          {usageOpt === "snorted"
                            ? "Snorted / Consumed"
                            : usageOpt.charAt(0).toUpperCase() + usageOpt.slice(1)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div class="text-small" style={{ opacity: 0.75, marginBottom: "0.6rem" }}>
                  <CprIcon name="bolt" /> Active Effects attached to this item are
                  applied according to the selected Usage rule.
                </div>
                {(() => {
                  const itemEffects = readAllEffectsFromFlags(doc);
                  const writeItemEffects = async (nextEffects: CprActiveEffect[]) => {
                    const prevCpr = (doc.flags?.cpr as Record<string, unknown> | undefined) ?? {};
                    await writeDoc({
                      flags: {
                        ...(doc.flags ?? {}),
                        cpr: {
                          ...prevCpr,
                          effects: nextEffects,
                        },
                      },
                    });
                  };
                  return (
                    <div>
                      <div class="flexrow" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
                        <span class="text-semi">Effects ({itemEffects.length})</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (api.ui.openModal) {
                              api.ui.openModal({
                                id: `cpr-item-effect-new-${doc.id}`,
                                title: `New Effect — ${doc.name}`,
                                component: EffectsEditorModal,
                                initialWidth: 520,
                                props: {
                                  onSave: async (created: CprActiveEffect) => {
                                    await writeItemEffects([...itemEffects, created]);
                                  },
                                },
                              });
                            } else {
                              void writeItemEffects([
                                ...itemEffects,
                                {
                                  id: `eff-${Math.random().toString(36).slice(2, 10)}`,
                                  name: "New Effect",
                                  disabled: false,
                                  changes: [],
                                },
                              ]);
                            }
                          }}
                        >
                          <CprIcon name="plus" size={11} /> Create Effect
                        </button>
                      </div>
                      {itemEffects.length === 0 ? (
                        <div class="text-small" style={{ opacity: 0.7 }}>
                          No Active Effects on this item.
                        </div>
                      ) : (
                        <ol class="effects-list">
                          {itemEffects.map((ef) => (
                            <li key={`${doc.id}-${ef.id}`} class="item effect flexrow">
                              <div class="effect-name flexrow">
                                <div class="effect-item">
                                  <span class="text-semi">{ef.name}</span>
                                  {ef.disabled ? (
                                    <span class="text-pill" style={{ marginLeft: "0.35rem" }}>
                                      Disabled
                                    </span>
                                  ) : null}
                                  <br />
                                  {ef.changes.length > 0 ? (
                                    ef.changes.map((ch, idx) => (
                                      <span key={idx} class="text-pill">
                                        {ch.key} ({ch.mode}): {String(ch.value)}
                                      </span>
                                    ))
                                  ) : (
                                    <span>(No bonuses configured)</span>
                                  )}
                                </div>
                              </div>
                              <div class="effect-actions text-padding-right-smallest">
                                <span class="cpr-inline-actions">
                                  <a
                                    class="effect-control"
                                    title="Edit effect"
                                    onClick={() => {
                                      api.ui.openModal?.({
                                        id: `cpr-item-effect-edit-${doc.id}-${ef.id}`,
                                        title: `Edit Effect — ${ef.name}`,
                                        component: EffectsEditorModal,
                                        initialWidth: 520,
                                        props: {
                                          effect: ef,
                                          onSave: async (updated: CprActiveEffect) => {
                                            await writeItemEffects(
                                              itemEffects.map((x) =>
                                                x.id === updated.id ? updated : x,
                                              ),
                                            );
                                          },
                                        },
                                      });
                                    }}
                                  >
                                    <CprIcon name="edit" size={12} />
                                  </a>
                                  <a
                                    class="effect-control"
                                    title="Copy effect"
                                    onClick={() =>
                                      void writeItemEffects([
                                        ...itemEffects,
                                        {
                                          ...ef,
                                          id: `eff-${Math.random().toString(36).slice(2, 10)}`,
                                          name: `${ef.name} (Copy)`,
                                          changes: ef.changes.map((c) => ({ ...c })),
                                        },
                                      ])
                                    }
                                  >
                                    <CprIcon name="copy" size={12} />
                                  </a>
                                  <a
                                    class="effect-control"
                                    title={ef.disabled ? "Enable effect" : "Disable effect"}
                                    onClick={() =>
                                      void writeItemEffects(
                                        itemEffects.map((x) =>
                                          x.id === ef.id ? { ...x, disabled: !x.disabled } : x,
                                        ),
                                      )
                                    }
                                  >
                                    <CprIcon
                                      name={ef.disabled ? "circle" : "circle-check"}
                                      size={12}
                                    />
                                  </a>
                                  <a
                                    class="effect-control"
                                    title="Delete effect"
                                    onClick={() =>
                                      void writeItemEffects(
                                        itemEffects.filter((x) => x.id !== ef.id),
                                      )
                                    }
                                  >
                                    <CprIcon name="trash" size={12} />
                                  </a>
                                </span>
                              </div>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  );
                })()}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
