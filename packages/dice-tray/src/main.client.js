// Served RAW at /api/extension-sources/dice-tray.js and parsed by the browser
// as plain ESM: no JSX (use h() from api.ui.preact) and no relative imports.
//
// UX ideas and keep-highest/keep-lowest interaction logic adapted from
// fvtt-dice-tray (MIT License, Copyright (c) 2026 Matheus Clemente).
// See THIRD_PARTY_NOTICES.md for the full license text.

let h, useState, useEffect;

export const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100];

export const DEFAULT_SETTINGS = Object.freeze({
  rightClickAction: "decrease", // "decrease" | "roll"
  compactMode: false,
  showKeepButtons: true,
  showModifierButtons: true,
  collapsed: false,
});

// Lightweight in-memory store so changes in the Settings tab update the mounted
// chat accessory immediately without reloading.
let currentSettings = { ...DEFAULT_SETTINGS };
const settingsListeners = new Set();

function notifySettingsListeners() {
  const snapshot = { ...currentSettings };
  for (const fn of settingsListeners) {
    fn(snapshot);
  }
}

function updateSettings(patch) {
  currentSettings = { ...currentSettings, ...patch };
  notifySettingsListeners();
}

function subscribeSettings(fn) {
  settingsListeners.add(fn);
  fn({ ...currentSettings });
  return () => {
    settingsListeners.delete(fn);
  };
}

export function addDie(counts, sides) {
  const next = { ...counts };
  next[sides] = (next[sides] ?? 0) + 1;
  return next;
}

export function removeDie(counts, sides) {
  const cur = counts[sides] ?? 0;
  if (cur <= 0) return counts;
  const next = { ...counts };
  if (cur === 1) {
    delete next[sides];
  } else {
    next[sides] = cur - 1;
  }
  return next;
}

export function normalizeModifier(raw) {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? Math.trunc(raw) : 0;
  }
  const text = String(raw ?? "").trim();
  if (text === "" || text === "-" || text === "+") return 0;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : 0;
}

/**
 * Smart KH/KL toggle inspired by fvtt-dice-tray's `updateDiceKeep`.
 * - Turning ON promotes any single die (count === 1) to 2 and tracks it in `promoted`.
 * - Switching between "kh" and "kl" keeps the current counts and `promoted` map.
 * - Turning OFF restores promoted dice back from 2 to 1.
 */
export function toggleKeepState(counts, currentKeep, promoted = {}, targetKeep) {
  if (currentKeep === targetKeep) {
    const nextCounts = { ...counts };
    for (const key of Object.keys(promoted)) {
      if (promoted[key] && nextCounts[key] === 2) {
        nextCounts[key] = 1;
      }
    }
    return { counts: nextCounts, keep: null, promoted: {} };
  }

  if (currentKeep !== null) {
    return { counts: { ...counts }, keep: targetKeep, promoted: { ...promoted } };
  }

  const nextCounts = { ...counts };
  const nextPromoted = {};
  for (const key of Object.keys(nextCounts)) {
    if (nextCounts[key] === 1) {
      nextCounts[key] = 2;
      nextPromoted[key] = true;
    }
  }
  return { counts: nextCounts, keep: targetKeep, promoted: nextPromoted };
}

export function formatRollFormula(counts, modifier = 0, keep = null) {
  const parts = [];
  for (const sides of DICE_SIDES) {
    const count = counts[sides] ?? 0;
    if (count <= 0) continue;
    const suffix = keep && count > 1 ? keep : "";
    parts.push(`${count}d${sides}${suffix}`);
  }
  if (parts.length === 0) return "";

  let expr = parts.join("+");
  const mod = normalizeModifier(modifier);
  if (mod > 0) expr += `+${mod}`;
  else if (mod < 0) expr += `-${Math.abs(mod)}`;
  return `/roll ${expr}`;
}

const STYLE_ID = "rf-dice-tray-styles";

const TRAY_CSS = `
.rf-dt-root {
  background: var(--rf-surface-low);
  border-top: 1px solid var(--rf-outline-variant);
  padding: 10px 12px 4px;
  user-select: none;
  font-family: var(--rf-font-sans);
}
.rf-dt-root.rf-dt-compact {
  padding: 8px 10px 4px;
}
.rf-dt-root.rf-dt-collapsed {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  color: var(--rf-on-surface-variant);
  font-size: 11px;
}
.rf-dt-collapsed-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  letter-spacing: 0.01em;
}
.rf-dt-dice-row {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
}
.rf-dt-compact .rf-dt-dice-row {
  flex: 1 1 auto;
  min-width: 0;
  gap: 4px;
}
.rf-dt-die {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  height: 44px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 12px;
  background: var(--rf-surface-high);
  color: var(--rf-on-surface-variant);
  cursor: pointer;
  transition: background-color 140ms var(--rf-spring), color 140ms var(--rf-spring),
    border-color 140ms var(--rf-spring), transform 110ms var(--rf-spring);
}
.rf-dt-compact .rf-dt-die {
  height: 30px;
  border-radius: 9px;
}
.rf-dt-die:hover {
  background: var(--rf-surface-highest);
  color: var(--rf-on-surface);
}
.rf-dt-die:active {
  transform: scale(0.93);
}
.rf-dt-die.is-selected {
  background: var(--rf-primary-container);
  color: var(--rf-on-primary-container);
  border-color: color-mix(in srgb, var(--rf-primary) 35%, transparent);
}
.rf-dt-die.is-selected:hover {
  filter: brightness(1.08);
}
.rf-dt-die-label {
  font-family: var(--rf-font-mono);
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1;
  opacity: 0.9;
}
.rf-dt-badge {
  position: absolute;
  top: -5px;
  right: -4px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: var(--rf-r-pill);
  background: var(--rf-primary);
  color: var(--rf-on-primary);
  font-size: 9.5px;
  font-weight: 700;
  line-height: 16px;
  text-align: center;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
}
.rf-dt-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}
.rf-dt-compact .rf-dt-controls {
  margin-top: 0;
  gap: 4px;
}
.rf-dt-spacer {
  flex: 1 1 auto;
}
.rf-dt-stepper {
  display: inline-flex;
  align-items: center;
  height: 30px;
  padding: 2px;
  border-radius: var(--rf-r-pill);
  background: var(--rf-surface-high);
  flex-shrink: 0;
}
.rf-dt-step-btn {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--rf-r-pill);
  background: transparent;
  color: var(--rf-on-surface-variant);
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  transition: background-color 130ms var(--rf-spring), color 130ms var(--rf-spring),
    transform 100ms var(--rf-spring);
}
.rf-dt-step-btn:hover {
  background: var(--rf-surface-highest);
  color: var(--rf-on-surface);
}
.rf-dt-step-btn:active {
  transform: scale(0.9);
}
.rf-dt-mod-input {
  width: 28px;
  height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--rf-on-surface);
  font-family: var(--rf-font-mono);
  font-size: 11px;
  font-weight: 700;
  text-align: center;
  outline: none;
}
.rf-dt-mod-input.is-standalone {
  width: 34px;
  height: 30px;
  border-radius: var(--rf-r-pill);
  border: 1px solid var(--rf-outline-variant);
  background: var(--rf-surface-high);
  flex-shrink: 0;
}
.rf-dt-mod-input.is-standalone:focus {
  border-color: var(--rf-primary);
}
.rf-dt-seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 30px;
  padding: 2px;
  border-radius: var(--rf-r-pill);
  background: var(--rf-surface-high);
  flex-shrink: 0;
}
.rf-dt-seg-btn {
  height: 24px;
  padding: 0 7px;
  border: 0;
  border-radius: var(--rf-r-pill);
  background: transparent;
  color: var(--rf-on-surface-variant);
  font-family: var(--rf-font-mono);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  transition: background-color 130ms var(--rf-spring), color 130ms var(--rf-spring);
}
.rf-dt-seg-btn:hover {
  background: var(--rf-surface-highest);
  color: var(--rf-on-surface);
}
.rf-dt-seg-btn.is-kh {
  background: color-mix(in srgb, var(--rf-success) 24%, transparent);
  color: var(--rf-success);
}
.rf-dt-seg-btn.is-kl {
  background: color-mix(in srgb, var(--rf-warning) 24%, transparent);
  color: var(--rf-warning);
}
.rf-dt-pill-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--rf-r-pill);
  background: var(--rf-surface-high);
  color: var(--rf-on-surface-variant);
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition: background-color 130ms var(--rf-spring), color 130ms var(--rf-spring),
    transform 100ms var(--rf-spring), filter 130ms var(--rf-spring);
}
.rf-dt-pill-btn:hover:not(:disabled) {
  background: var(--rf-surface-highest);
  color: var(--rf-on-surface);
}
.rf-dt-pill-btn:active:not(:disabled) {
  transform: scale(0.94);
}
.rf-dt-pill-btn:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}
.rf-dt-pill-btn.is-danger:hover:not(:disabled) {
  background: var(--rf-error-container);
  color: var(--rf-on-error-container);
}
.rf-dt-pill-btn.is-primary:not(:disabled) {
  background: var(--rf-primary);
  color: var(--rf-on-primary);
}
.rf-dt-pill-btn.is-primary:hover:not(:disabled) {
  background: var(--rf-primary);
  color: var(--rf-on-primary);
  filter: brightness(1.06);
}
.rf-dt-pill-btn.is-show {
  height: 24px;
  padding: 0 10px;
  font-size: 10.5px;
}
.rf-dt-icon-btn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: var(--rf-r-pill);
  background: transparent;
  color: var(--rf-on-surface-variant);
  font-size: 11px;
  flex-shrink: 0;
  cursor: pointer;
  transition: background-color 130ms var(--rf-spring), color 130ms var(--rf-spring);
}
.rf-dt-icon-btn:hover {
  background: var(--rf-surface-high);
  color: var(--rf-on-surface);
}
.rf-dt-icon-btn.is-roll {
  width: 30px;
  height: 30px;
  background: var(--rf-surface-high);
}
.rf-dt-icon-btn.is-roll.is-ready {
  background: var(--rf-primary);
  color: var(--rf-on-primary);
}
.rf-dt-icon-btn.is-roll:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}
`;

function ensureStyles() {
  if (typeof document === "undefined") return;
  let styleEl = document.getElementById(STYLE_ID);
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = STYLE_ID;
    document.head.appendChild(styleEl);
  }
  if (styleEl.textContent !== TRAY_CSS) {
    styleEl.textContent = TRAY_CSS;
  }
}

function DieIcon(sides, size = 16) {
  // Compact geometric SVG per die type so the tray has no external asset deps.
  const common = {
    viewBox: "0 0 24 24",
    width: size,
    height: size,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.75",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    style: { flexShrink: 0 },
  };
  if (sides === 4) {
    return h("svg", common, h("polygon", { points: "12 3 21 19 3 19" }));
  }
  if (sides === 6) {
    return h("svg", common, h("rect", { x: "4", y: "4", width: "16", height: "16", rx: "2.5" }));
  }
  if (sides === 8) {
    return h("svg", common, h("polygon", { points: "12 2 21 12 12 22 3 12" }));
  }
  if (sides === 10 || sides === 100) {
    return h("svg", common, h("polygon", { points: "12 2 20 10 12 22 4 10" }));
  }
  if (sides === 12) {
    return h("svg", common, h("polygon", { points: "12 2 20 8 17 19 7 19 4 8" }));
  }
  return h("svg", common, h("polygon", { points: "12 2 20 7 20 17 12 22 4 17 4 7" }));
}

function RollButtonIcon() {
  return h(
    "svg",
    {
      viewBox: "0 0 24 24",
      width: 14,
      height: 14,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.9",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
      style: { flexShrink: 0 },
    },
    h("polygon", { points: "12 2 20 7 20 17 12 22 4 17 4 7" }),
    h("circle", { cx: "12", cy: "12", r: "1.6", fill: "currentColor", stroke: "none" }),
  );
}

function DiceTray({ api }) {
  const [counts, setCounts] = useState({});
  const [modifier, setModifier] = useState(0);
  const [modText, setModText] = useState("0");
  const [keep, setKeep] = useState(null); // "kh" | "kl" | null
  const [promoted, setPromoted] = useState({});
  const [settings, setSettings] = useState({ ...currentSettings });

  useEffect(() => {
    return subscribeSettings((next) => {
      setSettings(next);
    });
  }, []);

  const syncDraft = (nextCounts, nextMod, nextKeep) => {
    api.chat.setDraft?.(formatRollFormula(nextCounts, nextMod, nextKeep));
  };

  const applyModifier = (nextMod, nextText = String(nextMod)) => {
    setModifier(nextMod);
    setModText(nextText);
    syncDraft(counts, nextMod, keep);
  };

  const clearDiePromotion = (sides) => {
    if (!promoted[sides]) return promoted;
    const next = { ...promoted };
    delete next[sides];
    return next;
  };

  const handleAdd = (sides) => {
    const nextCounts = addDie(counts, sides);
    const nextPromoted = clearDiePromotion(sides);
    setCounts(nextCounts);
    setPromoted(nextPromoted);
    syncDraft(nextCounts, modifier, keep);
  };

  const handleRightClick = (e, sides) => {
    e.preventDefault();
    if (settings.rightClickAction === "roll") {
      api.chat.send(`/roll 1d${sides}`);
      return;
    }
    const nextCounts = removeDie(counts, sides);
    const nextPromoted = clearDiePromotion(sides);
    setCounts(nextCounts);
    setPromoted(nextPromoted);
    syncDraft(nextCounts, modifier, keep);
  };

  const handleModDelta = (delta) => {
    const nextMod = modifier + delta;
    applyModifier(nextMod);
  };

  const handleModInput = (e) => {
    const raw = e.currentTarget.value;
    if (raw === "" || raw === "-" || raw === "+") {
      setModText(raw);
      setModifier(0);
      syncDraft(counts, 0, keep);
      return;
    }
    if (/^[+-]?\d+$/.test(raw.trim())) {
      const nextMod = normalizeModifier(raw);
      applyModifier(nextMod, String(nextMod));
    }
  };

  const handleModBlur = () => {
    const nextMod = normalizeModifier(modText);
    applyModifier(nextMod, String(nextMod));
  };

  const handleModKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  };

  const handleModWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1 : -1;
    applyModifier(modifier + delta);
  };

  const handleKeep = (mode) => {
    const next = toggleKeepState(counts, keep, promoted, mode);
    setCounts(next.counts);
    setKeep(next.keep);
    setPromoted(next.promoted);
    syncDraft(next.counts, modifier, next.keep);
  };

  const handleClear = () => {
    setCounts({});
    setModifier(0);
    setModText("0");
    setKeep(null);
    setPromoted({});
    api.chat.setDraft?.("");
  };

  const handleRoll = () => {
    const trayFormula = formatRollFormula(counts, modifier, keep);
    const draftFormula = api.chat.getDraft?.().trim() ?? "";
    const formula = trayFormula || draftFormula;
    if (!formula) return;
    api.chat.send(formula);
    setCounts({});
    setModifier(0);
    setModText("0");
    setKeep(null);
    setPromoted({});
    api.chat.setDraft?.("");
  };

  const setCollapsed = (nextCollapsed) => {
    updateSettings({ collapsed: nextCollapsed });
    api.storage?.set("collapsed", nextCollapsed);
  };

  const hasFormula = Object.keys(counts).length > 0;
  const canClear = hasFormula || modifier !== 0 || keep !== null;

  if (settings.collapsed) {
    return h(
      "div",
      { class: "rf-dt-root rf-dt-collapsed" },
      h("span", { class: "rf-dt-collapsed-title" }, RollButtonIcon(), "Dice Tray"),
      h(
        "button",
        {
          type: "button",
          onClick: () => setCollapsed(false),
          class: "rf-dt-pill-btn is-show",
          title: "Mostrar bandeja de dados",
        },
        "Mostrar",
      ),
    );
  }

  const rightClickHint =
    settings.rightClickAction === "roll" ? "tirada rápida" : "-1 dado";

  const dieRow = h(
    "div",
    { class: "rf-dt-dice-row" },
    DICE_SIDES.map((sides) => {
      const count = counts[sides] ?? 0;
      const isSelected = count > 0;

      return h(
        "button",
        {
          key: sides,
          type: "button",
          onClick: () => handleAdd(sides),
          onContextMenu: (e) => handleRightClick(e, sides),
          title: `Clic: +1d${sides} · Clic derecho: ${rightClickHint}`,
          class: isSelected ? "rf-dt-die is-selected" : "rf-dt-die",
        },
        isSelected && h("span", { class: "rf-dt-badge" }, String(count)),
        DieIcon(sides, settings.compactMode ? 14 : 16),
        !settings.compactMode && h("span", { class: "rf-dt-die-label" }, `d${sides}`),
      );
    }),
  );

  const isStandaloneMod = settings.compactMode || !settings.showModifierButtons;

  const modInputEl = h("input", {
    type: "text",
    value: modText,
    onInput: handleModInput,
    onFocus: (e) => e.currentTarget.select(),
    onBlur: handleModBlur,
    onKeyDown: handleModKeyDown,
    onWheel: handleModWheel,
    title: "Modificador (editable o rueda del ratón)",
    class: isStandaloneMod ? "rf-dt-mod-input is-standalone" : "rf-dt-mod-input",
  });

  const keepPill =
    settings.showKeepButtons &&
    h(
      "div",
      { class: "rf-dt-seg" },
      h(
        "button",
        {
          type: "button",
          onClick: () => handleKeep("kh"),
          title: "Keep Highest (ventaja: sube 1dX a 2dXkh)",
          class: keep === "kh" ? "rf-dt-seg-btn is-kh" : "rf-dt-seg-btn",
        },
        "KH",
      ),
      h(
        "button",
        {
          type: "button",
          onClick: () => handleKeep("kl"),
          title: "Keep Lowest (desventaja: sube 1dX a 2dXkl)",
          class: keep === "kl" ? "rf-dt-seg-btn is-kl" : "rf-dt-seg-btn",
        },
        "KL",
      ),
    );

  const canRoll = hasFormula || Boolean(api.chat.getDraft?.().trim());

  if (settings.compactMode) {
    return h(
      "div",
      { class: "rf-dt-root rf-dt-compact" },
      h(
        "div",
        { class: "rf-dt-controls" },
        dieRow,
        modInputEl,
        keepPill,
        h(
          "button",
          {
            type: "button",
            onClick: handleRoll,
            disabled: !canRoll,
            title: "Tirar fórmula",
            class: canRoll ? "rf-dt-icon-btn is-roll is-ready" : "rf-dt-icon-btn is-roll",
          },
          RollButtonIcon(),
        ),
        h(
          "button",
          {
            type: "button",
            onClick: () => setCollapsed(true),
            title: "Ocultar bandeja",
            class: "rf-dt-icon-btn",
          },
          "▾",
        ),
      ),
    );
  }

  return h(
    "div",
    { class: "rf-dt-root" },
    dieRow,
    h(
      "div",
      { class: "rf-dt-controls" },
      settings.showModifierButtons
        ? h(
            "div",
            { class: "rf-dt-stepper" },
            h(
              "button",
              {
                type: "button",
                onClick: () => handleModDelta(-1),
                title: "Restar 1 al modificador",
                class: "rf-dt-step-btn",
              },
              "−",
            ),
            modInputEl,
            h(
              "button",
              {
                type: "button",
                onClick: () => handleModDelta(1),
                title: "Sumar 1 al modificador",
                class: "rf-dt-step-btn",
              },
              "+",
            ),
          )
        : modInputEl,
      keepPill,
      h("div", { class: "rf-dt-spacer" }),
      h(
        "button",
        {
          type: "button",
          onClick: handleClear,
          disabled: !canClear,
          title: "Limpiar fórmula",
          class: "rf-dt-pill-btn is-danger",
        },
        "Limpiar",
      ),
      h(
        "button",
        {
          type: "button",
          onClick: handleRoll,
          disabled: !canRoll,
          title: "Tirar fórmula",
          class: "rf-dt-pill-btn is-primary",
        },
        RollButtonIcon(),
        h("span", null, "Tirar"),
      ),
      h(
        "button",
        {
          type: "button",
          onClick: () => setCollapsed(true),
          title: "Ocultar bandeja",
          class: "rf-dt-icon-btn",
        },
        "▾",
      ),
    ),
  );
}

async function hydrateSettings(api) {
  const all = await api.storage?.getAll?.();
  if (!all || typeof all !== "object") return;
  const patch = {};
  if (all.rightClickAction === "decrease" || all.rightClickAction === "roll") {
    patch.rightClickAction = all.rightClickAction;
  }
  if (typeof all.compactMode === "boolean") patch.compactMode = all.compactMode;
  if (typeof all.showKeepButtons === "boolean") patch.showKeepButtons = all.showKeepButtons;
  if (typeof all.showModifierButtons === "boolean") {
    patch.showModifierButtons = all.showModifierButtons;
  }
  if (typeof all.collapsed === "boolean") patch.collapsed = all.collapsed;
  if (Object.keys(patch).length > 0) {
    updateSettings(patch);
  }
}

export function activate(api) {
  ({ h, useState, useEffect } = api.ui.preact);

  ensureStyles();
  hydrateSettings(api);

  api.ui.registerSettingsTab?.({
    id: "dice-tray",
    title: "Dice Tray",
    description: "Configura la bandeja de dados bajo el chat.",
    category: "modules",
    fields: [
      {
        key: "rightClickAction",
        type: "select",
        label: "Acción de clic derecho",
        description: "Define qué ocurre al hacer clic derecho sobre un dado.",
        defaultValue: DEFAULT_SETTINGS.rightClickAction,
        options: [
          { value: "decrease", label: "Restar 1 dado (-1dX)" },
          { value: "roll", label: "Tirada rápida (1dX)" },
        ],
        onChange: (value) => {
          updateSettings({ rightClickAction: value === "roll" ? "roll" : "decrease" });
        },
      },
      {
        key: "compactMode",
        type: "boolean",
        label: "Modo compacto",
        description: "Condensa los dados, modificador, KH/KL y botón Tirar en una sola fila.",
        defaultValue: DEFAULT_SETTINGS.compactMode,
        onChange: (value) => {
          updateSettings({ compactMode: Boolean(value) });
        },
      },
      {
        key: "showKeepButtons",
        type: "boolean",
        label: "Mostrar botones KH / KL",
        description: "Muestra el selector de ventaja (KH) y desventaja (KL).",
        defaultValue: DEFAULT_SETTINGS.showKeepButtons,
        onChange: (value) => {
          updateSettings({ showKeepButtons: Boolean(value) });
        },
      },
      {
        key: "showModifierButtons",
        type: "boolean",
        label: "Mostrar botones − / +",
        description: "Muestra los botones para restar y sumar 1 junto al input del modificador.",
        defaultValue: DEFAULT_SETTINGS.showModifierButtons,
        onChange: (value) => {
          updateSettings({ showModifierButtons: Boolean(value) });
        },
      },
    ],
  });

  api.ui.registerChatAccessory?.({
    id: "dice-tray",
    component: DiceTray,
  });
}
