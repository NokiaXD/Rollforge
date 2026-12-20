import type { ClientPanelProps } from "@rollforge/extension-api";
import { h, useEffect, useState } from "../../host";
import {
  CPR_WORLD_SETTINGS_KEYS,
  DEFAULT_CPR_WORLD_SETTINGS,
  normalizeCprWorldSettings,
  type CprWorldSettings,
} from "../../shared/settings";

export function CprSettingsPanel({ api }: ClientPanelProps) {
  const isGM = api.context.role === "GM";
  const [settings, setSettings] = useState<CprWorldSettings>({ ...DEFAULT_CPR_WORLD_SETTINGS });
  const [currencyDraft, setCurrencyDraft] = useState<string>(DEFAULT_CPR_WORLD_SETTINGS.currencyLabel);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!api.worldSettings) {
        if (active) setLoading(false);
        return;
      }
      try {
        const raw = await api.worldSettings.getAll();
        if (!active) return;
        const normalized = normalizeCprWorldSettings(raw);
        setSettings(normalized);
        setCurrencyDraft(normalized.currencyLabel);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "No se pudieron cargar los ajustes.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [api]);

  async function saveSetting<K extends keyof CprWorldSettings>(
    key: K,
    value: CprWorldSettings[K],
  ): Promise<void> {
    if (!isGM || !api.worldSettings) return;
    setSavingKey(key);
    setError(null);
    setStatus(null);
    try {
      const normalized = normalizeCprWorldSettings({ ...settings, [key]: value });
      await api.worldSettings.set(key, normalized[key]);
      setSettings(normalized);
      if (key === "currencyLabel") {
        setCurrencyDraft(normalized.currencyLabel);
      }
      setStatus("Guardado.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el ajuste.");
    } finally {
      setSavingKey(null);
    }
  }

  async function resetDefaults(): Promise<void> {
    if (!isGM || !api.worldSettings) return;
    setSavingKey("all");
    setError(null);
    setStatus(null);
    try {
      for (const key of CPR_WORLD_SETTINGS_KEYS) {
        await api.worldSettings.set(key, DEFAULT_CPR_WORLD_SETTINGS[key]);
      }
      const next = { ...DEFAULT_CPR_WORLD_SETTINGS };
      setSettings(next);
      setCurrencyDraft(next.currencyLabel);
      setStatus("Valores por defecto restaurados.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron restaurar los ajustes.");
    } finally {
      setSavingKey(null);
    }
  }

  const busy = savingKey !== null;

  return (
    <div class="cpr-root cpr-settings-panel">
      <div class="cpr-settings-header">
        <strong>Ajustes de campaña (CPR)</strong>
        <span class="cpr-settings-role">{isGM ? "GM" : "Solo lectura"}</span>
      </div>

      {!isGM ? (
        <div class="cpr-settings-notice">
          Solo el GM puede modificar las reglas de campaña.
        </div>
      ) : null}

      {loading ? (
        <div class="cpr-settings-notice">Cargando ajustes...</div>
      ) : (
        <div class="cpr-settings-body">
          <div class="cpr-settings-row">
            <label class="cpr-settings-label" htmlFor="cpr-set-currency">
              Etiqueta de moneda
              <span class="cpr-settings-hint">Se usa en precios de ítems y en el ledger.</span>
            </label>
            <div class="cpr-settings-inline">
              <input
                id="cpr-set-currency"
                type="text"
                maxLength={16}
                value={currencyDraft}
                disabled={!isGM || busy}
                onInput={(e) => setCurrencyDraft((e.currentTarget as HTMLInputElement).value)}
                onBlur={() => {
                  const trimmed = currencyDraft.trim() || DEFAULT_CPR_WORLD_SETTINGS.currencyLabel;
                  if (trimmed !== settings.currencyLabel) {
                    void saveSetting("currencyLabel", trimmed);
                  }
                }}
              />
              {isGM ? (
                <button
                  type="button"
                  disabled={busy || (currencyDraft.trim() || "eb") === settings.currencyLabel}
                  onClick={() =>
                    void saveSetting(
                      "currencyLabel",
                      currencyDraft.trim() || DEFAULT_CPR_WORLD_SETTINGS.currencyLabel,
                    )
                  }
                >
                  OK
                </button>
              ) : null}
            </div>
          </div>

          <div class="cpr-settings-row">
            <label class="cpr-settings-label" htmlFor="cpr-set-auto-ablation">
              Ablación automática
              <span class="cpr-settings-hint">Reduce SP automáticamente cuando un ataque penetra la armadura.</span>
            </label>
            <input
              id="cpr-set-auto-ablation"
              type="checkbox"
              checked={settings.autoAblation}
              disabled={!isGM || busy}
              onChange={(e) =>
                void saveSetting("autoAblation", (e.currentTarget as HTMLInputElement).checked)
              }
            />
          </div>

          <div class="cpr-settings-row">
            <label class="cpr-settings-label" htmlFor="cpr-set-ablation-amt">
              Ablación por impacto
              <span class="cpr-settings-hint">Puntos de SP reducidos por defecto (0–10).</span>
            </label>
            <input
              id="cpr-set-ablation-amt"
              type="number"
              min={0}
              max={10}
              step={1}
              value={settings.defaultAblationAmount}
              disabled={!isGM || busy || !settings.autoAblation}
              onChange={(e) =>
                void saveSetting(
                  "defaultAblationAmount",
                  Number((e.currentTarget as HTMLInputElement).value),
                )
              }
            />
          </div>

          <div class="cpr-settings-row">
            <label class="cpr-settings-label" htmlFor="cpr-set-headshot-mult">
              Multiplicador de tiro a la cabeza
              <span class="cpr-settings-hint">Multiplica el daño penetrante en cabeza (1–4, oficial: 2).</span>
            </label>
            <input
              id="cpr-set-headshot-mult"
              type="number"
              min={1}
              max={4}
              step={1}
              value={settings.headshotMultiplier}
              disabled={!isGM || busy}
              onChange={(e) =>
                void saveSetting(
                  "headshotMultiplier",
                  Number((e.currentTarget as HTMLInputElement).value),
                )
              }
            />
          </div>

          <div class="cpr-settings-row">
            <label class="cpr-settings-label" htmlFor="cpr-set-crit-injury">
              Lesiones críticas automáticas
              <span class="cpr-settings-hint">Marca lesión crítica al obtener 2+ seises en tiradas de daño.</span>
            </label>
            <input
              id="cpr-set-crit-injury"
              type="checkbox"
              checked={settings.enableCriticalInjuries}
              disabled={!isGM || busy}
              onChange={(e) =>
                void saveSetting(
                  "enableCriticalInjuries",
                  (e.currentTarget as HTMLInputElement).checked,
                )
              }
            />
          </div>

          <div class="cpr-settings-row">
            <label class="cpr-settings-label" htmlFor="cpr-set-wound-penalty">
              Penalización por heridas en iniciativa
              <span class="cpr-settings-hint">Aplica -2 a iniciativa cuando el personaje está gravemente herido.</span>
            </label>
            <input
              id="cpr-set-wound-penalty"
              type="checkbox"
              checked={settings.woundPenaltyEnabled}
              disabled={!isGM || busy}
              onChange={(e) =>
                void saveSetting(
                  "woundPenaltyEnabled",
                  (e.currentTarget as HTMLInputElement).checked,
                )
              }
            />
          </div>

          {error ? <div class="cpr-settings-error">{error}</div> : null}
          {status ? <div class="cpr-settings-status">{status}</div> : null}

          {isGM ? (
            <div class="cpr-settings-footer">
              <button
                type="button"
                class="cpr-settings-reset-btn"
                disabled={busy}
                onClick={() => void resetDefaults()}
              >
                Restaurar por defecto
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
