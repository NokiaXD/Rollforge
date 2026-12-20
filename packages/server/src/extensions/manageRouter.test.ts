import { describe, it, expect, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import { createExtensionManageRouter } from "./manageRouter";
import type { ExtensionManager } from "./manager";

function makeApp(role: "GM" | "AssistantGM" | "Player" | null, manager: Partial<ExtensionManager>) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (role) {
      req.user = { sub: "tester", role };
    }
    next();
  });
  app.use("/api/extensions-manage", createExtensionManageRouter({ extensionManager: manager as ExtensionManager }));
  return app;
}

describe("createExtensionManageRouter", () => {
  it("rejects toggling builtins and allows primary GM to toggle modules", async () => {
    const deactivateExtension = vi.fn(async () => {});
    const retryExtension = vi.fn(async () => {});
    const reloadExtension = vi.fn(async () => {});
    const listExtensionSummaries = vi.fn(() => [
      { id: "core-chat", name: "Core", version: "0.1.0", kind: "module", description: "", state: "Active", builtin: true },
      { id: "ruler", name: "Ruler", version: "0.1.0", kind: "module", description: "", state: "Active", builtin: false },
    ]);
    const app = makeApp("GM", { listExtensionSummaries, deactivateExtension, retryExtension, reloadExtension });
    const server = app.listen(0);
    const { port } = server.address() as AddressInfo;

    try {
      const listRes = await fetch(`http://127.0.0.1:${port}/api/extensions-manage`);
      expect(listRes.status).toBe(200);
      const listBody = (await listRes.json()) as { extensions: unknown[] };
      expect(listBody.extensions).toHaveLength(2);

      const builtinRes = await fetch(`http://127.0.0.1:${port}/api/extensions-manage/core-chat/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(builtinRes.status).toBe(400);

      const toggleRes = await fetch(`http://127.0.0.1:${port}/api/extensions-manage/ruler/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(toggleRes.status).toBe(200);
      expect(deactivateExtension).toHaveBeenCalledWith("ruler");

      const reloadRes = await fetch(`http://127.0.0.1:${port}/api/extensions-manage/ruler/reload`, {
        method: "POST",
      });
      expect(reloadRes.status).toBe(200);
      expect(reloadExtension).toHaveBeenCalledWith("ruler");
    } finally {
      server.close();
    }
  });

  it("blocks AssistantGM from toggling extensions", async () => {
    const app = makeApp("AssistantGM", {
      listExtensionSummaries: () => [
        { id: "ruler", name: "Ruler", version: "0.1.0", kind: "module", description: "", state: "Active", builtin: false },
      ],
    });
    const server = app.listen(0);
    const { port } = server.address() as AddressInfo;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/extensions-manage/ruler/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(res.status).toBe(403);
    } finally {
      server.close();
    }
  });
});
