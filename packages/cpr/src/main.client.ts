import type { ClientExtensionAPI } from "@rollforge/extension-api";
import { bindHost } from "./host";
import { CPR_ITEM_TYPES } from "./shared/datamodels";
import { BlackIceSheet } from "./ui/actors/BlackIceSheet";
import { ContainerSheet } from "./ui/actors/ContainerSheet";
import { DemonSheet } from "./ui/actors/DemonSheet";
import { MookSheet } from "./ui/actors/MookSheet";
import { CharacterSheet } from "./ui/character/CharacterSheet";
import { CprDamageAppliedChatCard, CprRollChatCard } from "./ui/chat/CprChatCards";
import { DvHudWidget } from "./ui/hud/DvHudWidget";
import { ItemSheet } from "./ui/items/ItemSheet";
import { CprSettingsPanel } from "./ui/settings/CprSettingsPanel";
import { CPR_THEME } from "./ui/theme/cprTheme";

const CPR_STYLE_LINK_ID = "cpr-styles";
const CPR_SCOPE_LINK_ID = "cpr-scope-styles";

function injectStylesheet(id: string, href: string): void {
  if (typeof document === "undefined") return;
  const existing = document.getElementById(id) as HTMLLinkElement | null;
  if (existing) {
    if (existing.getAttribute("href") !== href) {
      existing.setAttribute("href", href);
    }
    return;
  }
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = href;
  document.head.appendChild(link);
}

export function activate(api: ClientExtensionAPI): void {
  bindHost(api);
  const cacheBust = `?v=${Date.now()}`;
  injectStylesheet(CPR_STYLE_LINK_ID, `${api.assets.url("css/main.css")}${cacheBust}`);
  injectStylesheet(CPR_SCOPE_LINK_ID, `${api.assets.url("css/rollforge-scope.css")}${cacheBust}`);

  api.ui.registerTheme?.(CPR_THEME);

  api.ui.registerSheet({
    documentType: "cpr-character",
    component: CharacterSheet,
    default: true,
    initialWidth: 840,
  });

  api.ui.registerSheet({
    documentType: "cpr-mook",
    component: MookSheet,
    default: true,
    initialWidth: 660,
  });

  api.ui.registerSheet({
    documentType: "cpr-container",
    component: ContainerSheet,
    default: true,
    initialWidth: 720,
  });

  api.ui.registerSheet({
    documentType: "cpr-black-ice",
    component: BlackIceSheet,
    default: true,
    initialWidth: 620,
  });

  api.ui.registerSheet({
    documentType: "cpr-demon",
    component: DemonSheet,
    default: true,
    initialWidth: 590,
  });

  for (const itemType of CPR_ITEM_TYPES) {
    api.ui.registerSheet({
      documentType: itemType,
      component: ItemSheet,
      default: true,
      initialWidth: 540,
    });
    api.ui.registerSheet({
      documentType: itemType.replace(/^cpr-/, "cpr-compendium-"),
      component: ItemSheet,
      default: true,
      initialWidth: 540,
    });
  }

  api.ui.registerChatCardRenderer?.({
    kind: "cpr-roll",
    component: CprRollChatCard,
  });

  api.ui.registerChatCardRenderer?.({
    kind: "cpr-damage-applied",
    component: CprDamageAppliedChatCard,
  });

  api.ui.registerTokenHudButton?.({
    id: "cpr-dv-table",
    label: "Tabla de DV",
    component: DvHudWidget,
  });

  api.ui.registerPanel({
    id: "cpr-settings",
    title: "Ajustes CPR",
    icon: "nf-cod-gear",
    component: CprSettingsPanel,
  });
}
