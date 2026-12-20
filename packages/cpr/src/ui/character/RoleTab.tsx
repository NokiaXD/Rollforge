import type { Document } from "@rollforge/protocol";
import { h } from "../../host";
import type { CprRoleSystem } from "../../shared/datamodels";
import { CprIcon } from "./CprIcon";

export interface RoleTabProps {
  roles: readonly Document<CprRoleSystem>[];
  onUpdateItem: (itemId: string, systemPatch: Record<string, unknown>) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onCreateRole: () => Promise<void>;
  onOpenItem: (itemId: string) => void;
  onRollPreview: (title: string, formula: string) => void;
}

export function RoleTab({
  roles,
  onUpdateItem,
  onDeleteItem,
  onCreateRole,
  onOpenItem,
  onRollPreview,
}: RoleTabProps) {
  const sortedRoles = [...roles].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div class="role-tab-content">
      <div class="role-section">
        {sortedRoles.length === 0 ? (
          <div class="cpr-role-empty">
            <span>No roles assigned to this character.</span>{" "}
            <a class="cpr-add-link" onClick={() => void onCreateRole()}>
              <CprIcon name="circle-plus" size={12} /> Add Role
            </a>
          </div>
        ) : (
          sortedRoles.map((role) => (
            <div key={role.id} class="role-item">
              <ol class="items-list role-list">
                <div class="collapsible">
                  <li class="item items-header flexrow" data-item-id={role.id}>
                    <span class="item-name role-name text-nowrap text-padding-left-smallest">
                      <a class="item-edit" onClick={() => onOpenItem(role.id)}>
                        {role.name} Abilities
                      </a>{" "}
                      <a
                        class="item-action"
                        title="Delete role"
                        onClick={() => void onDeleteItem(role.id)}
                      >
                        <CprIcon name="trash" size={11} />
                      </a>
                    </span>
                    <span class="item-detail role-rank text-nowrap">Mod</span>
                    <span class="item-detail role-rank text-nowrap text-right">Rank</span>
                  </li>

                  <ol class="items-list">
                    <li class="item flexrow" data-item-id={role.id}>
                      <div class="item-name role-name flexrow text-nowrap">
                        {role.system.hasRoll ? (
                          <a
                            class="rollable ability-name text-semi"
                            onClick={() =>
                              onRollPreview(
                                role.system.mainRoleAbility || role.name,
                                `1d10 + Rank (${role.system.rank})`,
                              )
                            }
                          >
                            <CprIcon name="diamond" size={10} />{" "}
                            {role.system.mainRoleAbility || role.name}:
                          </a>
                        ) : (
                          <span class="text-semi ability-name">
                            {role.system.mainRoleAbility || role.name}:
                          </span>
                        )}
                      </div>
                      <div class="item-detail ability-rank text-nowrap zero-not-visible">0</div>
                      <div class="item-detail ability-rank text-nowrap">
                        <input
                          class="number ability-input"
                          type="number"
                          value={String(role.system.rank)}
                          onChange={(e) => {
                            const next = Number.parseInt(
                              (e.currentTarget as HTMLInputElement).value,
                              10,
                            );
                            if (Number.isFinite(next) && next !== role.system.rank) {
                              void onUpdateItem(role.id, { rank: next });
                            }
                          }}
                        />
                      </div>
                    </li>

                    {[...role.system.abilities]
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((ab, idx) => (
                        <li key={`${ab.name}-${idx}`} class="item flexrow" data-item-id={role.id}>
                          <div class="item-name role-name flexrow text-nowrap">
                            {ab.hasRoll ? (
                              <a
                                class="rollable ability-name subskill"
                                onClick={() =>
                                  onRollPreview(
                                    ab.name,
                                    `1d10 + ${ab.rank}`,
                                  )
                                }
                              >
                                <CprIcon name="diamond" size={10} /> {ab.name}:
                              </a>
                            ) : (
                              <span class="ability-name text-padding-left-massive">
                                {ab.name}:
                              </span>
                            )}
                          </div>
                          <div class="item-detail ability-rank text-nowrap zero-not-visible">0</div>
                          <div class="item-detail ability-rank text-nowrap">{ab.rank}</div>
                        </li>
                      ))}
                  </ol>
                </div>
              </ol>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
