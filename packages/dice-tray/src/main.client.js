// Served RAW at /api/extension-sources/dice-tray.js and parsed by the browser
// as plain ESM: no JSX (use h() from api.ui.preact) and no relative imports.

let h, useState;

export const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100];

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
  if (modifier > 0) expr += `+${modifier}`;
  else if (modifier < 0) expr += `-${Math.abs(modifier)}`;
  return `/roll ${expr}`;
}

function DieIcon(sides) {
  // Compact geometric SVG per die type so the tray has no external asset deps.
  const common = {
    viewBox: "0 0 24 24",
    class: "h-4 w-4 shrink-0",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.75",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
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

function DiceTray({ api }) {
  const [counts, setCounts] = useState({});
  const [modifier, setModifier] = useState(0);
  const [keep, setKeep] = useState(null); // "kh" | "kl" | null
  const [collapsed, setCollapsed] = useState(true);

  const syncDraft = (nextCounts, nextMod, nextKeep) => {
    api.chat.setDraft(formatRollFormula(nextCounts, nextMod, nextKeep));
  };

  const handleAdd = (sides) => {
    const next = addDie(counts, sides);
    setCounts(next);
    syncDraft(next, modifier, keep);
  };

  const handleRemove = (e, sides) => {
    e.preventDefault();
    const next = removeDie(counts, sides);
    setCounts(next);
    syncDraft(next, modifier, keep);
  };

  const handleMod = (delta) => {
    const nextMod = modifier + delta;
    setModifier(nextMod);
    syncDraft(counts, nextMod, keep);
  };

  const handleKeep = (mode) => {
    const nextKeep = keep === mode ? null : mode;
    setKeep(nextKeep);
    syncDraft(counts, modifier, nextKeep);
  };

  const handleClear = () => {
    setCounts({});
    setModifier(0);
    setKeep(null);
    api.chat.setDraft("");
  };

  const handleRoll = () => {
    const formula = formatRollFormula(counts, modifier, keep) || api.chat.getDraft().trim();
    if (!formula) return;
    api.chat.send(formula);
    setCounts({});
    setModifier(0);
    setKeep(null);
    api.chat.setDraft("");
  };

  const hasFormula = Object.keys(counts).length > 0;

  if (collapsed) {
    return h(
      "div",
      { class: "flex items-center justify-between border-t border-white/10 bg-[#14171c]/60 px-2 py-1 text-[11px] text-[#9aa3b2]" },
      h("span", { class: "font-medium tracking-wide" }, "Dice Tray"),
      h(
        "button",
        {
          type: "button",
          onClick: () => setCollapsed(false),
          class: "rounded px-1.5 py-0.5 text-[11px] hover:bg-white/10 hover:text-white",
          title: "Mostrar bandeja de dados",
        },
        "Mostrar",
      ),
    );
  }

  return h(
    "div",
    { class: "border-t border-white/10 bg-[#14171c]/75 px-2 py-1.5 text-xs select-none" },
    // Row 1-2: 4-column dice grid + clear button in 8th slot
    h(
      "div",
      { class: "grid grid-cols-4 gap-1" },
      DICE_SIDES.map((sides) => {
        const count = counts[sides] ?? 0;
        return h(
          "button",
          {
            key: sides,
            type: "button",
            onClick: () => handleAdd(sides),
            onContextMenu: (e) => handleRemove(e, sides),
            title: `Clic: +1d${sides} · Clic derecho: -1d${sides}`,
            class:
              "relative flex items-center justify-center gap-1 rounded border py-1.5 transition-colors " +
              (count > 0
                ? "border-accent/60 bg-accent/20 text-white"
                : "border-white/10 bg-black/30 text-[#c8cdd6] hover:bg-white/10 hover:text-white"),
          },
          DieIcon(sides),
          h("span", { class: "text-[11px] font-mono leading-none" }, `d${sides}`),
          count > 0 &&
            h(
              "span",
              { class: "absolute -top-1 -right-1 rounded-full bg-accent px-1 text-[9px] font-bold leading-tight text-white shadow" },
              String(count),
            ),
        );
      }),
      h(
        "button",
        {
          type: "button",
          onClick: handleClear,
          disabled: !hasFormula && modifier === 0 && keep === null,
          title: "Limpiar fórmula",
          class:
            "flex items-center justify-center rounded border border-white/10 bg-black/30 py-1.5 text-[11px] transition-colors " +
            (hasFormula || modifier !== 0 || keep !== null
              ? "text-[#c8cdd6] hover:bg-white/10 hover:text-red-300"
              : "text-white/25 cursor-not-allowed"),
        },
        "Limpiar",
      ),
    ),
    // Row 2: modifier, KH/KL, clear, roll, collapse
    h(
      "div",
      { class: "mt-1.5 flex items-center gap-1" },
      h(
        "div",
        { class: "flex items-center rounded border border-white/10 bg-black/30" },
        h(
          "button",
          {
            type: "button",
            onClick: () => handleMod(-1),
            class: "px-1.5 py-0.5 text-[11px] font-bold text-[#c8cdd6] hover:bg-white/10 hover:text-white",
            title: "Restar 1 al modificador",
          },
          "−",
        ),
        h(
          "span",
          { class: "min-w-7 text-center font-mono text-[11px] text-white" },
          modifier >= 0 ? `+${modifier}` : String(modifier),
        ),
        h(
          "button",
          {
            type: "button",
            onClick: () => handleMod(1),
            class: "px-1.5 py-0.5 text-[11px] font-bold text-[#c8cdd6] hover:bg-white/10 hover:text-white",
            title: "Sumar 1 al modificador",
          },
          "+",
        ),
      ),
      h(
        "button",
        {
          type: "button",
          onClick: () => handleKeep("kh"),
          title: "Keep Highest (mantener mayor, requiere 2+ dados)",
          class:
            "rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors " +
            (keep === "kh"
              ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
              : "border-white/10 bg-black/30 text-[#9aa3b2] hover:bg-white/10 hover:text-white"),
        },
        "KH",
      ),
      h(
        "button",
        {
          type: "button",
          onClick: () => handleKeep("kl"),
          title: "Keep Lowest (mantener menor, requiere 2+ dados)",
          class:
            "rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors " +
            (keep === "kl"
              ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
              : "border-white/10 bg-black/30 text-[#9aa3b2] hover:bg-white/10 hover:text-white"),
        },
        "KL",
      ),
      h("div", { class: "flex-1" }),
      h(
        "button",
        {
          type: "button",
          onClick: handleRoll,
          disabled: !hasFormula,
          title: "Tirar fórmula",
          class:
            "rounded px-2 py-0.5 text-[11px] font-semibold transition-colors " +
            (hasFormula
              ? "bg-accent text-white hover:brightness-110"
              : "bg-white/5 text-white/30 cursor-not-allowed"),
        },
        "Tirar",
      ),
      h(
        "button",
        {
          type: "button",
          onClick: () => setCollapsed(true),
          title: "Ocultar bandeja",
          class: "rounded px-1 py-0.5 text-[11px] text-[#9aa3b2] hover:bg-white/10 hover:text-white",
        },
        "▾",
      ),
    ),
  );
}

export function activate(api) {
  ({ h, useState } = api.ui.preact);
  api.ui.registerChatAccessory({
    id: "dice-tray",
    component: DiceTray,
  });
}
