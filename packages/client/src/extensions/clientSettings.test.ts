import { describe, it, expect, beforeEach } from "vitest";
import { h } from "preact";
import type { ClientExtensionAPI, ClientSettingsTabRegistration } from "@rollforge/extension-api";
import {
  clearSettingsTabs,
  clearSettingsTabsFor,
  listExtensionSettingsTabs,
  registerSettingsTab,
  settingsTabFor,
  settingsTabsForExtension,
} from "./clientSettings";

function fakeApi(id: string): ClientExtensionAPI {
  return { context: { userId: id, sceneId: null, role: "GM" } } as unknown as ClientExtensionAPI;
}

function makeTab(
  id: string,
  overrides: Partial<ClientSettingsTabRegistration> = {},
): ClientSettingsTabRegistration {
  return {
    id,
    title: `Tab ${id}`,
    component: (() => h("div", null, id)) as ClientSettingsTabRegistration["component"],
    ...overrides,
  };
}

describe("client settings tab registry", () => {
  beforeEach(() => {
    clearSettingsTabs();
  });

  it("registers an extension settings tab and supports unsubscribe", () => {
    const api = fakeApi("ext-dice");
    const off = registerSettingsTab("ext-dice", makeTab("dice3d"), api);
    const found = settingsTabFor("dice3d");
    expect(found?.extensionId).toBe("ext-dice");
    expect(found?.api).toBe(api);
    expect(settingsTabsForExtension("ext-dice")).toHaveLength(1);

    off();
    expect(settingsTabFor("dice3d")).toBeUndefined();
    expect(listExtensionSettingsTabs()).toHaveLength(0);
  });

  it("accepts declarative fields without a custom component", () => {
    registerSettingsTab(
      "ext-rules",
      {
        id: "rules",
        title: "Reglas opcionales",
        fields: [
          {
            key: "critDouble",
            type: "boolean",
            label: "Críticos dobles",
            defaultValue: true,
            scope: "world",
          },
        ],
      },
      fakeApi("ext-rules"),
    );
    expect(settingsTabFor("rules")?.tab.fields).toHaveLength(1);
  });

  it("refuses tabs with neither component nor fields", () => {
    const warnings: string[] = [];
    registerSettingsTab(
      "ext-empty",
      { id: "empty", title: "Empty" },
      fakeApi("ext-empty"),
      (m) => warnings.push(m),
    );
    expect(settingsTabFor("empty")).toBeUndefined();
    expect(warnings[0]).toMatch(/neither fields nor component/);
  });

  it("refuses ids that collide with core settings tabs", () => {
    const warnings: string[] = [];
    registerSettingsTab("ext-a", makeTab("account"), fakeApi("ext-a"), (m) => warnings.push(m));
    registerSettingsTab("ext-a", makeTab("worlds"), fakeApi("ext-a"), (m) => warnings.push(m));
    expect(listExtensionSettingsTabs()).toHaveLength(0);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/collides with a core settings tab/);
  });

  it("replaces duplicate ids with a warning and sorts by order then title", () => {
    const warnings: string[] = [];
    registerSettingsTab(
      "ext-a",
      makeTab("beta", { title: "Beta", order: 50 }),
      fakeApi("ext-a"),
      (m) => warnings.push(m),
    );
    registerSettingsTab(
      "ext-b",
      makeTab("alpha", { title: "Alpha", order: 10 }),
      fakeApi("ext-b"),
      (m) => warnings.push(m),
    );
    registerSettingsTab(
      "ext-c",
      makeTab("beta", { title: "Beta Replaced", order: 50, category: "world" }),
      fakeApi("ext-c"),
      (m) => warnings.push(m),
    );

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/already registered/);
    expect(settingsTabFor("beta")?.extensionId).toBe("ext-c");
    expect(listExtensionSettingsTabs().map((e) => e.tab.id)).toEqual(["alpha", "beta"]);
    expect(listExtensionSettingsTabs("modules").map((e) => e.tab.id)).toEqual(["alpha"]);
    expect(listExtensionSettingsTabs("world").map((e) => e.tab.id)).toEqual(["beta"]);

    clearSettingsTabsFor("ext-b");
    expect(listExtensionSettingsTabs().map((e) => e.tab.id)).toEqual(["beta"]);
  });
});
