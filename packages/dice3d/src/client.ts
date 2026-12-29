import type { ClientExtensionAPI } from "@rollforge/extension-api";
import type { ChatMessageEvent, DiceResult } from "@rollforge/protocol";
import { DiceColors } from "./diceColors.js";
import { DEFAULT_DICE_CONFIG, DiceFactory, type DiceUserConfig } from "./diceFactory.js";
import { DiceScene } from "./diceScene.js";
import { DiceSFXManager } from "./sfxManager.js";
import { createDice3DPanel } from "./showcasePanel.js";
import { SoundManager } from "./soundManager.js";
import { ThrowEngine, type ThrowDieRequest } from "./throwEngine.js";

const STORAGE_KEY = "config";

export function extractThrowRequests(result: DiceResult | undefined): ThrowDieRequest[] {
  if (!result || !Array.isArray(result.terms)) return [];
  const requests: ThrowDieRequest[] = [];
  for (const term of result.terms) {
    const isFudge = Boolean(term?.roll?.fudge);
    const sides = isFudge ? 0 : Number(term?.roll?.sides ?? 6);
    const rolls = Array.isArray(term?.rolls) ? term.rolls : [];
    const keptPool = Array.isArray(term?.kept) ? [...term.kept] : null;

    for (const val of rolls) {
      let kept = true;
      if (keptPool) {
        const idx = keptPool.indexOf(val);
        if (idx >= 0) keptPool.splice(idx, 1);
        else kept = false;
      }

      if (isFudge) {
        requests.push({ type: "df", forcedResult: val, kept });
      } else if (sides === 100) {
        const clamped = Math.max(1, Math.min(100, Math.trunc(val)));
        const units = clamped % 10 === 0 ? 10 : clamped % 10;
        const tens = clamped === 100 ? 100 : Math.floor(clamped / 10) * 10 || 100;
        requests.push({ type: "d100", forcedResult: tens, kept });
        requests.push({ type: "d10u", forcedResult: units, kept });
      } else if (sides === 1000) {
        const clamped = Math.max(1, Math.min(1000, Math.trunc(val)));
        const units = clamped % 10 === 0 ? 10 : clamped % 10;
        const rem = clamped === 1000 ? 0 : clamped;
        const tensRaw = Math.floor((rem % 100) / 10) * 10;
        const tens = tensRaw === 0 ? 100 : tensRaw;
        const hundredsRaw = Math.floor(rem / 100) * 100;
        const hundreds = hundredsRaw === 0 ? 1000 : hundredsRaw;
        requests.push({ type: "d1000", forcedResult: hundreds, kept });
        requests.push({ type: "d100", forcedResult: tens, kept });
        requests.push({ type: "d10u", forcedResult: units, kept });
      } else {
        const type = [2, 3, 4, 5, 6, 8, 10, 12, 20].includes(sides) ? `d${sides}` : "d20";
        requests.push({ type, forcedResult: val, kept });
      }
    }
  }
  return requests;
}

export async function activate(api: ClientExtensionAPI): Promise<void> {
  const resolveAssetUrl = (rel: string) => api.assets?.url(rel) ?? rel;

  let config: DiceUserConfig = { ...DEFAULT_DICE_CONFIG };
  const saved = await api.storage?.get<Partial<DiceUserConfig>>(STORAGE_KEY);
  if (saved && typeof saved === "object") {
    config = { ...DEFAULT_DICE_CONFIG, ...saved };
  }

  const factory = new DiceFactory(resolveAssetUrl);
  const soundManager = new SoundManager(resolveAssetUrl);
  const sfxManager = new DiceSFXManager(resolveAssetUrl, soundManager);

  const syncManagers = () => {
    factory.realisticLighting = config.realisticLighting;
    factory.shadows = config.shadows;
    factory.shadowQuality = config.shadowQuality;
    factory.ambiance = config.ambiance;
    soundManager.sounds = config.sounds;
    soundManager.volume = config.volume;
    soundManager.soundsSurface = config.soundsSurface;
  };
  syncManagers();

  let overlay: HTMLDivElement | null = null;
  let diceScene: DiceScene | null = null;
  let throwEngine: ThrowEngine | null = null;
  let initPromise: Promise<void> | null = null;

  const ensureScene = async () => {
    if (throwEngine && diceScene) return;
    if (initPromise) return initPromise;
    initPromise = (async () => {
      await DiceColors.loadTextures(resolveAssetUrl);

      overlay = document.createElement("div");
      overlay.id = "rollforge-dice3d-overlay";
      overlay.style.cssText =
        "position:fixed;inset:0;pointer-events:none;z-index:60;overflow:hidden;";
      document.body.appendChild(overlay);

      diceScene = new DiceScene(overlay, factory, resolveAssetUrl, config.postProcessing, config.bloom);
      await diceScene.initialize({ width: window.innerWidth, height: window.innerHeight });
      factory.setScale(diceScene.display.scale);

      throwEngine = new ThrowEngine(diceScene, factory, soundManager, sfxManager);
      await throwEngine.initPhysics(config.scale);

      let resizeTimer: ReturnType<typeof setTimeout> | null = null;
      window.addEventListener("resize", () => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          if (!diceScene) return;
          diceScene.setScene({ width: window.innerWidth, height: window.innerHeight });
          factory.setScale(diceScene.display.scale);
          void throwEngine?.initPhysics(config.scale);
        }, 120);
      });
    })();
    return initPromise;
  };

  const rebuildScene = async () => {
    throwEngine?.dispose();
    throwEngine = null;
    diceScene?.dispose();
    diceScene = null;
    overlay?.remove();
    overlay = null;
    initPromise = null;
    factory.disposeCachedMaterials();
    await ensureScene();
  };

  const updateConfig = (next: DiceUserConfig, needsRebuild = false) => {
    config = next;
    syncManagers();
    void api.storage?.set(STORAGE_KEY, config);
    if (needsRebuild && throwEngine) {
      void rebuildScene();
    }
  };

  const triggerTestRoll = () => {
    void (async () => {
      try {
        await ensureScene();
        const sample: ThrowDieRequest[] = [
          { type: "d20", forcedResult: 20, kept: true },
          { type: "d6", forcedResult: 6, kept: true },
          { type: "d10", forcedResult: 10, kept: true },
          { type: "d8", forcedResult: 8, kept: true },
        ];
        await throwEngine?.throwDice(sample, config);
      } catch (err) {
        console.error("[dice3d] Test roll failed:", err);
      }
    })();
  };

  api.hooks.on("chatMessage", (raw: unknown) => {
    const ev = raw as ChatMessageEvent | undefined;
    if (!ev || ev.kind !== "roll" || !ev.result) return;
    const reqs = extractThrowRequests(ev.result);
    if (reqs.length === 0) return;
    void (async () => {
      try {
        await ensureScene();
        await throwEngine?.throwDice(reqs, config);
      } catch (err) {
        console.error("[dice3d] Roll failed:", err);
      }
    })();
  });

  const panelComponent = createDice3DPanel(api, () => config, updateConfig, triggerTestRoll);
  if (api.ui.registerSettingsTab) {
    api.ui.registerSettingsTab({
      id: "dice3d",
      title: "Dados 3D",
      description:
        "Apariencia PBR, física, iluminación HDR, sonidos y efectos especiales de dados 3D.",
      icon: "nf-fa-dice_d20",
      category: "modules",
      component: panelComponent,
    });
  } else {
    api.ui.registerPanel({
      id: "dice3d-settings",
      title: "Dados 3D",
      icon: "🎲",
      component: panelComponent,
    });
  }
}
