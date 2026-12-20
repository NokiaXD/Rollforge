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
    expect((docs.get("cw-subdermal")?.system as any).isInstalled).toBe(true);

    const uninstalled = await call("cpr:uninstallCyberware", {
      actorId: "char-cw",
      itemId: "cw-subdermal",
    });
    expect(uninstalled.uninstalled).toBe(true);
    expect((docs.get("cw-subdermal")?.system as any).isInstalled).toBe(false);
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
});
