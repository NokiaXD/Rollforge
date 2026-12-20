import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HooksEngine } from "@rollforge/extension-api";
import { createWorldsRouter } from "./worldsRouter";
import { createWorld, readActiveWorldId } from "./worlds";
import { ExtensionManager } from "../extensions/manager";
import { ChatCommandRegistry } from "../extensions/registry";
import { listAvailableExtensions, loadExtensions } from "../extensions/loader";

const tempDirs: string[] = [];
const servers: Array<{ close: () => void }> = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "rollforge-worlds-router-"));
  tempDirs.push(dir);
  return dir;
}

function writeExt(extRoot: string, manifest: Record<string, unknown>): void {
  const dir = join(extRoot, String(manifest.id));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "extension.json"), JSON.stringify(manifest), "utf8");
}

afterEach(() => {
  for (const s of servers.splice(0)) s.close();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("worldsRouter and system/module filtering", () => {
  it("filters loaded extensions by world system and modules", async () => {
    const extRoot = makeTempDir();
    writeExt(extRoot, {
      id: "cpr",
      name: "Cyberpunk RED",
      version: "0.1.0",
      kind: "system",
      engines: { core: ">=0.1.0" },
      activationEvents: ["onReady"],
    });
    writeExt(extRoot, {
      id: "dnd5e",
      name: "D&D 5e",
      version: "0.1.0",
      kind: "system",
      engines: { core: ">=0.1.0" },
      activationEvents: ["onReady"],
    });
    writeExt(extRoot, {
      id: "dice3d",
      name: "Dice 3D",
      version: "0.1.0",
      kind: "module",
      engines: { core: ">=0.1.0" },
      activationEvents: ["onReady"],
    });
    writeExt(extRoot, {
      id: "ruler",
      name: "Ruler",
      version: "0.1.0",
      kind: "module",
      engines: { core: ">=0.1.0" },
      activationEvents: ["onReady"],
    });

    const catalog = listAvailableExtensions(extRoot);
    expect(catalog.systems.map((s) => s.id)).toEqual(["cpr", "dnd5e"]);
    expect(catalog.modules.map((m) => m.id)).toEqual(["dice3d", "ruler"]);

    const mgr = new ExtensionManager({
      hooks: new HooksEngine(),
      commandRegistry: new ChatCommandRegistry(),
    });
    const res = await loadExtensions(mgr, extRoot, { system: "cpr", modules: ["dice3d"] });
    expect(res.loaded.sort()).toEqual(["cpr", "dice3d"]);
    expect(mgr.getExtension("dnd5e")).toBeUndefined();
    expect(mgr.getExtension("ruler")).toBeUndefined();

    // system: null loads modules only, never systems
    const mgrNoSys = new ExtensionManager({
      hooks: new HooksEngine(),
      commandRegistry: new ChatCommandRegistry(),
    });
    const resNoSys = await loadExtensions(mgrNoSys, extRoot, { system: null, modules: ["ruler"] });
    expect(resNoSys.loaded).toEqual(["ruler"]);
  });

  it("handles /api/worlds CRUD and launch", async () => {
    const dataDir = makeTempDir();
    const extRoot = makeTempDir();
    writeExt(extRoot, {
      id: "cpr",
      name: "Cyberpunk RED",
      version: "0.1.0",
      kind: "system",
      engines: { core: ">=0.1.0" },
      activationEvents: ["onReady"],
    });
    createWorld(dataDir, { id: "default", title: "Default", system: null, modules: [] });

    const onLaunchWorld = vi.fn();
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { sub: "gm-1", role: "GM" };
      next();
    });
    app.use(
      "/api/worlds",
      createWorldsRouter({
        dataDir,
        extensionsDir: extRoot,
        getActiveWorldId: () => "default",
        onLaunchWorld,
      }),
    );

    const srv = app.listen(0);
    servers.push(srv);
    const addr = srv.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const listRes = await fetch(`${baseUrl}/api/worlds`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      activeWorldId: string;
      availableExtensions: { systems: Array<{ id: string }> };
    };
    expect(listBody.activeWorldId).toBe("default");
    expect(listBody.availableExtensions.systems.map((s) => s.id)).toEqual(["cpr"]);

    const createRes = await fetch(`${baseUrl}/api/worlds`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "nc", title: "Night City", system: "cpr", modules: [] }),
    });
    expect(createRes.status).toBe(201);

    const delActiveRes = await fetch(`${baseUrl}/api/worlds/default`, { method: "DELETE" });
    expect(delActiveRes.status).toBe(409);

    const launchRes = await fetch(`${baseUrl}/api/worlds/nc/launch`, { method: "POST" });
    expect(launchRes.status).toBe(200);
    expect(readActiveWorldId(dataDir)).toBe("nc");

    await new Promise((r) => setTimeout(r, 20));
    expect(onLaunchWorld).toHaveBeenCalledWith("nc");

    const delOtherRes = await fetch(`${baseUrl}/api/worlds/nc`, { method: "DELETE" });
    expect(delOtherRes.status).toBe(200);
  });
});
