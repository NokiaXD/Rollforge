import type { Document } from "@rollforge/protocol";
import { getApi, h, useCallback, useEffect, useState } from "../../host";
import type { CprItemType } from "../../shared/datamodels";
import { CprIcon } from "../character/CprIcon";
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

export function ItemSheet({ documentId }: { documentId: string }) {
  const api = getApi();
  const [doc, setDoc] = useState<Document<Record<string, any>> | null>(() =>
    api.documents.get<Document<Record<string, any>>>(documentId),
  );
  const [activeTab, setActiveTab] = useState<"description" | "settings" | "effects">(
    "settings",
  );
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
      }
    },
    [api, compendiumUnlocked, doc, isGM],
  );

  const patchSystem = useCallback(
    async (patch: Record<string, unknown>) => {
      if (!doc) return;
      try {
        setError(null);
        await writeDoc({ system: { ...(doc.system ?? {}), ...patch } });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update item");
      }
    },
    [doc, writeDoc],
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
  const hasEffects = "reveal" in sys || "usage" in sys;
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
                    <textarea
                      style={{
                        width: "100%",
                        minHeight: "14rem",
                        resize: "vertical",
                        padding: "0.5rem",
                      }}
                      value={sys.description?.value ?? ""}
                      placeholder="Item description..."
                      onChange={(e) =>
                        void patchSystem({
                          description: {
                            ...(sys.description ?? {}),
                            value: (e.currentTarget as HTMLTextAreaElement).value,
                          },
                        })
                      }
                    />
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
                      checked={Boolean(sys.reveal)}
                      onChange={() => void patchSystem({ reveal: !sys.reveal })}
                    />{" "}
                    Reveal Effects
                  </label>
                  <label class="text-semi">
                    Usage:{" "}
                    <select
                      value={sys.usage ?? "equipped"}
                      onChange={(e) =>
                        void patchSystem({
                          usage: (e.currentTarget as HTMLSelectElement).value,
                        })
                      }
                    >
                      <option value="equipped">Equipped</option>
                      <option value="carried">Carried</option>
                      <option value="installed">Installed</option>
                      <option value="rezzed">Rezzed</option>
                      <option value="toggled">Toggled</option>
                      <option value="snorted">Snorted / Consumed</option>
                    </select>
                  </label>
                </div>
                <div class="text-small" style={{ opacity: 0.75 }}>
                  <CprIcon name="effects" /> Active Effects attached to this item are
                  applied according to the selected Usage rule.
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
