import type { Document } from "@rollforge/protocol";
import { h, useState } from "../../host";
import type {
  CprCharacterSystem,
  CprCyberwareSystem,
  CprItemType,
  CprSkillSystem,
} from "../../shared/datamodels";
import { CyberwareTab } from "./CyberwareTab";
import { EffectsTab } from "./EffectsTab";
import { GearTab } from "./GearTab";
import { SkillsTab } from "./SkillsTab";

export type RightTabId = "skills" | "gear" | "cyberware" | "effects";

export interface RightPaneProps {
  actor: Document<CprCharacterSystem>;
  items: readonly Document[];
  itemsByType: Record<string, readonly Document[]>;
  filterText: string;
  onUpdateItem: (itemId: string, systemPatch: Record<string, unknown>) => Promise<void>;
  onCreateItem: (type: CprItemType, name?: string, systemPatch?: Record<string, unknown>) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onEquipItem: (itemId: string, equipped: "owned" | "carried" | "equipped") => Promise<void>;
  onInstallCyberware: (cyberwareId: string, parentId?: string) => Promise<void>;
  onUninstallCyberware: (cyberwareId: string, parentId?: string) => Promise<void>;
  onToggleActorEffect: (effectId: string) => Promise<void>;
  onDeleteActorEffect: (effectId: string) => Promise<void>;
  onCreateActorEffect: () => Promise<void>;
  onOpenItem: (itemId: string) => void;
  onRollPreview: (title: string, formula: string) => void;
}

const RIGHT_TABS: Array<{ id: RightTabId; label: string }> = [
  { id: "skills", label: "Skills" },
  { id: "gear", label: "Gear" },
  { id: "cyberware", label: "Cyberware" },
  { id: "effects", label: "Effects" },
];

export function RightPane(props: RightPaneProps) {
  const [activeTab, setActiveTab] = useState<RightTabId>("skills");

  const skills = (props.itemsByType["cpr-skill"] ?? []) as readonly Document<CprSkillSystem>[];
  const cyberwareItems = (props.itemsByType["cpr-cyberware"] ?? []) as readonly Document<CprCyberwareSystem>[];

  return (
    <div class="right-pane">
      <div class="right-tabs-section text-normal">
        <nav class="navtabs-right cpr-tabs nav">
          {RIGHT_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <div
                key={tab.id}
                class={`tab-pink-underlay${isActive ? " cpr-tab-underlay-active" : ""}`}
              >
                <a
                  class={`${tab.id}-tab tab-label text-semi tab-indent${isActive ? " active" : ""}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.label}
                </a>
              </div>
            );
          })}
        </nav>
      </div>

      <div class="right-content-section">
        {activeTab === "skills" ? (
          <div class="tab skills-tab active">
            <SkillsTab
              actor={props.actor}
              skills={skills}
              filterText={props.filterText}
              onUpdateItem={props.onUpdateItem}
              onDeleteItem={props.onDeleteItem}
              onCreateSkill={(category) =>
                props.onCreateItem("cpr-skill", "Custom Skill", {
                  category,
                  core: false,
                  stat: "int",
                  level: 0,
                })
              }
              onOpenItem={props.onOpenItem}
              onRollPreview={props.onRollPreview}
            />
          </div>
        ) : null}

        {activeTab === "gear" ? (
          <div class="tab gear-tab active">
            <GearTab
              itemsByType={props.itemsByType}
              filterText={props.filterText}
              onCreateItem={(type) => props.onCreateItem(type)}
              onDeleteItem={props.onDeleteItem}
              onEquipItem={props.onEquipItem}
              onOpenItem={props.onOpenItem}
            />
          </div>
        ) : null}

        {activeTab === "cyberware" ? (
          <div class="tab cyberware-tab active">
            <CyberwareTab
              actor={props.actor}
              cyberwareItems={cyberwareItems}
              filterText={props.filterText}
              onInstallCyberware={props.onInstallCyberware}
              onUninstallCyberware={props.onUninstallCyberware}
              onOpenItem={props.onOpenItem}
            />
          </div>
        ) : null}

        {activeTab === "effects" ? (
          <div class="tab effects-tab active">
            <EffectsTab
              actor={props.actor}
              items={props.items}
              onToggleActorEffect={props.onToggleActorEffect}
              onDeleteActorEffect={props.onDeleteActorEffect}
              onCreateActorEffect={props.onCreateActorEffect}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
