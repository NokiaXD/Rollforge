import type { Document } from "@rollforge/protocol";
import { h, useState } from "../../host";
import type {
  CprArmorSystem,
  CprCharacterSystem,
  CprCriticalInjurySystem,
  CprRoleSystem,
  CprWeaponSystem,
} from "../../shared/datamodels";
import { FightTab } from "./FightTab";
import { LifepathTab } from "./LifepathTab";
import { RoleTab } from "./RoleTab";

export type BottomTabId = "role" | "fight" | "lifepath";

export interface BottomPaneProps {
  actor: Document<CprCharacterSystem>;
  itemsByType: Record<string, readonly Document[]>;
  onUpdateActor: (patch: Partial<Document<CprCharacterSystem>>, recalc?: boolean) => Promise<void>;
  onUpdateItem: (itemId: string, systemPatch: Record<string, unknown>) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onCreateInjury: () => Promise<void>;
  onCreateRole: () => Promise<void>;
  onSetActiveArmor: (location: "head" | "body" | "shield", armorId: string) => Promise<void>;
  onOpenItem: (itemId: string) => void;
  onRollPreview: (title: string, formula: string) => void;
}

export function BottomPane(props: BottomPaneProps) {
  const [activeTab, setActiveTab] = useState<BottomTabId>("fight");
  const [fightState, setFightState] = useState<"Meatspace" | "Netspace">("Meatspace");

  const weapons = (props.itemsByType["cpr-weapon"] ?? []) as readonly Document<CprWeaponSystem>[];
  const armors = (props.itemsByType["cpr-armor"] ?? []) as readonly Document<CprArmorSystem>[];
  const injuries = (props.itemsByType["cpr-critical-injury"] ?? []) as readonly Document<CprCriticalInjurySystem>[];
  const roles = (props.itemsByType["cpr-role"] ?? []) as readonly Document<CprRoleSystem>[];
  const cyberdecks = props.itemsByType["cpr-cyberdeck"] ?? [];
  const programs = props.itemsByType["cpr-program"] ?? [];
  const hasCyberdeck = cyberdecks.some(
    (d) => (d.system as { equipped?: string }).equipped === "equipped",
  );

  return (
    <div class="bottom-pane">
      <div class="bottom-tabs-section text-normal">
        <nav class="navtabs-bottom cpr-tabs nav">
          <div class={`tab-pink-underlay${activeTab === "role" ? " cpr-tab-underlay-active" : ""}`}>
            <a
              class={`tab-label text-semi tab-indent${activeTab === "role" ? " active" : ""}`}
              onClick={() => setActiveTab("role")}
            >
              Role
            </a>
          </div>

          <div class={`tab-pink-underlay${activeTab === "fight" ? " cpr-tab-underlay-active" : ""}`}>
            <div
              class={`tab-label text-semi tab-indent${activeTab === "fight" ? " active" : ""}`}
              onClick={() => setActiveTab("fight")}
            >
              <div class="text-padding-right-smallest">
                <a>Fight</a>
              </div>
              {hasCyberdeck ? (
                <div class="text-padding-left-smaller">
                  (
                  <a
                    class={fightState === "Meatspace" ? "tab-highlight" : ""}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveTab("fight");
                      setFightState("Meatspace");
                    }}
                  >
                    Meat
                  </a>{" "}
                  |{" "}
                  <a
                    class={fightState === "Netspace" ? "tab-highlight" : ""}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveTab("fight");
                      setFightState("Netspace");
                    }}
                  >
                    Net
                  </a>
                  )
                </div>
              ) : null}
            </div>
          </div>

          <div
            class={`tab-pink-underlay${activeTab === "lifepath" ? " cpr-tab-underlay-active" : ""}`}
          >
            <a
              class={`tab-label text-semi tab-indent${activeTab === "lifepath" ? " active" : ""}`}
              onClick={() => setActiveTab("lifepath")}
            >
              Lifepath
            </a>
          </div>
        </nav>
      </div>

      <div class="bottom-content-section">
        {activeTab === "role" ? (
          <div class="tab role-tab active">
            <RoleTab
              roles={roles}
              onUpdateItem={props.onUpdateItem}
              onDeleteItem={props.onDeleteItem}
              onCreateRole={props.onCreateRole}
              onOpenItem={props.onOpenItem}
              onRollPreview={props.onRollPreview}
            />
          </div>
        ) : null}

        {activeTab === "fight" ? (
          <div class="tab fight-tab active">
            <FightTab
              actor={props.actor}
              fightState={hasCyberdeck ? fightState : "Meatspace"}
              weapons={weapons}
              armors={armors}
              criticalInjuries={injuries}
              cyberdecks={cyberdecks}
              programs={programs}
              onCreateInjury={props.onCreateInjury}
              onDeleteItem={props.onDeleteItem}
              onUpdateItem={props.onUpdateItem}
              onSetActiveArmor={props.onSetActiveArmor}
              onOpenItem={props.onOpenItem}
              onRollPreview={props.onRollPreview}
            />
          </div>
        ) : null}

        {activeTab === "lifepath" ? (
          <div class="tab lifepath-tab active">
            <LifepathTab actor={props.actor} onUpdateActor={props.onUpdateActor} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
