import express from "express";
import { describe, it, expect, afterEach } from "vitest";
import { CommandRejection, HooksEngine } from "@rollforge/extension-api";
import { ExtensionManager } from "./manager";
import { ChatCommandRegistry } from "./registry";
import { createExtensionRpcRouter } from "./rpcRouter";
import { SceneState } from "../sync/sceneState";
import { invocationStorage } from "../sync/invocationContext";

describe("extension RPC, dependencies, exposed APIs & tokens", () => {
  const servers: Array<{ close: () => void }> = [];

  afterEach(() => {
    for (const s of servers.splice(0)) s.close();
  });

  function setupManager(sceneState?: SceneState) {
    return new ExtensionManager({
      hooks: new HooksEngine(),
      commandRegistry: new ChatCommandRegistry(),
      getSceneState: () => sceneState ?? null,
    });
  }

  function setupHttp(manager: ExtensionManager) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const user = req.headers["x-test-user"] as string | undefined;
      const role = (req.headers["x-test-role"] as "GM" | "Player" | undefined) ?? "Player";
      if (user !== "none") {
        req.user = { sub: user ?? "user-1", role };
      }
      next();
    });
    app.use("/api/extensions", createExtensionRpcRouter({ extensionManager: manager }));
    const server = app.listen(0);
    servers.push(server);
    const addr = server.address() as { port: number };
    return `http://127.0.0.1:${addr.port}`;
  }

  it("activates dependencies first and shares frozen public APIs via expose/get", async () => {
    const manager = setupManager();
    const order: string[] = [];

    manager.registerExtension({
      manifest: {
        id: "sys-cpr",
        name: "CPR",
        version: "0.1.0",
        engines: { core: ">=0.1.0" },
        activationEvents: ["onReady"],
      },
      activate: (api) => {
        order.push("sys-cpr");
        api.extensions?.expose({ currency: "eb", format: (n: number) => `${n} eb` });
      },
    });

    manager.registerExtension({
      manifest: {
        id: "mod-piles",
        name: "Piles",
        version: "0.1.0",
        engines: { core: ">=0.1.0" },
        activationEvents: ["onReady"],
        dependencies: ["sys-cpr"],
      },
      activate: (api) => {
        order.push("mod-piles");
        const cprApi = api.extensions?.get<{ currency: string; format: (n: number) => string }>("sys-cpr");
        expect(cprApi?.currency).toBe("eb");
        expect(cprApi?.format(50)).toBe("50 eb");
        expect(Object.isFrozen(cprApi)).toBe(true);
      },
    });

    await manager.ensureActivated("mod-piles");
    expect(order).toEqual(["sys-cpr", "mod-piles"]);
  });

  it("detects circular dependencies", async () => {
    const manager = setupManager();
    manager.registerExtension({
      manifest: {
        id: "ext-a",
        name: "A",
        version: "0.1.0",
        engines: { core: ">=0.1.0" },
        activationEvents: ["onReady"],
        dependencies: ["ext-b"],
      },
    });
    manager.registerExtension({
      manifest: {
        id: "ext-b",
        name: "B",
        version: "0.1.0",
        engines: { core: ">=0.1.0" },
        activationEvents: ["onReady"],
        dependencies: ["ext-a"],
      },
    });

    await expect(manager.ensureActivated("ext-a")).rejects.toThrow(/Circular extension dependency/);
  });

  it("handles RPC calls with auth, context, and CommandRejection", async () => {
    const manager = setupManager();
    manager.registerExtension({
      manifest: {
        id: "rpc-ext",
        name: "RPC Ext",
        version: "0.1.0",
        engines: { core: ">=0.1.0" },
        activationEvents: ["onReady"],
      },
      activate: (api) => {
        api.rpc?.register<{ amount: number }, { ok: boolean; by: string }>("pickup", (input, ctx) => {
          if (input.amount <= 0) throw new CommandRejection("amount must be positive");
          const storeCtx = invocationStorage.getStore();
          expect(storeCtx?.userId).toBe(ctx.userId);
          expect(storeCtx?.isGM).toBe(ctx.isGM);
          return { ok: true, by: `${ctx.userId}:${ctx.isGM ? "GM" : "Player"}` };
        });
      },
    });
    await manager.ensureActivated("rpc-ext");

    const baseUrl = setupHttp(manager);

    const unauth = await fetch(`${baseUrl}/api/extensions/rpc-ext/rpc/pickup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-user": "none" },
      body: JSON.stringify({ amount: 1 }),
    });
    expect(unauth.status).toBe(401);

    const missingMethod = await fetch(`${baseUrl}/api/extensions/rpc-ext/rpc/nope`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(missingMethod.status).toBe(404);

    const rejected = await fetch(`${baseUrl}/api/extensions/rpc-ext/rpc/pickup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: 0 }),
    });
    expect(rejected.status).toBe(403);

    const ok = await fetch(`${baseUrl}/api/extensions/rpc-ext/rpc/pickup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-user": "alice", "x-test-role": "Player" },
      body: JSON.stringify({ amount: 3 }),
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ result: { ok: true, by: "alice:Player" } });
  });

  it("allows server extensions to create, update (with flags), and delete tokens", async () => {
    const sceneState = new SceneState();
    const manager = setupManager(sceneState);

    manager.registerExtension({
      manifest: {
        id: "tok-ext",
        name: "Token Ext",
        version: "0.1.0",
        engines: { core: ">=0.1.0" },
        activationEvents: ["onReady"],
      },
      activate: async (api) => {
        const created = await api.tokens.create("default", {
          x: 100,
          y: 200,
          w: 1,
          h: 1,
          ownership: { default: "LIMITED" },
          name: "Loot Pile",
          flags: { "item-piles": { enabled: true } },
        });
        expect(created.name).toBe("Loot Pile");
        expect(created.flags?.["item-piles"]).toEqual({ enabled: true });

        const updated = await api.tokens.update("default", created.id, {
          flags: { "item-piles": { enabled: true, locked: true } },
        });
        expect(updated.flags?.["item-piles"]).toEqual({ enabled: true, locked: true });

        await api.tokens.delete("default", created.id);
        const list = await api.tokens.listInScene("default");
        expect(list.find((t) => t.id === created.id)).toBeUndefined();
      },
    });

    await manager.ensureActivated("tok-ext");
  });
});
