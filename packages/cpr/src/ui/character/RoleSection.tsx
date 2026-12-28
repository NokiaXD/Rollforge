import type { Document } from "@rollforge/protocol";
import { h } from "../../host";
import type { CprRoleSystem } from "../../shared/datamodels";
import { CprIcon } from "./CprIcon";

export interface RoleSectionProps {
  roles: readonly Document<CprRoleSystem>[];
  activeRoleName?: string;
  onSetActiveRole?: (roleName: string) => void;
  onCreateRole: () => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onOpenItem: (itemId: string) => void;
  onRoleRoll: (role: Document<CprRoleSystem>, abilityIndex: number | null) => void;
}

export function RoleSection({
  roles,
  activeRoleName,
  onSetActiveRole,
  onCreateRole,
  onDeleteItem,
  onOpenItem,
  onRoleRoll,
}: RoleSectionProps) {
  return (
    <section class="cpr-m3-section">
      <div class="cpr-m3-section-head">
        <h3 class="cpr-m3-eyebrow">Roles ({roles.length})</h3>
        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
          onClick={() => void onCreateRole()}
        >
          <CprIcon name="plus" size={12} />
          <span>Nuevo rol</span>
        </button>
      </div>

      {roles.length === 0 ? (
        <div class="cpr-m3-empty">No tienes roles asignados todavía.</div>
      ) : (
        <div class="cpr-m3-stack" style={{ gap: "0.6rem" }}>
          {roles.map((role) => {
            const abilities = role.system.abilities ?? [];
            const isPrimary = activeRoleName === role.name;
            return (
              <article key={role.id} class="cpr-m3-card cpr-m3-card--compact">
                <div class="cpr-m3-flex-between">
                  <div class="cpr-m3-flex-wrap">
                    <button
                      type="button"
                      class="cpr-m3-title-btn cpr-m3-title-btn--display"
                      onClick={() => onOpenItem(role.id)}
                    >
                      {role.name}
                    </button>
                    <span class="cpr-m3-badge cpr-m3-badge--primary">
                      Rango {role.system.rank ?? 0}
                    </span>
                    {role.system.mainRoleAbility ? (
                      <span class="cpr-m3-badge cpr-m3-badge--secondary">
                        {role.system.mainRoleAbility}
                      </span>
                    ) : null}
                  </div>
                  <div class="cpr-m3-row-actions">
                    {onSetActiveRole && !isPrimary ? (
                      <button
                        type="button"
                        class="cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
                        title="Marcar como rol principal en cabecera"
                        onClick={() => onSetActiveRole(role.name)}
                      >
                        <span>Activar</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      class="cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
                      onClick={() => onRoleRoll(role, null)}
                    >
                      <CprIcon name="dice" size={13} />
                      <span>Tirar</span>
                    </button>
                    <button
                      type="button"
                      class="cpr-m3-icon-btn"
                      title={`Editar ${role.name}`}
                      aria-label={`Editar ${role.name}`}
                      onClick={() => onOpenItem(role.id)}
                    >
                      <CprIcon name="edit" size={14} />
                    </button>
                    <button
                      type="button"
                      class="cpr-m3-icon-btn cpr-m3-icon-btn--danger"
                      title={`Eliminar ${role.name}`}
                      aria-label={`Eliminar ${role.name}`}
                      onClick={() => void onDeleteItem(role.id)}
                    >
                      <CprIcon name="trash" size={14} />
                    </button>
                  </div>
                </div>

                {abilities.length > 0 ? (
                  <div class="cpr-m3-list-card" style={{ background: "var(--rf-surface-low)" }}>
                    {abilities.map((ab, idx) => (
                      <div key={ab.name + idx} class="cpr-m3-list-row">
                        <div class="cpr-m3-row-main">
                          <span style={{ fontWeight: 600 }}>{ab.name}</span>
                          <span class="cpr-m3-badge">Rango {ab.rank ?? 0}</span>
                        </div>
                        <button
                          type="button"
                          class="cpr-m3-roll-pill"
                          onClick={() => onRoleRoll(role, idx)}
                        >
                          <CprIcon name="dice" size={12} />
                          <span>+{ab.rank ?? 0}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
