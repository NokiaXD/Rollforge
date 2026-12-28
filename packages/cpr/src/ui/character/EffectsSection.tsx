import type { Document } from "@rollforge/protocol";
import { h, useMemo } from "../../host";
import type { CprCharacterSystem } from "../../shared/datamodels";
import {
  areEffectActive,
  type CprActiveEffect,
  readAllEffectsFromFlags,
} from "../../shared/derived";
import { CprIcon } from "./CprIcon";

export interface EffectsSectionProps {
  actor: Document<CprCharacterSystem>;
  allItems: readonly Document[];
  onOpenItem: (itemId: string) => void;
  onCreateEffect: () => Promise<void>;
  onToggleEffect: (effectId: string) => Promise<void>;
  onEditEffect: (effect: CprActiveEffect) => void;
  onCopyEffect: (effectId: string) => Promise<void>;
  onDeleteEffect: (effectId: string) => Promise<void>;
}

function summarizeChanges(eff: CprActiveEffect): string {
  if (eff.changes.length === 0) return "Sin modificadores";
  return eff.changes
    .slice(0, 3)
    .map((c) => {
      const shortKey = c.key
        .replace(/^system\.stats\./, "")
        .replace(/^system\.derivedStats\./, "")
        .replace(/^bonuses\./, "")
        .replace(/^skills\./, "");
      const sign =
        c.mode === "ADD" && typeof c.value === "number" && c.value >= 0
          ? `+${c.value}`
          : String(c.value);
      return `${shortKey} (${sign})`;
    })
    .join(" · ");
}

export function EffectsSection({
  actor,
  allItems,
  onOpenItem,
  onCreateEffect,
  onToggleEffect,
  onEditEffect,
  onCopyEffect,
  onDeleteEffect,
}: EffectsSectionProps) {
  const actorEffects = readAllEffectsFromFlags(actor);

  const itemEffects = useMemo(() => {
    const allDocs: Document[] = [actor, ...allItems];
    const list: Array<{ item: Document; effect: CprActiveEffect; active: boolean }> = [];
    for (const item of allItems) {
      for (const ef of readAllEffectsFromFlags(item)) {
        const active = areEffectActive(item, ef, { actorId: actor.id, allDocs });
        list.push({ item, effect: ef, active });
      }
    }
    return list;
  }, [actor, allItems]);

  return (
    <div class="cpr-m3-stack">
      <section class="cpr-m3-section">
        <div class="cpr-m3-section-head">
          <h3 class="cpr-m3-eyebrow">
            Efectos del personaje ({actorEffects.length})
          </h3>
          <button
            type="button"
            class="cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
            onClick={() => void onCreateEffect()}
          >
            <CprIcon name="plus" size={12} />
            <span>Nuevo efecto</span>
          </button>
        </div>

        {actorEffects.length === 0 ? (
          <div class="cpr-m3-empty">
            No hay efectos personalizados en este personaje.
          </div>
        ) : (
          <div class="cpr-m3-list-card">
            {actorEffects.map((eff) => (
              <div key={eff.id} class="cpr-m3-list-row">
                <div class="cpr-m3-row-main">
                  <div class="cpr-m3-row-info">
                    <div class="cpr-m3-flex-wrap" style={{ gap: "0.35rem" }}>
                      <button
                        type="button"
                        class="cpr-m3-title-btn"
                        style={{ opacity: eff.disabled ? 0.55 : 1 }}
                        onClick={() => onEditEffect(eff)}
                      >
                        {eff.name}
                      </button>
                      <span
                        class={
                          eff.disabled
                            ? "cpr-m3-badge"
                            : "cpr-m3-badge cpr-m3-badge--success"
                        }
                      >
                        {eff.disabled ? "Pausado" : "Activo"}
                      </span>
                    </div>
                    <span class="cpr-m3-sub">{summarizeChanges(eff)}</span>
                  </div>
                </div>

                <div class="cpr-m3-row-actions">
                  <button
                    type="button"
                    class={
                      eff.disabled
                        ? "cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
                        : "cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
                    }
                    onClick={() => void onToggleEffect(eff.id)}
                  >
                    <CprIcon name={eff.disabled ? "eye" : "eye-slash"} size={12} />
                    <span>{eff.disabled ? "Activar" : "Pausar"}</span>
                  </button>
                  <button
                    type="button"
                    class="cpr-m3-icon-btn"
                    title="Editar efecto"
                    aria-label={`Editar ${eff.name}`}
                    onClick={() => onEditEffect(eff)}
                  >
                    <CprIcon name="edit" size={14} />
                  </button>
                  <button
                    type="button"
                    class="cpr-m3-icon-btn"
                    title="Duplicar efecto"
                    aria-label={`Duplicar ${eff.name}`}
                    onClick={() => void onCopyEffect(eff.id)}
                  >
                    <CprIcon name="copy" size={14} />
                  </button>
                  <button
                    type="button"
                    class="cpr-m3-icon-btn cpr-m3-icon-btn--danger"
                    title="Eliminar efecto"
                    aria-label={`Eliminar ${eff.name}`}
                    onClick={() => void onDeleteEffect(eff.id)}
                  >
                    <CprIcon name="trash" size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {itemEffects.length > 0 ? (
        <section class="cpr-m3-section">
          <h3 class="cpr-m3-eyebrow">
            Efectos de equipo, lesiones y cyberware ({itemEffects.length})
          </h3>
          <div class="cpr-m3-list-card">
            {itemEffects.map(({ item, effect, active }) => (
              <div key={`${item.id}-${effect.id}`} class="cpr-m3-list-row">
                <div class="cpr-m3-row-main">
                  <div class="cpr-m3-row-info">
                    <div class="cpr-m3-flex-wrap" style={{ gap: "0.35rem" }}>
                      <strong style={{ opacity: active ? 1 : 0.55 }}>
                        {effect.name}
                      </strong>
                      <span
                        class={
                          active
                            ? "cpr-m3-badge cpr-m3-badge--success"
                            : "cpr-m3-badge"
                        }
                      >
                        {active ? "Aplicado" : "Inactivo"}
                      </span>
                    </div>
                    <span class="cpr-m3-sub">
                      Origen: {item.name} · {summarizeChanges(effect)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  class="cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
                  onClick={() => onOpenItem(item.id)}
                >
                  <span>Ver ítem</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
