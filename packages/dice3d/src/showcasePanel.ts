import {
  ACESFilmicToneMapping,
  DirectionalLight,
  Group,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";
import type { ClientExtensionAPI } from "@rollforge/extension-api";
import { AMBIANCE_LIST } from "./constants.js";
import { COLORSETS, DiceColors, TEXTURELIST } from "./diceColors.js";
import { DEFAULT_DICE_CONFIG, DiceFactory, type DiceUserConfig, type SfxRule } from "./diceFactory.js";
import { loadScopedEnvironment } from "./diceScene.js";

const SHOWCASE_TYPES = ["d4", "d6", "d8", "d10", "d12", "d20"];

const selectStyle: Record<string, string | number> = {
  backgroundColor: "var(--rf-surface-high, #0f172a)",
  color: "var(--rf-on-surface, #f1f5f9)",
  colorScheme: "inherit",
  border: "1px solid var(--rf-outline-variant, #334155)",
  borderRadius: "var(--rf-r-sm, 8px)",
  padding: "7px 10px",
  fontSize: "12px",
  width: "100%",
};

const optionStyle: Record<string, string> = {
  backgroundColor: "var(--rf-surface-high, #0f172a)",
  color: "var(--rf-on-surface, #f1f5f9)",
};

const cardRowStyle: Record<string, string | number> = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  backgroundColor: "var(--rf-surface-high, #0f172a)",
  padding: "8px 12px",
  borderRadius: "var(--rf-r-sm, 8px)",
  border: "1px solid var(--rf-outline-variant, #1e293b)",
};

export function createDice3DPanel(
  api: ClientExtensionAPI,
  getConfig: () => DiceUserConfig,
  updateConfig: (next: DiceUserConfig, rebuildScene?: boolean) => void,
  onTestRoll: () => void,
) {
  const { h, useState, useEffect, useRef } = api.ui.preact;

  return function Dice3DPanel() {
    const [cfg, setCfg] = useState<DiceUserConfig>(getConfig);
    const [tab, setTab] = useState<"appearance" | "physics" | "audio" | "sfx">("appearance");
    const hostRef = useRef<HTMLDivElement | null>(null);

    const applyPatch = (patch: Partial<DiceUserConfig>, rebuildScene = false) => {
      const next = { ...cfg, ...patch };
      setCfg(next);
      updateConfig(next, rebuildScene);
    };

    // Live 3D Showcase preview with ResizeObserver
    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;

      let disposed = false;
      let raf = 0;
      const initW = Math.max(120, host.clientWidth || 360);
      const initH = Math.max(90, host.clientHeight || 200);

      const renderer = new WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(initW, initH);
      renderer.setClearColor(0x000000, 0);
      if (cfg.realisticLighting) {
        renderer.toneMapping = ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.0;
      }
      host.innerHTML = "";
      host.appendChild(renderer.domElement);

      const scene = new Scene();
      const camera = new PerspectiveCamera(26, initW / initH, 0.01, 5);
      camera.position.set(0, 0.08, 0.24);
      camera.lookAt(0, 0, 0);

      const intensity = cfg.realisticLighting ? 0.35 : 0.7;
      const intensityAmb = cfg.realisticLighting ? 1.5 : 3.2;
      scene.add(new HemisphereLight(0xf0f0f0, 0x080820, intensityAmb));
      const dir = new DirectionalLight(0xffeedd, intensity);
      dir.position.set(0.15, 0.3, 0.25);
      scene.add(dir);

      const group = new Group();
      scene.add(group);

      const resolveAssetUrl = (rel: string) => api.assets?.url(rel) ?? rel;
      const previewFactory = new DiceFactory(resolveAssetUrl);
      previewFactory.realisticLighting = cfg.realisticLighting;

      void (async () => {
        await DiceColors.loadTextures(resolveAssetUrl);
        const scopedCache = await loadScopedEnvironment(
          renderer,
          scene,
          resolveAssetUrl,
          cfg.realisticLighting,
          cfg.ambiance,
          Math.min(renderer.capabilities.getMaxAnisotropy(), 16),
        );
        if (disposed) return;
        const appearance = previewFactory.resolveAppearance(cfg, "d20");
        const spacing = 0.032;
        const startX = -((SHOWCASE_TYPES.length - 1) * spacing) / 2;
        for (let i = 0; i < SHOWCASE_TYPES.length; i++) {
          if (disposed) return;
          const mesh = await previewFactory.create(scopedCache, SHOWCASE_TYPES[i]!, appearance, 0.55);
          mesh.position.set(startX + i * spacing, 0, 0);
          group.add(mesh);
        }
      })();

      const ro = new ResizeObserver((entries) => {
        if (disposed) return;
        for (const entry of entries) {
          const w = Math.max(120, Math.round(entry.contentRect.width));
          const hPx = Math.max(90, Math.round(entry.contentRect.height));
          renderer.setSize(w, hPx);
          camera.aspect = w / hPx;
          camera.updateProjectionMatrix();
        }
      });
      ro.observe(host);

      const tick = () => {
        if (disposed) return;
        for (let i = 0; i < group.children.length; i++) {
          const child = group.children[i]!;
          child.rotation.y += 0.012;
          child.rotation.x += 0.006;
        }
        renderer.render(scene, camera);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);

      return () => {
        disposed = true;
        cancelAnimationFrame(raf);
        ro.disconnect();
        previewFactory.disposeCachedMaterials();
        renderer.dispose();
      };
    }, [
      cfg.colorset,
      cfg.foreground,
      cfg.background,
      cfg.outline,
      cfg.edge,
      cfg.texture,
      cfg.material,
      cfg.realisticLighting,
      cfg.ambiance,
    ]);

    const colorsetEntries = Object.entries(COLORSETS);
    const textureEntries = Object.entries(TEXTURELIST);
    const materials = [
      "auto",
      "plastic",
      "metal",
      "wood",
      "stone",
      "glass",
      "resin",
      "frosted",
      "chrome",
      "pristine",
      "iridescent",
    ];

    const tabBtn = (id: typeof tab, label: string) =>
      h(
        "button",
        {
          type: "button",
          style: {
            flex: "1 1 0%",
            padding: "7px 8px",
            fontSize: "11.5px",
            fontWeight: "700",
            borderRadius: "var(--rf-r-pill, 9999px)",
            border: "none",
            cursor: "pointer",
            backgroundColor:
              tab === id
                ? "var(--rf-secondary-container, #4f46e5)"
                : "var(--rf-surface-high, #1e293b)",
            color:
              tab === id
                ? "var(--rf-on-secondary-container, #ffffff)"
                : "var(--rf-on-surface-variant, #cbd5e1)",
          },
          onClick: () => setTab(id),
        },
        label,
      );

    return h(
      "div",
      {
        style: {
          display: "flex",
          flexDirection: "column",
          gap: "14px",
          fontSize: "12px",
          color: "var(--rf-on-surface, #e2e8f0)",
          userSelect: "none",
        },
      },
      // Resizable Live 3D Showcase
      h("div", {
        ref: hostRef,
        title: "Vista previa 3D (arrastra la esquina inferior para redimensionar, clic para probar tirada)",
        onClick: onTestRoll,
        style: {
          width: "100%",
          height: "200px",
          minHeight: "120px",
          maxHeight: "380px",
          resize: "vertical",
          overflow: "hidden",
          borderRadius: "var(--rf-r-md, 14px)",
          border: "1px solid var(--rf-outline-variant, #334155)",
          backgroundColor: "var(--rf-surface-lowest, #020617)",
          cursor: "pointer",
        },
      }),
      // Action row (horizontal)
      h(
        "div",
        { style: { display: "flex", flexDirection: "row", gap: "8px" } },
        h(
          "button",
          {
            type: "button",
            style: {
              flex: "1 1 0%",
              padding: "8px 14px",
              borderRadius: "var(--rf-r-pill, 9999px)",
              border: "none",
              cursor: "pointer",
              backgroundColor: "var(--rf-primary, #4f46e5)",
              color: "var(--rf-on-primary, #ffffff)",
              fontWeight: "700",
            },
            onClick: onTestRoll,
          },
          "Probar tirada",
        ),
        h(
          "button",
          {
            type: "button",
            style: {
              padding: "8px 14px",
              borderRadius: "var(--rf-r-pill, 9999px)",
              border: "1px solid var(--rf-outline-variant, #334155)",
              cursor: "pointer",
              backgroundColor: "var(--rf-surface-high, #1e293b)",
              color: "var(--rf-on-surface, #e2e8f0)",
              fontWeight: "600",
            },
            onClick: () => {
              setCfg({ ...DEFAULT_DICE_CONFIG });
              updateConfig({ ...DEFAULT_DICE_CONFIG }, true);
            },
          },
          "Restablecer",
        ),
      ),
      // Horizontal Tabs
      h(
        "div",
        { style: { display: "flex", flexDirection: "row", gap: "6px", width: "100%" } },
        tabBtn("appearance", "Estilo"),
        tabBtn("physics", "Física"),
        tabBtn("audio", "Audio"),
        tabBtn("sfx", "SFX"),
      ),
      // Appearance Tab
      tab === "appearance" &&
        h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: "10px" } },
          h(
            "label",
            { style: { display: "flex", flexDirection: "column", gap: "4px" } },
            h("span", { style: { color: "var(--rf-on-surface-variant, #94a3b8)", fontWeight: "600" } }, "Tema / Colorset"),
            h(
              "select",
              {
                style: selectStyle,
                value: cfg.colorset,
                onChange: (e: Event) => applyPatch({ colorset: (e.target as HTMLSelectElement).value }),
              },
              h("option", { value: "custom", style: optionStyle }, "Personalizado"),
              h("option", { value: "random", style: optionStyle }, "Aleatorio"),
              ...colorsetEntries.map(([id, cs]) =>
                h("option", { key: id, value: id, style: optionStyle }, cs.description || cs.name || id),
              ),
            ),
          ),
          cfg.colorset === "custom" &&
            h(
              "div",
              { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" } },
              h(
                "label",
                { style: cardRowStyle },
                h("span", null, "Fondo"),
                h("input", {
                  type: "color",
                  value: cfg.background,
                  onInput: (e: Event) => applyPatch({ background: (e.target as HTMLInputElement).value }),
                }),
              ),
              h(
                "label",
                { style: cardRowStyle },
                h("span", null, "Texto"),
                h("input", {
                  type: "color",
                  value: cfg.foreground,
                  onInput: (e: Event) => applyPatch({ foreground: (e.target as HTMLInputElement).value }),
                }),
              ),
              h(
                "label",
                { style: cardRowStyle },
                h("span", null, "Borde"),
                h("input", {
                  type: "color",
                  value: cfg.outline || "#000000",
                  onInput: (e: Event) => applyPatch({ outline: (e.target as HTMLInputElement).value }),
                }),
              ),
              h(
                "label",
                { style: cardRowStyle },
                h("span", null, "Aristas"),
                h("input", {
                  type: "color",
                  value: cfg.edge || cfg.background,
                  onInput: (e: Event) => applyPatch({ edge: (e.target as HTMLInputElement).value }),
                }),
              ),
            ),
          h(
            "label",
            { style: { display: "flex", flexDirection: "column", gap: "4px" } },
            h("span", { style: { color: "var(--rf-on-surface-variant, #94a3b8)", fontWeight: "600" } }, "Textura"),
            h(
              "select",
              {
                style: selectStyle,
                value: cfg.texture,
                onChange: (e: Event) => applyPatch({ texture: (e.target as HTMLSelectElement).value }),
              },
              ...textureEntries.map(([id]) =>
                h("option", { key: id, value: id, style: optionStyle }, id === "none" ? "Ninguna" : id),
              ),
            ),
          ),
          h(
            "label",
            { style: { display: "flex", flexDirection: "column", gap: "4px" } },
            h("span", { style: { color: "var(--rf-on-surface-variant, #94a3b8)", fontWeight: "600" } }, "Material PBR"),
            h(
              "select",
              {
                style: selectStyle,
                value: cfg.material,
                onChange: (e: Event) => applyPatch({ material: (e.target as HTMLSelectElement).value }),
              },
              ...materials.map((m) => h("option", { key: m, value: m, style: optionStyle }, m)),
            ),
          ),
        ),
      // Physics & Lighting Tab
      tab === "physics" &&
        h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: "10px" } },
          h(
            "label",
            { style: { display: "flex", flexDirection: "column", gap: "4px" } },
            h("span", { style: { color: "var(--rf-on-surface-variant, #94a3b8)", fontWeight: "600" } }, `Escala: ${cfg.scale.toFixed(2)}x`),
            h("input", {
              type: "range",
              min: "0.6",
              max: "1.8",
              step: "0.05",
              value: String(cfg.scale),
              onInput: (e: Event) => applyPatch({ scale: Number((e.target as HTMLInputElement).value) }),
            }),
          ),
          h(
            "label",
            { style: { display: "flex", flexDirection: "column", gap: "4px" } },
            h("span", { style: { color: "var(--rf-on-surface-variant, #94a3b8)", fontWeight: "600" } }, "Fuerza de lanzamiento"),
            h(
              "select",
              {
                style: selectStyle,
                value: cfg.throwingForce,
                onChange: (e: Event) =>
                  applyPatch({ throwingForce: (e.target as HTMLSelectElement).value as DiceUserConfig["throwingForce"] }),
              },
              h("option", { value: "weak", style: optionStyle }, "Suave"),
              h("option", { value: "medium", style: optionStyle }, "Media"),
              h("option", { value: "strong", style: optionStyle }, "Fuerte"),
            ),
          ),
          h(
            "label",
            { style: { display: "flex", flexDirection: "column", gap: "4px" } },
            h("span", { style: { color: "var(--rf-on-surface-variant, #94a3b8)", fontWeight: "600" } }, "Iluminación HDR (Ambiente)"),
            h(
              "select",
              {
                style: selectStyle,
                value: cfg.ambiance,
                onChange: (e: Event) => applyPatch({ ambiance: (e.target as HTMLSelectElement).value }, true),
              },
              ...Object.entries(AMBIANCE_LIST).map(([id, label]) =>
                h("option", { key: id, value: id, style: optionStyle }, label),
              ),
            ),
          ),
          h(
            "label",
            { style: { ...cardRowStyle, justifyContent: "flex-start", gap: "10px", cursor: "pointer" } },
            h("input", {
              type: "checkbox",
              checked: cfg.realisticLighting,
              onChange: (e: Event) =>
                applyPatch({ realisticLighting: (e.target as HTMLInputElement).checked }, true),
            }),
            h("span", null, "Iluminación PBR realista (HDR)"),
          ),
          h(
            "label",
            { style: { ...cardRowStyle, justifyContent: "flex-start", gap: "10px", cursor: "pointer" } },
            h("input", {
              type: "checkbox",
              checked: cfg.shadows,
              onChange: (e: Event) => applyPatch({ shadows: (e.target as HTMLInputElement).checked }, true),
            }),
            h("span", null, "Sombras en tiempo real"),
          ),
          h(
            "label",
            { style: { ...cardRowStyle, justifyContent: "flex-start", gap: "10px", cursor: "pointer" } },
            h("input", {
              type: "checkbox",
              checked: cfg.postProcessing,
              onChange: (e: Event) => applyPatch({ postProcessing: (e.target as HTMLInputElement).checked }, true),
            }),
            h("span", null, "Post-procesado (SMAA)"),
          ),
          h(
            "label",
            { style: { ...cardRowStyle, justifyContent: "flex-start", gap: "10px", cursor: "pointer" } },
            h("input", {
              type: "checkbox",
              checked: cfg.bloom,
              onChange: (e: Event) => applyPatch({ bloom: (e.target as HTMLInputElement).checked }, true),
            }),
            h("span", null, "Bloom"),
          ),
        ),
      // Audio Tab
      tab === "audio" &&
        h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: "10px" } },
          h(
            "label",
            { style: { ...cardRowStyle, justifyContent: "flex-start", gap: "10px", cursor: "pointer" } },
            h("input", {
              type: "checkbox",
              checked: cfg.sounds,
              onChange: (e: Event) => applyPatch({ sounds: (e.target as HTMLInputElement).checked }),
            }),
            h("span", null, "Activar sonidos 3D"),
          ),
          h(
            "label",
            { style: { display: "flex", flexDirection: "column", gap: "4px" } },
            h("span", { style: { color: "var(--rf-on-surface-variant, #94a3b8)", fontWeight: "600" } }, `Volumen: ${Math.round(cfg.volume * 100)}%`),
            h("input", {
              type: "range",
              min: "0",
              max: "1",
              step: "0.05",
              value: String(cfg.volume),
              onInput: (e: Event) => applyPatch({ volume: Number((e.target as HTMLInputElement).value) }),
            }),
          ),
          h(
            "label",
            { style: { display: "flex", flexDirection: "column", gap: "4px" } },
            h("span", { style: { color: "var(--rf-on-surface-variant, #94a3b8)", fontWeight: "600" } }, "Superficie de la mesa"),
            h(
              "select",
              {
                style: selectStyle,
                value: cfg.soundsSurface,
                onChange: (e: Event) =>
                  applyPatch({ soundsSurface: (e.target as HTMLSelectElement).value as DiceUserConfig["soundsSurface"] }),
              },
              h("option", { value: "felt", style: optionStyle }, "Fieltro (Tapete)"),
              h("option", { value: "wood", style: optionStyle }, "Madera"),
              h("option", { value: "metal", style: optionStyle }, "Metal"),
              h("option", { value: "glass", style: optionStyle }, "Vidrio"),
            ),
          ),
        ),
      // SFX Tab
      tab === "sfx" &&
        h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: "8px" } },
          ...cfg.sfxRules.map((rule, idx) =>
            h(
              "div",
              {
                key: rule.id,
                style: {
                  padding: "8px 10px",
                  borderRadius: "var(--rf-r-sm, 8px)",
                  backgroundColor: "var(--rf-surface-high, #0f172a)",
                  border: "1px solid var(--rf-outline-variant, #1e293b)",
                  display: "flex",
                  flexDirection: "row",
                  gap: "6px",
                  alignItems: "center",
                },
              },
              h(
                "select",
                {
                  style: { ...selectStyle, width: "68px", padding: "4px 6px", fontSize: "11px" },
                  value: rule.diceType,
                  onChange: (e: Event) => {
                    const next = [...cfg.sfxRules];
                    next[idx] = { ...rule, diceType: (e.target as HTMLSelectElement).value };
                    applyPatch({ sfxRules: next });
                  },
                },
                ...["any", "d4", "d6", "d8", "d10", "d12", "d20", "d100"].map((dt) =>
                  h("option", { key: dt, value: dt, style: optionStyle }, dt),
                ),
              ),
              h("input", {
                type: "text",
                style: {
                  width: "54px",
                  backgroundColor: "var(--rf-surface-low, #020617)",
                  color: "var(--rf-on-surface, #f1f5f9)",
                  border: "1px solid var(--rf-outline-variant, #334155)",
                  borderRadius: "var(--rf-r-xs, 6px)",
                  padding: "4px 6px",
                  fontSize: "11px",
                },
                value: rule.condition,
                placeholder: "20",
                onInput: (e: Event) => {
                  const next = [...cfg.sfxRules];
                  next[idx] = { ...rule, condition: (e.target as HTMLInputElement).value };
                  applyPatch({ sfxRules: next });
                },
              }),
              h(
                "select",
                {
                  style: { ...selectStyle, flex: "1 1 0%", padding: "4px 6px", fontSize: "11px" },
                  value: rule.effect,
                  onChange: (e: Event) => {
                    const next = [...cfg.sfxRules];
                    next[idx] = { ...rule, effect: (e.target as HTMLSelectElement).value as SfxRule["effect"] };
                    applyPatch({ sfxRules: next });
                  },
                },
                ...["confetti1", "confetti2", "confetti3", "sparkles", "spiral", "vortex", "impact", "epicwin", "epicfail"].map(
                  (ef) => h("option", { key: ef, value: ef, style: optionStyle }, ef),
                ),
              ),
              h("input", {
                type: "color",
                value: rule.color,
                onInput: (e: Event) => {
                  const next = [...cfg.sfxRules];
                  next[idx] = { ...rule, color: (e.target as HTMLInputElement).value };
                  applyPatch({ sfxRules: next });
                },
              }),
              h(
                "button",
                {
                  type: "button",
                  style: {
                    color: "var(--rf-error, #fb7185)",
                    backgroundColor: "transparent",
                    border: "none",
                    cursor: "pointer",
                    padding: "0 6px",
                    fontWeight: "700",
                  },
                  onClick: () => {
                    const next = cfg.sfxRules.filter((_, i) => i !== idx);
                    applyPatch({ sfxRules: next });
                  },
                },
                "✕",
              ),
            ),
          ),
          h(
            "button",
            {
              type: "button",
              style: {
                padding: "8px 12px",
                borderRadius: "var(--rf-r-pill, 9999px)",
                border: "1px solid var(--rf-outline-variant, #334155)",
                backgroundColor: "var(--rf-surface-high, #1e293b)",
                color: "var(--rf-on-surface, #e2e8f0)",
                fontWeight: "600",
                cursor: "pointer",
              },
              onClick: () => {
                const next: SfxRule[] = [
                  ...cfg.sfxRules,
                  {
                    id: `sfx-${Date.now()}`,
                    diceType: "d20",
                    condition: "20",
                    effect: "sparkles",
                    color: "#22d3ee",
                  },
                ];
                applyPatch({ sfxRules: next });
              },
            },
            "+ Añadir regla SFX",
          ),
        ),
    );
  };
}
