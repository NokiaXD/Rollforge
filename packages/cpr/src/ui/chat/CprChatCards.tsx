import type { ClientChatCardProps } from "@rollforge/extension-api";
import { h, useState } from "../../host";
import type {
  CprChatDamageCardData,
  CprChatRollCardData,
  CprHitLocation,
} from "../../shared/rolls";

function getDieIconPath(
  val: number,
  idx: number,
  data: CprChatRollCardData,
): string {
  const clamped = data.isD10
    ? Math.max(1, Math.min(10, Math.round(val)))
    : Math.max(1, Math.min(6, Math.round(val)));

  if (data.isD10) {
    if (idx === 0 && clamped === 10) {
      return "icons/dice/red/d10_10_preem.svg";
    }
    if (idx === 0 && clamped === 1) {
      return "icons/dice/red/d10_1_fail.svg";
    }
    if (idx === 1 && data.isCritSuccess && clamped === 10) {
      return "icons/dice/black/d10_10_preem.svg";
    }
    if (idx === 1 && data.isCritFailure && clamped === 1) {
      return "icons/dice/black/d10_1_fail.svg";
    }
    const color = idx === 0 ? "red" : "black";
    return `icons/dice/${color}/d10_${clamped}.svg`;
  }

  if (data.rollKind === "damage" && clamped === 6) {
    return "icons/dice/red/d6_6_preem.svg";
  }
  return `icons/dice/red/d6_${clamped}.svg`;
}

export function CprRollChatCard({ api, message }: ClientChatCardProps) {
  const data = message.card?.data as unknown as CprChatRollCardData | undefined;
  const [location, setLocation] = useState<CprHitLocation>("body");
  const [halfSp, setHalfSp] = useState(false);
  const [applying, setApplying] = useState(false);

  if (!data) return null;

  const isDamage = data.rollKind === "damage";
  const isCritSuccess = data.isCritSuccess;
  const isCritFailure = data.isCritFailure;

  const totalClass = isCritSuccess
    ? "cpr-crit-success"
    : isCritFailure
      ? "cpr-crit-failure"
      : data.success === true
        ? "roll-success"
        : data.success === false
          ? "roll-failure"
          : "";

  const handleApplyDamage = async () => {
    if (!api.rpc) {
      api.ui.notify("Server RPC unavailable.");
      return;
    }
    const targetedIds = api.scene.targetedTokenIds?.() ?? [];
    const targetIds = targetedIds.length > 0 ? targetedIds : (api.scene.selectedTokenIds?.() ?? []);
    if (targetIds.length === 0) {
      api.ui.notify("Target or select at least one token to apply damage.");
      return;
    }
    const sceneId = api.context.sceneId ?? undefined;
    setApplying(true);
    try {
      for (const tokenId of targetIds) {
        await api.rpc.call("cpr:applyDamage", {
          targetTokenId: tokenId,
          ...(sceneId ? { sceneId } : {}),
          damage: data.total,
          location,
          halfSp,
          sourceName: data.sourceName || data.title,
          criticalInjury: Boolean(data.criticalInjury),
        });
      }
    } catch (err) {
      api.ui.notify(err instanceof Error ? err.message : "Failed to apply damage.");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div class="cpr-chat-card rollcard">
      <div class="rollcard-top">
        <div class="rollcard-subtitle">
          <span class="rollcard-subtitle-center text-semi">{data.title}</span>
          {data.subtitle ? (
            <span class="rollcard-subtitle-2-center">{data.subtitle}</span>
          ) : null}
        </div>
      </div>

      <div class={data.isD10 ? "d10-rollcard-data" : "d6-rollcard-data"}>
        <div class={data.isD10 ? "d10-dice-div" : "d6-dice-div"}>
          {data.diceValues.map((val, idx) => {
            const relPath = getDieIconPath(val, idx, data);
            const iconUrl = api.assets?.url(relPath);
            if (iconUrl) {
              return (
                <img
                  key={idx}
                  src={iconUrl}
                  alt={String(val)}
                  title={String(val)}
                  class="cpr-die-svg"
                />
              );
            }
            return (
              <span
                key={idx}
                class={`cpr-die-badge${
                  data.isD10 && idx === 0 && val === 10
                    ? " cpr-crit-success"
                    : data.isD10 && idx === 0 && val === 1
                      ? " cpr-crit-failure"
                      : !data.isD10 && isDamage && val === 6
                        ? " cpr-crit-success"
                        : ""
                }`}
              >
                {val}
              </span>
            );
          })}
        </div>

        <div class={`${data.isD10 ? "d10-number-div" : "d6-number-div"} ${totalClass}`}>
          {data.total}
        </div>

        <div class={data.isD10 ? "d10-data-div" : "d6-data-div"}>
          <div class="cpr-roll-formula">{data.formula}</div>
          {data.modifiers.length > 0 ? (
            <div class="cpr-roll-mods">
              {data.modifiers.map((m, i) => (
                <span key={i} class="cpr-roll-mod-pill">
                  {m.label}: {m.value >= 0 ? `+${m.value}` : m.value}
                </span>
              ))}
            </div>
          ) : null}
          {isCritSuccess ? <div class="cpr-crit-success">CRITICAL SUCCESS (+1d10)</div> : null}
          {isCritFailure ? <div class="cpr-crit-failure">CRITICAL FAILURE (-1d10)</div> : null}
          {data.success !== undefined && data.targetNumber !== undefined ? (
            <div class={data.success ? "roll-success" : "roll-failure"}>
              {data.success ? "SUCCESS" : "FAILURE"} (vs {data.targetNumber})
            </div>
          ) : null}
          {data.criticalInjury ? (
            <div class="cpr-native-damage-crit">CRITICAL INJURY (2+ sixes!)</div>
          ) : null}
        </div>
      </div>

      {isDamage ? (
        <div class="cpr-native-damage cpr-damage-apply-bar">
          <select
            class="cpr-damage-select"
            value={location}
            onChange={(e) => setLocation((e.currentTarget as HTMLSelectElement).value as CprHitLocation)}
          >
            <option value="body">Body</option>
            <option value="head">Head (x2)</option>
            <option value="shield">Shield</option>
          </select>
          <label class="cpr-damage-check">
            <input
              type="checkbox"
              checked={halfSp}
              onChange={(e) => setHalfSp((e.currentTarget as HTMLInputElement).checked)}
            />
            Half SP
          </label>
          <button
            type="button"
            class="cpr-panel-btn cpr-apply-dmg-btn"
            disabled={applying}
            onClick={() => void handleApplyDamage()}
          >
            {applying ? "Applying..." : "Apply Damage"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function CprDamageAppliedChatCard({ message }: ClientChatCardProps) {
  const data = message.card?.data as unknown as CprChatDamageCardData | undefined;
  if (!data) return null;

  return (
    <div class="cpr-chat-card cpr-damage-result-card">
      <div class="cpr-damage-result-title">
        {data.targetActorName} — {data.location.toUpperCase()}
      </div>
      <div class="cpr-damage-result-body">
        <span>
          Raw: <strong>{data.rawDamage}</strong>
        </span>
        <span>
          SP: <strong>{data.effectiveSp}</strong>
          {data.halfSp ? " (half)" : ""}
        </span>
        <span>
          HP Damage: <strong class="roll-failure">{data.hpDamage}</strong>
        </span>
      </div>
      <div class="cpr-damage-result-meta">
        <span>
          HP: {data.hpBefore} → {data.hpAfter}
        </span>
        {data.spAblated > 0 ? (
          <span>
            Armor SP: {data.armorSpBefore} → {data.armorSpAfter} (-{data.spAblated})
          </span>
        ) : null}
        {data.criticalInjury ? (
          <span class="cpr-native-damage-crit">Critical Injury!</span>
        ) : null}
      </div>
    </div>
  );
}
