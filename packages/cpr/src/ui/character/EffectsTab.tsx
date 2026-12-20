import type { Document } from "@rollforge/protocol";
import { h } from "../../host";
import type { CprActiveEffect, CprCharacterSystem } from "../../shared/datamodels";
import { CprIcon } from "./CprIcon";

export interface EffectsTabProps {
  actor: Document<CprCharacterSystem>;
  items: readonly Document[];
  onToggleActorEffect: (effectId: string) => Promise<void>;
  onDeleteActorEffect: (effectId: string) => Promise<void>;
  onCreateActorEffect: () => Promise<void>;
}

interface EffectEntry {
  effect: CprActiveEffect;
  sourceName: string;
  isOwn: boolean;
}

export function EffectsTab({
  actor,
  items,
  onToggleActorEffect,
  onDeleteActorEffect,
  onCreateActorEffect,
}: EffectsTabProps) {
  const actorEffects: EffectEntry[] = (actor.system.effects ?? []).map((effect) => ({
    effect,
    sourceName: actor.name,
    isOwn: true,
  }));

  const itemEffects: EffectEntry[] = [];
  for (const item of items) {
    const sys = item.system as { effects?: CprActiveEffect[] } | undefined;
    if (!sys?.effects) continue;
    for (const effect of sys.effects) {
      itemEffects.push({
        effect,
        sourceName: item.name,
        isOwn: false,
      });
    }
  }

  const allEntries = [...actorEffects, ...itemEffects];
  const activeEntries = allEntries.filter((e) => !e.effect.disabled);
  const inactiveEntries = allEntries.filter((e) => e.effect.disabled);

  const renderSection = (title: string, entries: EffectEntry[]) => (
    <div>
      <li class="effects-category flexrow item-header collapsible expand-button">
        <span class="effect-name">
          {title} ({entries.length})
        </span>
        <span class="effect-source text-semi">Source</span>
        <span class="effect-actions text-semi text-padding-right-smallest">Actions</span>
      </li>
      {entries.map(({ effect, sourceName, isOwn }) => (
        <li key={`${sourceName}-${effect.id}`} class="item effect flexrow">
          <div class="effect-name flexrow">
            <div class="effect-item">
              <span class="text-semi">{effect.name}</span>
              <br />
              {effect.changes.length > 0 ? (
                effect.changes.map((ch, idx) => (
                  <span key={idx} class="text-pill">
                    {ch.key}: {ch.value}
                  </span>
                ))
              ) : (
                <span>(No bonuses configured)</span>
              )}
            </div>
          </div>
          <div class="effect-source">{sourceName}</div>
          <div class="effect-actions text-padding-right-smallest">
            {isOwn ? (
              <span class="cpr-inline-actions">
                <a
                  class="effect-control"
                  title={effect.disabled ? "Enable effect" : "Disable effect"}
                  onClick={() => void onToggleActorEffect(effect.id)}
                >
                  <CprIcon
                    name={effect.disabled ? "circle" : "circle-check"}
                    size={12}
                  />
                </a>
                <a
                  class="effect-control"
                  title="Delete effect"
                  onClick={() => void onDeleteActorEffect(effect.id)}
                >
                  <CprIcon name="trash" size={12} />
                </a>
              </span>
            ) : null}
          </div>
        </li>
      ))}
    </div>
  );

  return (
    <ol class="effects-list">
      {renderSection("Active Effects", activeEntries)}
      {renderSection("Inactive Effects", inactiveEntries)}
      <br />
      <div class="item-controls effect-controls">
        <a
          class="effect-control"
          title="Create a new Active Effect"
          onClick={() => void onCreateActorEffect()}
        >
          <CprIcon name="plus" size={12} /> Create Effect
        </a>
      </div>
    </ol>
  );
}
