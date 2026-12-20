import type { Document } from "@rollforge/protocol";
import { h, useState } from "../../host";
import type { CprItemType } from "../../shared/datamodels";
import { CprIcon } from "./CprIcon";

const INVENTORY_CATEGORIES: Array<{
  type: CprItemType;
  label: string;
  middleCol?: string;
  equippable?: boolean;
}> = [
  { type: "cpr-weapon", label: "Weapons", middleCol: "Ammo", equippable: true },
  { type: "cpr-armor", label: "Armor", middleCol: "Stats", equippable: true },
  { type: "cpr-ammo", label: "Ammo", middleCol: "Amount" },
  { type: "cpr-cyberware", label: "Cyberware" },
  { type: "cpr-cyberdeck", label: "Cyberdecks", middleCol: "Slots", equippable: true },
  { type: "cpr-program", label: "Programs" },
  { type: "cpr-gear", label: "Gear", middleCol: "Amount", equippable: true },
  { type: "cpr-clothing", label: "Clothing", middleCol: "Amount", equippable: true },
  { type: "cpr-drug", label: "Drugs", middleCol: "Amount" },
  { type: "cpr-item-upgrade", label: "Upgrades" },
  { type: "cpr-vehicle", label: "Vehicles" },
  { type: "cpr-netarch", label: "Net Architectures", middleCol: "Floors" },
];

export interface GearTabProps {
  itemsByType: Record<string, readonly Document[]>;
  filterText: string;
  onCreateItem: (type: CprItemType) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onEquipItem: (itemId: string, equipped: "owned" | "carried" | "equipped") => Promise<void>;
  onOpenItem: (itemId: string) => void;
}

export function GearTab({
  itemsByType,
  filterText,
  onCreateItem,
  onDeleteItem,
  onEquipItem,
  onOpenItem,
}: GearTabProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const normalizedFilter = filterText.trim().toLowerCase();

  const toggleSection = (type: string) => {
    setCollapsed((prev) => ({ ...prev, [type]: !prev[type] }));
  };

  const renderMiddleCell = (type: CprItemType, item: Document) => {
    const sys = item.system as Record<string, unknown>;
    if (type === "cpr-weapon") {
      const isRanged = Boolean(sys["isRanged"]);
      const mag = sys["magazine"] as { value?: number; max?: number } | undefined;
      return isRanged && mag ? `${mag.value ?? 0}/${mag.max ?? 0}` : "Melee";
    }
    if (type === "cpr-armor") {
      const head = sys["headLocation"] as { sp?: number; ablation?: number } | undefined;
      const body = sys["bodyLocation"] as { sp?: number; ablation?: number } | undefined;
      const parts: string[] = [];
      if (sys["isHeadLocation"] && head) {
        parts.push(`H:${Math.max(0, (head.sp ?? 0) - (head.ablation ?? 0))}`);
      }
      if (sys["isBodyLocation"] && body) {
        parts.push(`B:${Math.max(0, (body.sp ?? 0) - (body.ablation ?? 0))}`);
      }
      if (sys["isShield"]) {
        const shield = sys["shieldHitPoints"] as { value?: number; max?: number } | undefined;
        parts.push(`S:${shield?.value ?? 0}/${shield?.max ?? 0}`);
      }
      return parts.join(" ");
    }
    if (type === "cpr-cyberdeck") {
      const installed = sys["installedItems"] as { usedSlots?: number; slots?: number } | undefined;
      return `${installed?.usedSlots ?? 0}/${installed?.slots ?? 0}`;
    }
    if (type === "cpr-netarch") {
      const floors = sys["floors"] as unknown[] | undefined;
      return String(floors?.length ?? 0);
    }
    if (
      type === "cpr-ammo" ||
      type === "cpr-gear" ||
      type === "cpr-clothing" ||
      type === "cpr-drug"
    ) {
      return String(sys["amount"] ?? 1);
    }
    return "";
  };

  return (
    <div class="gear-tab-data">
      <ol class="items-list">
        {INVENTORY_CATEGORIES.map((cat) => {
          const isCollapsed = Boolean(collapsed[cat.type]);
          const list = (itemsByType[cat.type] ?? [])
            .filter(
              (item) =>
                !normalizedFilter || item.name.toLowerCase().includes(normalizedFilter),
            )
            .sort((a, b) => a.name.localeCompare(b.name));

          return (
            <div key={cat.type} class="collapsible">
              <li class="items-header flexrow collapsible">
                <span
                  class="item-name gear-name gear-section-header text-nowrap expand-button"
                  onClick={() => toggleSection(cat.type)}
                  title="Toggle category"
                >
                  {cat.label} ({list.length}){" "}
                  <CprIcon name={isCollapsed ? "plus" : "minus"} size={10} />
                </span>
                {cat.middleCol ? (
                  <span class="item-detail gear-amount gear-section-header text-nowrap">
                    {cat.middleCol}
                  </span>
                ) : null}
                <span class="item-detail gear-data gear-section-header text-nowrap">
                  Data
                </span>
                <span class="item-detail gear-actions gear-section-header text-nowrap">
                  Actions{" "}
                  <a
                    class="item-create"
                    title={`Create ${cat.label}`}
                    onClick={() => void onCreateItem(cat.type)}
                  >
                    <CprIcon name="circle-plus" size={12} />
                  </a>
                </span>
              </li>

              {!isCollapsed ? (
                <ol class="items-list">
                  {list.map((item) => {
                    const sys = item.system as Record<string, unknown>;
                    const equippedState = String(sys["equipped"] ?? "owned");
                    const isEquipped = equippedState === "equipped";
                    const price = (sys["price"] as { market?: number } | undefined)?.market;
                    const descObj = sys["description"] as { value?: string } | undefined;
                    const dataPreview =
                      price !== undefined
                        ? `${price} eb`
                        : (descObj?.value ?? "").replace(/<[^>]*>/g, "").slice(0, 40);

                    return (
                      <li
                        key={item.id}
                        class="item flexrow"
                        data-item-id={item.id}
                        data-item-category={cat.type}
                      >
                        <div class="item-name gear-name text-nowrap flexrow">
                          <a
                            class="name item-edit flex-center"
                            onClick={() => onOpenItem(item.id)}
                          >
                            {item.img ? (
                              <div class="item-thumb">
                                <img src={item.img} alt={item.name} />
                              </div>
                            ) : null}
                            {item.name}
                          </a>
                        </div>

                        {cat.middleCol ? (
                          <div class="gear-amount">{renderMiddleCell(cat.type, item)}</div>
                        ) : null}

                        <div class="item-detail gear-data text-nowrap" title={dataPreview}>
                          {dataPreview}
                        </div>

                        <div class="item-detail gear-actions text-nowrap">
                          {cat.equippable ? (
                            <a
                              class={`item-action${isEquipped ? " cpr-action-active" : ""}`}
                              title={isEquipped ? "Unequip (set carried)" : "Equip"}
                              onClick={() =>
                                void onEquipItem(
                                  item.id,
                                  isEquipped ? "carried" : "equipped",
                                )
                              }
                            >
                              <CprIcon name={isEquipped ? "equip" : "unequip"} size={12} />
                            </a>
                          ) : null}
                          <a
                            class="item-edit"
                            title="Open item"
                            onClick={() => onOpenItem(item.id)}
                          >
                            <CprIcon name="edit" size={12} />
                          </a>
                          <a
                            class="item-action"
                            title="Delete item"
                            onClick={() => void onDeleteItem(item.id)}
                          >
                            <CprIcon name="trash" size={12} />
                          </a>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              ) : null}
            </div>
          );
        })}
      </ol>
    </div>
  );
}
