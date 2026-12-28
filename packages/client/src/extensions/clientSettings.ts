import { signal } from "@preact/signals";
import type {
  ClientExtensionAPI,
  ClientSettingsCategory,
  ClientSettingsTabRegistration,
} from "@rollforge/extension-api";

export interface ClientSettingsTabEntry {
  tab: ClientSettingsTabRegistration;
  api: ClientExtensionAPI;
  extensionId: string;
}

const settingsTabs = signal<readonly ClientSettingsTabEntry[]>([]);

export const CORE_SETTINGS_TAB_IDS: ReadonlySet<string> = new Set([
  "account",
  "appearance",
  "audio",
  "shortcuts",
  "worlds",
  "users",
  "extensions",
]);

export function registerSettingsTab(
  extensionId: string,
  tab: ClientSettingsTabRegistration,
  api: ClientExtensionAPI,
  onError?: (message: string) => void,
): () => void {
  if (CORE_SETTINGS_TAB_IDS.has(tab.id) || extensionId === "core") {
    onError?.(
      `[settings] settings tab id "${tab.id}" collides with a core settings tab; not registered`,
    );
    return () => {};
  }
  if (!tab.component && (!tab.fields || tab.fields.length === 0)) {
    onError?.(
      `[settings] settings tab "${tab.id}" from "${extensionId}" defines neither fields nor component; not registered`,
    );
    return () => {};
  }

  const entry: ClientSettingsTabEntry = { tab, api, extensionId };
  const existingIdx = settingsTabs.value.findIndex((e) => e.tab.id === tab.id);
  if (existingIdx >= 0) {
    onError?.(
      `[settings] settings tab id "${tab.id}" was already registered by "${settingsTabs.value[existingIdx]!.extensionId}"; replacing it with "${extensionId}"`,
    );
    settingsTabs.value = settingsTabs.value.map((e, i) => (i === existingIdx ? entry : e));
  } else {
    settingsTabs.value = [...settingsTabs.value, entry];
  }

  return () => {
    settingsTabs.value = settingsTabs.value.filter((e) => e !== entry);
  };
}

export function listExtensionSettingsTabs(
  category?: ClientSettingsCategory,
): readonly ClientSettingsTabEntry[] {
  const list = settingsTabs.value.filter((e) =>
    category ? (e.tab.category ?? "modules") === category : true,
  );
  return [...list].sort((a, b) => {
    const orderDiff = (a.tab.order ?? 100) - (b.tab.order ?? 100);
    if (orderDiff !== 0) return orderDiff;
    return a.tab.title.localeCompare(b.tab.title);
  });
}

export function settingsTabFor(id: string): ClientSettingsTabEntry | undefined {
  return settingsTabs.value.find((e) => e.tab.id === id);
}

export function settingsTabsForExtension(extensionId: string): readonly ClientSettingsTabEntry[] {
  return listExtensionSettingsTabs().filter((e) => e.extensionId === extensionId);
}

export function clearSettingsTabsFor(extensionId: string): void {
  settingsTabs.value = settingsTabs.value.filter((e) => e.extensionId !== extensionId);
}

export function clearSettingsTabs(): void {
  settingsTabs.value = [];
}
