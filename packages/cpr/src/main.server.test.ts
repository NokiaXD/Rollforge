import { describe, expect, it } from "vitest";
import type { Document } from "@rollforge/protocol";
import type { RpcHandler, RpcHandlerCtx, ServerExtensionAPI } from "@rollforge/extension-api/server";
import { CORE_CYBERWARE, CORE_SKILLS } from "./shared/coreDefaults";
import { registerCprRpcs } from "./main.server";

function createMockServerApi(diceTotal: number | number[] = 7) {
  const docs = new Map<string, Document>();
  const rpcs = new Map<string, RpcHandler<any, any>>();
  const chatMessages: Array<{ message: string; opts?: any }> = [];
  const tokenMap = new Map<string, any>();
  const worldSettings = new Map<string, unknown>();
  let rollCallIdx = 0;

  const api = {
    documents: {
      async get<T extends Document = Document>(id: string): Promise<T | null> {
        const d = docs.get(id);
        return d ? (structuredClone(d) as T) : null;
      },
      async create<T extends Document>(input: Omit<T, "_rev">): Promise<T> {
        const created = { ...structuredClone(input), _rev: 1 } as T;
        docs.set(created.id, created);
        return structuredClone(created);
      },
      async update<T extends Document>(id: string, patch: Partial<T>): Promise<T> {
        const existing = docs.get(id);
        if (!existing) throw new Error(`Document not found: ${id}`);
        const updated = { ...existing, ...structuredClone(patch), _rev: existing._rev + 1 } as T;
        docs.set(id, updated);
        return structuredClone(updated);
      },
      async delete(id: string): Promise<void> {
        docs.delete(id);
      },
      async list<T extends Document = Document>(type: string) {
        const items = [...docs.values()].filter((d) => d.type === type) as T[];
        return { items, total: items.length, hasMore: false };
      },
      async listChildren<T extends Document = Document>(parentId: string, opts?: { type?: string }) {
        const items = [...docs.values()].filter(
          (d) => d.parentId === parentId && (!opts?.type || d.type === opts.type),
        ) as T[];
        return { items, total: items.length, hasMore: false };
      },
      async query<T extends Document = Document>(type: string, filter: (doc: T) => boolean) {
        const items = [...docs.values()].filter((d) => d.type === type && filter(d as T)) as T[];
        return { items, total: items.length, hasMore: false };
      },
      registerMigrations: () => ({ ok: true as const }),
    },
    dice: {
      async roll(notation: string) {
        const total = Array.isArray(diceTotal)
          ? (diceTotal[rollCallIdx++] ?? diceTotal[diceTotal.length - 1] ?? 7)
          : diceTotal;
        return {
          notation,
          total,
          terms: [],
        } as any;
      },
    },
    chat: {
      async send(message: string, opts?: any) {
        chatMessages.push({ message, opts });
      },
      registerCommand() {},
    },
    tokens: {
      async listInScene(sceneId: string) {
        return [...tokenMap.values()].filter((t) => t.sceneId === sceneId);
      },
      async update(sceneId: string, tokenId: string, patch: any) {
        const key = `${sceneId}:${tokenId}`;
        const existing = tokenMap.get(key);
        if (!existing) throw new Error(`Token not found: ${tokenId}`);
        const updated = { ...existing, ...structuredClone(patch) };
        tokenMap.set(key, updated);
        return updated;
      },
    },
    rpc: {
      register<TInput, TResult>(method: string, handler: RpcHandler<TInput, TResult>) {
        rpcs.set(method, handler);
      },
    },
    worldSettings: {
      async get<T = unknown>(key: string): Promise<T | undefined> {
        return worldSettings.get(key) as T | undefined;
      },
      async set<T = unknown>(key: string, value: T): Promise<void> {
        worldSettings.set(key, value);
      },
      async getAll(): Promise<Record<string, unknown>> {
        return Object.fromEntries(worldSettings.entries());
      },
    },
  } as unknown as ServerExtensionAPI;

  registerCprRpcs(api);

  const gmCtx: RpcHandlerCtx = { userId: "gm-1", role: "GM", isGM: true };
  const playerCtx: RpcHandlerCtx = { userId: "player-1", role: "Player", isGM: false };

  async function call<T = any>(method: string, input: unknown, ctx = gmCtx): Promise<T> {
    const handler = rpcs.get(method);
    if (!handler) throw new Error(`RPC not registered: ${method}`);
    return (await handler(input, ctx)) as T;
  }

  return { docs, tokenMap, worldSettings, call, chatMessages, gmCtx, playerCtx };
}

describe("CPR server RPCs", () => {
  it("creates an actor with 63 core skills and 3 foundational cyberware", async () => {
    const { docs, call, playerCtx } = createMockServerApi();

    await expect(
      call("cpr:createActorWithDefaults", { name: "Johnny", type: "cpr-character" }, playerCtx),
    ).rejects.toThrow(/GM role/);

    const res = await call("cpr:createActorWithDefaults", {
      id: "char-1",
      name: "Johnny",
      type: "cpr-character",
    });

    expect(res.actor.id).toBe("char-1");
    expect(res.createdItemsCount).toBe(CORE_SKILLS.length + CORE_CYBERWARE.length);
    const children = [...docs.values()].filter((d) => d.parentId === "char-1");
    expect(children.filter((d) => d.type === "cpr-skill")).toHaveLength(CORE_SKILLS.length);
    expect(children.filter((d) => d.type === "cpr-cyberware")).toHaveLength(CORE_CYBERWARE.length);
    expect((res.actor.system as any).installedItems.list).toHaveLength(CORE_CYBERWARE.length);
  });

  it("adds, equips, transfers, and deletes items while recomputing derived stats", async () => {
    const { docs, call } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-a",
      name: "Alice",
      type: "cpr-character",
      skipDefaults: true,
    });
    await call("cpr:createActorWithDefaults", {
      id: "char-b",
      name: "Bob",
      type: "cpr-container",
      skipDefaults: true,
    });

    const added = await call("cpr:addItem", {
      actorId: "char-a",
      id: "armor-1",
      type: "cpr-armor",
      name: "Light Armorjack",
      system: {
        isBodyLocation: true,
        bodyLocation: { sp: 11, ablation: 0 },
      },
    });
    expect(added.item.parentId).toBe("char-a");

    const equipped = await call("cpr:equipItem", {
      actorId: "char-a",
      itemId: "armor-1",
      equipped: "equipped",
    });
    expect(equipped.derived.armor.body.value).toBe(11);
    expect((docs.get("char-a")?.system as any).externalData.currentArmorBody.value).toBe(11);

    await call("cpr:transferItem", {
      fromActorId: "char-a",
      toActorId: "char-b",
      itemId: "armor-1",
    });
    expect(docs.get("armor-1")?.parentId).toBe("char-b");
    expect((docs.get("armor-1")?.system as any).equipped).toBe("owned");
    expect((docs.get("char-a")?.system as any).externalData.currentArmorBody.value).toBe(0);

    await call("cpr:deleteItem", {
      actorId: "char-b",
      itemId: "armor-1",
    });
    expect(docs.has("armor-1")).toBe(false);
  });

  it("installs and uninstalls cyberware, updating slots, humanity, and EMP", async () => {
    const { docs, call } = createMockServerApi(12);
    await call("cpr:createActorWithDefaults", {
      id: "char-cw",
      name: "V",
      type: "cpr-character",
    });

    await call("cpr:addItem", {
      actorId: "char-cw",
      id: "cw-subdermal",
      type: "cpr-cyberware",
      name: "Subdermal Armor",
      system: {
        type: "cyberwareExternal",
        isFoundational: false,
        size: 2,
        humanityLoss: { static: 14, roll: "4d6" },
      },
    });

    const installed = await call("cpr:installCyberware", {
      actorId: "char-cw",
      itemId: "cw-subdermal",
      humanityLossType: "roll",
    });
    expect(installed.installed).toBe(true);
    expect(installed.humanityLoss).toBe(12);
    // Default emp.max = 6 -> 60 - 12 = 48 -> emp.value = 4
    expect(installed.derived.humanity.value).toBe(48);
    expect(installed.derived.effectiveStats.emp).toBe(4);
    const targetDoc = docs.get(installed.targetId);
    expect((targetDoc?.system as any).installedItems.list).toContain("cw-subdermal");

    const uninstalled = await call("cpr:uninstallCyberware", {
      actorId: "char-cw",
      itemId: "cw-subdermal",
    });
    expect(uninstalled.uninstalled).toBe(true);
    expect((docs.get(installed.targetId)?.system as any).installedItems.list).not.toContain(
      "cw-subdermal",
    );
  });

  it("supports nested cyberware installation, slot validation, and recursive uninstallation", async () => {
    const { docs, call } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-nested",
      name: "Netrunner",
      type: "cpr-character",
    });

    await call("cpr:addItem", {
      actorId: "char-nested",
      id: "cw-neural",
      type: "cpr-cyberware",
      name: "Neural Link",
      system: {
        type: "neuralWare",
        isFoundational: true,
        humanityLoss: { static: 7, roll: "2d6" },
        installedItems: {
          allowed: true,
          allowedTypes: ["cyberware", "itemUpgrade"],
          list: [],
          slots: 5,
          usedSlots: 0,
        },
      },
    });
    await call("cpr:addItem", {
      actorId: "char-nested",
      id: "cw-socket",
      type: "cpr-cyberware",
      name: "Chipware Socket",
      system: {
        type: "neuralWare",
        isFoundational: false,
        size: 1,
        humanityLoss: { static: 7, roll: "2d6" },
        installedItems: {
          allowed: true,
          allowedTypes: ["cyberware"],
          list: [],
          slots: 1,
          usedSlots: 0,
        },
      },
    });
    await call("cpr:addItem", {
      actorId: "char-nested",
      id: "cw-chip",
      type: "cpr-cyberware",
      name: "Tactile Boost",
      system: {
        type: "neuralWare",
        isFoundational: false,
        size: 1,
        humanityLoss: { static: 7, roll: "2d6" },
      },
    });
    await call("cpr:addItem", {
      actorId: "char-nested",
      id: "cw-chip-2",
      type: "cpr-cyberware",
      name: "Extra Chip",
      system: {
        type: "neuralWare",
        isFoundational: false,
        size: 1,
        humanityLoss: { static: 7, roll: "2d6" },
      },
    });

    // Option without foundational fails
    await expect(
      call("cpr:installCyberware", {
        actorId: "char-nested",
        itemId: "cw-socket",
        humanityLossType: "static",
      }),
    ).rejects.toThrow(/No compatible installed cyberware/);

    // Install foundational Neural Link (static 7 HL -> 60 - 7 = 53, max 58)
    const r1 = await call("cpr:installCyberware", {
      actorId: "char-nested",
      itemId: "cw-neural",
      humanityLossType: "static",
    });
    expect(r1.targetId).toBe("char-nested");
    expect(r1.humanityLoss).toBe(7);
    expect(r1.derived.humanity.max).toBe(58);
    expect(r1.derived.humanity.value).toBe(53);

    // Install Chipware Socket into Neural Link
    const r2 = await call("cpr:installCyberware", {
      actorId: "char-nested",
      itemId: "cw-socket",
      targetId: "cw-neural",
      humanityLossType: "none",
    });
    expect(r2.targetId).toBe("cw-neural");
    expect(r2.humanityLoss).toBe(0);
    expect((docs.get("cw-neural")?.system as any).installedItems.usedSlots).toBe(1);

    // Install Tactile Boost into Chipware Socket (nested level 3!)
    const r3 = await call("cpr:installCyberware", {
      actorId: "char-nested",
      itemId: "cw-chip",
      targetId: "cw-socket",
      humanityLossType: "static",
    });
    expect(r3.targetId).toBe("cw-socket");
    expect(r3.derived.humanity.cyberwarePenalty).toBe(6); // 2 + 2 + 2
    expect(r3.derived.humanity.max).toBe(54);

    // Socket is now full (1/1)
    await expect(
      call("cpr:installCyberware", {
        actorId: "char-nested",
        itemId: "cw-chip-2",
        targetId: "cw-socket",
      }),
    ).rejects.toThrow(/No compatible installed cyberware/);

    // Recursive uninstall of Neural Link clears both socket and chip
    const uninst = await call("cpr:uninstallCyberware", {
      actorId: "char-nested",
      itemId: "cw-neural",
    });
    expect(uninst.nestedUninstalled).toEqual(["cw-socket", "cw-chip"]);
    expect((docs.get("cw-neural")?.system as any).installedItems.list).toEqual([]);
    expect((docs.get("cw-socket")?.system as any).installedItems.list).toEqual([]);
    expect(uninst.derived.humanity.cyberwarePenalty).toBe(0);
    expect(uninst.derived.humanity.max).toBe(60);
  });

  it("updates ledgers for wealth and hp with transaction history", async () => {
    const { call } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-ledger",
      name: "Fixer",
      type: "cpr-character",
      skipDefaults: true,
    });

    const addCash = await call("cpr:updateLedger", {
      actorId: "char-ledger",
      property: "wealth",
      action: "delta",
      value: 500,
      reason: "Gig payout",
    });
    expect(addCash.value).toBe(500);
    expect(addCash.transactions).toHaveLength(1);

    const dmg = await call("cpr:updateLedger", {
      actorId: "char-ledger",
      property: "hp",
      action: "delta",
      value: -25,
      reason: "Shotgun hit",
    });
    expect(dmg.value).toBe(15);
    expect(dmg.derived.currentWoundState).toBe("seriouslyWounded");

    const cleared = await call("cpr:updateLedger", {
      actorId: "char-ledger",
      property: "wealth",
      action: "clear",
    });
    expect(cleared.value).toBe(0);
    expect(cleared.transactions).toHaveLength(0);
  });

  it("rolls exploding d10 checks and spends luck", async () => {
    const { docs, call, chatMessages } = createMockServerApi([10, 4]);
    await call("cpr:createActorWithDefaults", {
      id: "char-roll",
      name: "Solo",
      type: "cpr-character",
      skipDefaults: true,
    });

    const card = await call("cpr:rollCheck", {
      actorId: "char-roll",
      title: "Attack: Heavy Pistol",
      kind: "attack",
      baseMod: 10,
      luckSpent: 2,
      situationalMod: 1,
      fireMode: "single",
    });

    expect(card.isCritSuccess).toBe(true);
    expect(card.initialDie).toBe(10);
    expect(card.followUpDie).toBe(4);
    expect(card.total).toBe(10 + 4 + 10 + 2 + 1);
    expect((docs.get("char-roll")?.system as any).stats.luck.value).toBe(4);
    expect(chatMessages).toHaveLength(1);
    expect(chatMessages[0]?.opts?.card?.kind).toBe("cpr-roll");
  });

  it("applies damage with SP penetration, ablation, and headshot multiplier", async () => {
    const { docs, call, chatMessages } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-target",
      name: "Target",
      type: "cpr-character",
      skipDefaults: true,
    });

    await call("cpr:addItem", {
      actorId: "char-target",
      id: "armor-head",
      type: "cpr-armor",
      name: "Headjack",
      system: {
        isHeadLocation: true,
        isBodyLocation: false,
        equipped: "equipped",
        headLocation: { sp: 11, ablation: 0 },
      },
    });

    const targetDoc = docs.get("char-target")!;
    docs.set("char-target", {
      ...targetDoc,
      system: {
        ...(targetDoc.system as any),
        externalData: {
          ...(targetDoc.system as any).externalData,
          currentArmorHead: { id: "armor-head", value: 11 },
        },
      },
    });

    const res = await call("cpr:applyDamage", {
      targetActorId: "char-target",
      damage: 14,
      location: "head",
      sourceName: "Heavy Pistol",
    });

    expect(res.effectiveSp).toBe(11);
    expect(res.hpDamage).toBe(6); // (14 - 11) * 2
    expect(res.spAblated).toBe(1);
    expect((docs.get("armor-head")?.system as any).headLocation.ablation).toBe(1);
    expect(chatMessages).toHaveLength(1);
    expect(chatMessages[0]?.opts?.card?.kind).toBe("cpr-damage-applied");
  });

  it("saves the selected DV table on token flags via cpr:setTokenDvTable", async () => {
    const { tokenMap, call } = createMockServerApi();
    tokenMap.set("scene-1:tok-1", {
      id: "tok-1",
      sceneId: "scene-1",
      flags: { otherExt: { keep: true } },
    });

    const res = await call("cpr:setTokenDvTable", {
      sceneId: "scene-1",
      tokenId: "tok-1",
      dvTable: "DV Assault Rifle",
    });

    expect(res).toEqual({
      sceneId: "scene-1",
      tokenId: "tok-1",
      dvTable: "DV Assault Rifle",
    });
    expect(tokenMap.get("scene-1:tok-1")?.flags).toEqual({
      otherExt: { keep: true },
      cpr: { dvTable: "DV Assault Rifle" },
    });
  });

  it("applies worldSettings for autoAblation, defaultAblationAmount, and headshotMultiplier", async () => {
    const { docs, worldSettings, call } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-ws",
      type: "cpr-character",
      name: "Target",
    });
    await call("cpr:addItem", {
      actorId: "char-ws",
      id: "armor-ws-head",
      type: "cpr-armor",
      name: "Helmet",
      system: {
        isHeadLocation: true,
        isBodyLocation: false,
        equipped: "equipped",
        headLocation: { sp: 10, ablation: 0 },
      },
    });
    const targetDoc = docs.get("char-ws")!;
    docs.set("char-ws", {
      ...targetDoc,
      system: {
        ...(targetDoc.system as any),
        externalData: {
          ...(targetDoc.system as any).externalData,
          currentArmorHead: { id: "armor-ws-head", value: 10 },
        },
      },
    });

    worldSettings.set("autoAblation", false);
    worldSettings.set("headshotMultiplier", 3);
    const noAblate = await call("cpr:applyDamage", {
      targetActorId: "char-ws",
      damage: 13,
      location: "head",
    });
    expect(noAblate.hpDamage).toBe(9);
    expect(noAblate.spAblated).toBe(0);
    expect((docs.get("armor-ws-head")?.system as any).headLocation.ablation).toBe(0);

    worldSettings.set("autoAblation", true);
    worldSettings.set("defaultAblationAmount", 2);
    const ablateTwo = await call("cpr:applyDamage", {
      targetActorId: "char-ws",
      damage: 13,
      location: "head",
    });
    expect(ablateTwo.spAblated).toBe(2);
    expect((docs.get("armor-ws-head")?.system as any).headLocation.ablation).toBe(2);
  });

  it("enforces 2-hand limit, single cyberdeck, auto-tracked armor, unload on owned, and derez on unequip in cpr:equipItem", async () => {
    const { call, docs } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-eq",
      type: "cpr-character",
      name: "Equip Tester",
    });

    // Two-handed weapon + 1-handed weapon -> exceeds 2 hands
    await call("cpr:addItem", {
      actorId: "char-eq",
      id: "wpn-rifle",
      type: "cpr-weapon",
      name: "Assault Rifle",
      system: { handsReq: 2, equipped: "carried", isRanged: true },
    });
    await call("cpr:addItem", {
      actorId: "char-eq",
      id: "ammo-rifle",
      type: "cpr-ammo",
      name: "Rifle Ammo",
      system: { amount: 10 },
    });
    // Simulate loaded ammo in rifle
    const rifleDoc = docs.get("wpn-rifle")!;
    docs.set("wpn-rifle", {
      ...rifleDoc,
      system: {
        ...(rifleDoc.system as any),
        magazine: { value: 5, max: 25, ammoData: { uuid: "ammo-rifle", name: "Rifle Ammo" } },
      },
    });
    await call("cpr:addItem", {
      actorId: "char-eq",
      id: "wpn-pistol",
      type: "cpr-weapon",
      name: "Medium Pistol",
      system: { handsReq: 1, equipped: "carried" },
    });

    await call("cpr:equipItem", {
      actorId: "char-eq",
      itemId: "wpn-rifle",
      equipped: "equipped",
    });
    await expect(
      call("cpr:equipItem", {
        actorId: "char-eq",
        itemId: "wpn-pistol",
        equipped: "equipped",
      }),
    ).rejects.toThrow(/2/);

    // Setting rifle to "owned" unloads ammo back to ammo item
    await call("cpr:equipItem", {
      actorId: "char-eq",
      itemId: "wpn-rifle",
      equipped: "owned",
    });
    expect((docs.get("wpn-rifle")?.system as any).magazine.value).toBe(0);
    expect((docs.get("wpn-rifle")?.system as any).magazine.ammoData).toBeNull();
    expect((docs.get("ammo-rifle")?.system as any).amount).toBe(15);

    // Single equipped cyberdeck + derez installed programs on unequip
    await call("cpr:addItem", {
      actorId: "char-eq",
      id: "prog-1",
      type: "cpr-program",
      name: "Sword",
      system: { isRezzed: true },
    });
    await call("cpr:addItem", {
      actorId: "char-eq",
      id: "deck-1",
      type: "cpr-cyberdeck",
      name: "Deck One",
      system: {
        equipped: "carried",
        installedItems: { allowed: true, allowedTypes: ["program"], list: ["prog-1"], slots: 7, usedSlots: 1 },
      },
    });
    await call("cpr:addItem", {
      actorId: "char-eq",
      id: "deck-2",
      type: "cpr-cyberdeck",
      name: "Deck Two",
      system: { equipped: "carried" },
    });

    await call("cpr:equipItem", { actorId: "char-eq", itemId: "deck-1", equipped: "equipped" });
    await expect(
      call("cpr:equipItem", { actorId: "char-eq", itemId: "deck-2", equipped: "equipped" }),
    ).rejects.toThrow(/already equipped/);

    await call("cpr:equipItem", { actorId: "char-eq", itemId: "deck-1", equipped: "carried" });
    expect((docs.get("prog-1")?.system as any).isRezzed).toBe(false);

    // Armor auto-tracking
    await call("cpr:addItem", {
      actorId: "char-eq",
      id: "arm-auto",
      type: "cpr-armor",
      name: "Light Armorjack",
      system: {
        equipped: "carried",
        isBodyLocation: true,
        isHeadLocation: true,
        bodyLocation: { sp: 11, ablation: 0 },
        headLocation: { sp: 11, ablation: 0 },
      },
    });
    await call("cpr:equipItem", { actorId: "char-eq", itemId: "arm-auto", equipped: "equipped" });
    const actorExt = (docs.get("char-eq")?.system as any).externalData;
    expect(actorExt.currentArmorBody.id).toBe("arm-auto");
    expect(actorExt.currentArmorHead.id).toBe("arm-auto");

    await call("cpr:equipItem", { actorId: "char-eq", itemId: "arm-auto", equipped: "carried" });
    const clearedExt = (docs.get("char-eq")?.system as any).externalData;
    expect(clearedExt.currentArmorBody.id).toBe("");
    expect(clearedExt.currentArmorHead.id).toBe("");
  });

  it("ablates all equipped armors covering a location and repairs armor", async () => {
    const { call, docs } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-arm",
      type: "cpr-character",
      name: "Armored",
    });

    await call("cpr:addItem", {
      actorId: "char-arm",
      id: "arm-outer",
      type: "cpr-armor",
      name: "Outer Kevlar",
      system: {
        equipped: "equipped",
        isBodyLocation: true,
        bodyLocation: { sp: 7, ablation: 0 },
      },
    });
    await call("cpr:addItem", {
      actorId: "char-arm",
      id: "arm-sub",
      type: "cpr-armor",
      name: "Skinweave",
      system: {
        equipped: "equipped",
        isBodyLocation: true,
        bodyLocation: { sp: 11, ablation: 0 },
      },
    });

    const ablated = await call("cpr:ablateArmor", {
      actorId: "char-arm",
      location: "body",
      delta: 2,
    });
    expect(ablated.updatedIds).toEqual(["arm-outer", "arm-sub"]);
    expect((docs.get("arm-outer")?.system as any).bodyLocation.ablation).toBe(2);
    expect((docs.get("arm-sub")?.system as any).bodyLocation.ablation).toBe(2);

    await call("cpr:repairArmor", { actorId: "char-arm", itemId: "arm-outer" });
    expect((docs.get("arm-outer")?.system as any).bodyLocation.ablation).toBe(0);
    expect((docs.get("arm-sub")?.system as any).bodyLocation.ablation).toBe(2);
  });

  it("installs and uninstalls upgrades with slot/type validation, reloads/unloads ammo, and clamps magazine capacity", async () => {
    const { call, docs } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-inst",
      type: "cpr-character",
      name: "Tech",
    });
    await call("cpr:addItem", {
      actorId: "char-inst",
      id: "wep-inst",
      type: "cpr-weapon",
      name: "Heavy Pistol",
      system: {
        isRanged: true,
        ammoVariety: ["heavyPistol"],
        magazine: { value: 0, max: 8, ammoData: null },
        installedItems: {
          allowed: true,
          allowedTypes: ["itemUpgrade", "ammo"],
          list: [],
          slots: 2,
          usedSlots: 0,
        },
      },
    });
    await call("cpr:addItem", {
      actorId: "char-inst",
      id: "upg-mag",
      type: "cpr-item-upgrade",
      name: "Extended Magazine",
      system: {
        type: "weapon",
        size: 1,
        modifiers: {
          magazine: { type: "modifier", value: 4, isSituational: false, onByDefault: false },
        },
      },
    });
    await call("cpr:addItem", {
      actorId: "char-inst",
      id: "upg-armor",
      type: "cpr-item-upgrade",
      name: "Armor Plate",
      system: { type: "armor", size: 1 },
    });
    await call("cpr:addItem", {
      actorId: "char-inst",
      id: "upg-big",
      type: "cpr-item-upgrade",
      name: "Huge Mod",
      system: { type: "weapon", size: 3 },
    });
    await call("cpr:addItem", {
      actorId: "char-inst",
      id: "ammo-hp",
      type: "cpr-ammo",
      name: "Heavy Pistol Standard",
      system: { variety: "heavyPistol", amount: 20 },
    });

    await expect(
      call("cpr:installItem", { actorId: "char-inst", itemId: "upg-armor", targetId: "wep-inst" }),
    ).rejects.toThrow();

    await expect(
      call("cpr:installItem", { actorId: "char-inst", itemId: "upg-big", targetId: "wep-inst" }),
    ).rejects.toThrow();

    await call("cpr:installItem", {
      actorId: "char-inst",
      itemId: "upg-mag",
      targetId: "wep-inst",
    });
    expect((docs.get("wep-inst")?.system as any).installedItems.usedSlots).toBe(1);

    await call("cpr:loadWeaponAmmo", {
      actorId: "char-inst",
      weaponId: "wep-inst",
      ammoId: "ammo-hp",
    });
    const reloaded = await call("cpr:reloadWeapon", {
      actorId: "char-inst",
      weaponId: "wep-inst",
    });
    expect(reloaded.magazineValue).toBe(12);
    expect(reloaded.magazineMax).toBe(12);
    expect((docs.get("ammo-hp")?.system as any).amount).toBe(8);

    await call("cpr:uninstallItem", {
      actorId: "char-inst",
      itemId: "upg-mag",
      targetId: "wep-inst",
    });
    expect((docs.get("wep-inst")?.system as any).magazine.value).toBe(8);
    expect((docs.get("ammo-hp")?.system as any).amount).toBe(12);

    await call("cpr:loadWeaponAmmo", {
      actorId: "char-inst",
      weaponId: "wep-inst",
      ammoId: null,
    });
    expect((docs.get("wep-inst")?.system as any).magazine.value).toBe(0);
    expect((docs.get("ammo-hp")?.system as any).amount).toBe(20);
  });

  it("installs programs in cyberdeck, toggles rez/derez, and resets isRezzed on uninstall", async () => {
    const { call, docs } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-net",
      type: "cpr-character",
      name: "Netrunner",
    });
    await call("cpr:addItem", {
      actorId: "char-net",
      id: "deck-1",
      type: "cpr-cyberdeck",
      name: "Raven Microcyb",
      system: {
        equipped: "equipped",
        installedItems: {
          allowed: true,
          allowedTypes: ["program"],
          list: [],
          slots: 3,
          usedSlots: 0,
        },
      },
    });
    await call("cpr:addItem", {
      actorId: "char-net",
      id: "prog-1",
      type: "cpr-program",
      name: "Sword",
      system: { size: 1, isRezzed: false },
    });

    await call("cpr:installItem", {
      actorId: "char-net",
      itemId: "prog-1",
      targetId: "deck-1",
    });
    expect((docs.get("deck-1")?.system as any).installedItems.usedSlots).toBe(1);

    await call("cpr:rezProgram", {
      actorId: "char-net",
      programId: "prog-1",
      rezzed: true,
    });
    expect((docs.get("prog-1")?.system as any).isRezzed).toBe(true);

    await call("cpr:uninstallItem", {
      actorId: "char-net",
      itemId: "prog-1",
      targetId: "deck-1",
    });
    expect((docs.get("prog-1")?.system as any).isRezzed).toBe(false);
    expect((docs.get("deck-1")?.system as any).installedItems.usedSlots).toBe(0);
  });

  it("consumes magazine ammo on attack roll, persists fireMode, snorts drugs, and splits stacks", async () => {
    const { call, docs } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-f5",
      type: "cpr-character",
      name: "Combat Runner",
    });

    await call("cpr:addItem", {
      actorId: "char-f5",
      id: "wpn-smg",
      type: "cpr-weapon",
      name: "Heavy SMG",
      system: {
        isRanged: true,
        equipped: "equipped",
        fireModes: { autoFire: 3, suppressiveFire: true },
        magazine: {
          value: 11,
          max: 30,
          ammoData: { id: "ammo-smg", name: "Heavy Pistol" },
        },
      },
    });

    await call("cpr:setFireMode", {
      actorId: "char-f5",
      weaponId: "wpn-smg",
      mode: "autofire",
    });
    expect((docs.get("char-f5")?.flags as any)?.cpr?.fireModes?.["wpn-smg"]).toBe("autofire");

    // Autofire consumes 10 bullets -> 11 - 10 = 1 left
    await call("cpr:rollCheck", {
      actorId: "char-f5",
      title: "Attack: Heavy SMG",
      kind: "attack",
      baseMod: 10,
      fireMode: "autofire",
      weaponId: "wpn-smg",
    });
    expect((docs.get("wpn-smg")?.system as any).magazine.value).toBe(1);

    // Second autofire with only 1 bullet fails
    await expect(
      call("cpr:rollCheck", {
        actorId: "char-f5",
        title: "Attack: Heavy SMG",
        kind: "attack",
        baseMod: 10,
        fireMode: "autofire",
        weaponId: "wpn-smg",
      }),
    ).rejects.toThrow(/Not enough ammo/);

    // Snort drug decrements amount, sets usage="snorted", and enables matching effect
    await call("cpr:addItem", {
      actorId: "char-f5",
      id: "drug-1",
      type: "cpr-drug",
      name: "Black Lace",
      system: {
        amount: 2,
        stackable: true,
        consumed: "High",
      },
    });
    const drugDoc = docs.get("drug-1")!;
    docs.set("drug-1", {
      ...drugDoc,
      flags: {
        cpr: {
          effects: [
            {
              id: "eff-high",
              name: "High",
              disabled: true,
              usage: "snorted",
              changes: [{ key: "bonuses.universalAttack", mode: "ADD", value: 1 }],
            },
          ],
        },
      },
    });

    const snorted = await call("cpr:snortDrug", {
      actorId: "char-f5",
      itemId: "drug-1",
    });
    expect(snorted.amount).toBe(1);
    expect((docs.get("drug-1")?.system as any).usage).toBe("snorted");
    expect((docs.get("drug-1")?.flags as any).cpr.effects[0].disabled).toBe(false);

    // Split stackable item
    await call("cpr:addItem", {
      actorId: "char-f5",
      id: "gear-stack",
      type: "cpr-gear",
      name: "Glowstick",
      system: {
        amount: 5,
        stackable: true,
      },
    });
    const splitRes = await call("cpr:splitItem", {
      actorId: "char-f5",
      itemId: "gear-stack",
      amount: 2,
    });
    expect(splitRes.remainingAmount).toBe(3);
    expect((docs.get("gear-stack")?.system as any).amount).toBe(3);
    expect((splitRes.newItem.system as any).amount).toBe(2);
  });

  it("auto-equips items, auto-installs cyberware, and ignores critical injuries on mooks", async () => {
    const { call, docs } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "mook-1",
      type: "cpr-mook",
      name: "Booster",
    });

    const ignoredCrit = await call("cpr:addItem", {
      actorId: "mook-1",
      id: "crit-mook",
      type: "cpr-critical-injury",
      name: "Broken Leg",
    });
    expect(ignoredCrit.ignored).toBe(true);
    expect(docs.has("crit-mook")).toBe(false);

    await call("cpr:addItem", {
      actorId: "mook-1",
      id: "mook-wpn",
      type: "cpr-weapon",
      name: "Poor Quality Pistol",
    });
    expect((docs.get("mook-wpn")?.system as any).equipped).toBe("equipped");

    // Option cyberware without foundational should be rejected and deleted
    await expect(
      call("cpr:addItem", {
        actorId: "mook-1",
        id: "mook-opt-fail",
        type: "cpr-cyberware",
        name: "Cybereye Option",
        system: { isFoundational: false, type: "cyberEye", size: 1 },
      }),
    ).rejects.toThrow(/No compatible installed cyberware container/);
    expect(docs.has("mook-opt-fail")).toBe(false);

    // Foundational + compatible option should auto-install
    await call("cpr:addItem", {
      actorId: "mook-1",
      id: "mook-eye",
      type: "cpr-cyberware",
      name: "Cybereye",
      system: {
        isFoundational: true,
        type: "cyberEye",
        installedItems: { allowed: true, allowedTypes: ["cyberware"], list: [], slots: 3, usedSlots: 0 },
      },
    });
    expect((docs.get("mook-eye")?.system as any).isInstalled).toBe(true);

    await call("cpr:addItem", {
      actorId: "mook-1",
      id: "mook-opt-ok",
      type: "cpr-cyberware",
      name: "Low Light",
      system: { isFoundational: false, type: "cyberEye", size: 1 },
    });
    expect((docs.get("mook-opt-ok")?.system as any).isInstalled).toBe(true);
    expect((docs.get("mook-opt-ok")?.system as any).installedIn).toEqual(["mook-eye"]);
  });

  it("preserves item flags (Active Effects) in cpr:addItem and returns ledger in cpr:updateLedger", async () => {
    const { call, docs } = createMockServerApi();
    await call("cpr:createActorWithDefaults", {
      id: "char-p0",
      type: "cpr-character",
      name: "Valerie",
    });

    await call("cpr:addItem", {
      actorId: "char-p0",
      id: "crit-leg",
      type: "cpr-critical-injury",
      name: "Broken Leg",
      system: { location: "body", deathSaveIncrease: false, usage: "toggled" },
      flags: {
        cpr: {
          effects: [
            {
              id: "ef-leg",
              name: "Broken Leg",
              disabled: false,
              changes: [{ key: "system.stats.move.value", mode: "ADD", value: -4 }],
            },
          ],
        },
      },
    });

    expect((docs.get("crit-leg")?.flags as any)?.cpr?.effects).toHaveLength(1);
    // Default MOVE 6 - 4 = 2 -> walk 4
    expect((docs.get("char-p0")?.system as any).derivedStats.walk.value).toBe(4);

    const ledgerRes = await call("cpr:updateLedger", {
      actorId: "char-p0",
      property: "wealth",
      action: "delta",
      value: 250,
      reason: "Gig payout",
    });
    expect(ledgerRes.value).toBe(250);
    expect(ledgerRes.ledger).toEqual({
      value: 250,
      transactions: [["wealth increased by 250 to 250", "Gig payout"]],
    });
  });

  it("enforces CPR Death Save rules: no Luck spent, single non-exploding 1d10, effective BODY target, and +1 penalty on survival", async () => {
    // Roll sequence: 1 (natural 1 survives without imploding), 10 (natural 10 auto-fails without exploding)
    const { call, docs } = createMockServerApi([1, 10]);
    await call("cpr:createActorWithDefaults", {
      id: "char-ds",
      type: "cpr-character",
      name: "Jackie",
    });

    const beforeLuck = (docs.get("char-ds")?.system as any).stats.luck.value;

    // 1st Death Save: natural 1, attempts to spend 3 Luck -> Luck ignored, single d10=1 < BODY 6 -> survives, penalty becomes 1
    const firstSave = await call("cpr:rollCheck", {
      actorId: "char-ds",
      title: "Death Save",
      kind: "deathSave",
      baseMod: 0,
      luckSpent: 3,
    });

    expect(firstSave.luckSpent).toBe(0);
    expect((docs.get("char-ds")?.system as any).stats.luck.value).toBe(beforeLuck);
    expect(firstSave.diceValues).toEqual([1]);
    expect(firstSave.followUpDie).toBeNull();
    expect(firstSave.total).toBe(1);
    expect(firstSave.targetNumber).toBe(6);
    expect(firstSave.success).toBe(true);
    expect((docs.get("char-ds")?.system as any).derivedStats.deathSave.penalty).toBe(1);
    expect((docs.get("char-ds")?.system as any).derivedStats.deathSave.value).toBe(1);

    // 2nd Death Save: natural 10 with BODY boosted to 14 via Active Effect -> still auto-fails on natural 10, penalty stays 1
    const dsActor = docs.get("char-ds")!;
    docs.set("char-ds", {
      ...dsActor,
      flags: {
        cpr: {
          effects: [
            {
              id: "ef-frame",
              name: "Linear Frame Beta",
              disabled: false,
              changes: [{ key: "system.stats.body.value", mode: "OVERRIDE", value: 14 }],
            },
          ],
        },
      },
    });

    const secondSave = await call("cpr:rollCheck", {
      actorId: "char-ds",
      title: "Death Save",
      kind: "deathSave",
      baseMod: 0,
    });

    expect(secondSave.diceValues).toEqual([10]);
    expect(secondSave.followUpDie).toBeNull();
    expect(secondSave.targetNumber).toBe(14);
    expect(secondSave.total).toBe(11); // 10 + 1 accumulated penalty
    expect(secondSave.isCritFailure).toBe(true);
    expect(secondSave.success).toBe(false);
    expect((docs.get("char-ds")?.system as any).derivedStats.deathSave.penalty).toBe(1);
  });
});
