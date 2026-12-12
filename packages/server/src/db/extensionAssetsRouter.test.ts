import { afterEach, describe, expect, it } from "vitest";
import express from "express";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { HooksEngine } from "@rollforge/extension-api";
import { ExtensionManager } from "../extensions/manager";
import { ChatCommandRegistry } from "../extensions/registry";
import { createExtensionAssetsRouter } from "./extensionAssetsRouter";

describe("createExtensionAssetsRouter", () => {
  const temps: string[] = [];

  afterEach(() => {
    for (const dir of temps) {
      rmSync(dir, { recursive: true, force: true });
    }
    temps.length = 0;
  });

  async function setup() {
    const extDir = mkdtempSync(join(tmpdir(), "rf-ext-assets-"));
    temps.push(extDir);

    mkdirSync(join(extDir, "assets", "sounds"), { recursive: true });
    writeFileSync(join(extDir, "assets", "sounds", "hit.txt"), "clack");
    writeFileSync(join(extDir, "secret.txt"), "do-not-leak");

    const manager = new ExtensionManager({
      hooks: new HooksEngine(),
      commandRegistry: new ChatCommandRegistry(),
    });
    manager.registerExtension({
      manifest: {
        id: "probe-ext",
        name: "Probe",
        version: "0.1.0",
        engines: { core: ">=0.1.0" },
        main: { client: "src/main.client.js" },
      },
      root: extDir,
      activate: () => {},
    });

    const app = express();
    app.use((req, _res, next) => {
      if (req.headers["x-test-auth"] !== "none") {
        req.user = { sub: "u1", role: "Player" } as Express.Request["user"];
      }
      next();
    });
    app.use("/api/extension-assets", createExtensionAssetsRouter({ extensionManager: manager }));
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    return { baseUrl: `http://127.0.0.1:${port}`, close: () => server.close() };
  }

  it("serves files inside assets/ and blocks traversal or files outside assets/", async () => {
    const srv = await setup();
    try {
      const unauth = await fetch(`${srv.baseUrl}/api/extension-assets/probe-ext/sounds/hit.txt`, {
        headers: { "x-test-auth": "none" },
      });
      expect(unauth.status).toBe(401);

      const ok = await fetch(`${srv.baseUrl}/api/extension-assets/probe-ext/sounds/hit.txt`);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toBe("clack");

      const traversal = await fetch(`${srv.baseUrl}/api/extension-assets/probe-ext/../secret.txt`);
      expect(traversal.status).toBe(404);

      const outside = await fetch(`${srv.baseUrl}/api/extension-assets/probe-ext/secret.txt`);
      expect(outside.status).toBe(404);

      const missingExt = await fetch(`${srv.baseUrl}/api/extension-assets/nope/sounds/hit.txt`);
      expect(missingExt.status).toBe(404);
    } finally {
      srv.close();
    }
  });
});
