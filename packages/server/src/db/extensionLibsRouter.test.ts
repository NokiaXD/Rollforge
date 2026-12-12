import { describe, it, expect, afterEach } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import { createExtensionLibsRouter, injectProductionImportMap } from "./extensionLibsRouter";

function get(port: number, path: string): Promise<{ status: number; body: string; contentType: string }> {
  return new Promise((resolve, reject) => {
    fetch(`http://127.0.0.1:${port}${path}`)
      .then(async (res) => {
        resolve({
          status: res.status,
          body: await res.text(),
          contentType: res.headers.get("content-type") ?? "",
        });
      })
      .catch(reject);
  });
}

describe("extensionLibsRouter", () => {
  let srv: Server | null = null;

  afterEach(async () => {
    if (srv) {
      await new Promise<void>((r) => srv!.close(() => r()));
      srv = null;
    }
  });

  it("serves protocol.js and extension-api.js ESM shims", async () => {
    const app = express();
    app.use("/api/extension-libs", createExtensionLibsRouter());
    srv = createServer(app);
    await new Promise<void>((r) => srv!.listen(0, r));
    const port = (srv.address() as { port: number }).port;

    const proto = await get(port, "/api/extension-libs/protocol.js");
    expect(proto.status).toBe(200);
    expect(proto.contentType).toContain("application/javascript");
    expect(proto.body).toContain("export function validateDice");

    const extApi = await get(port, "/api/extension-libs/extension-api.js");
    expect(extApi.status).toBe(200);
    expect(extApi.body).toContain("export class DocumentUpdateRejection");
  });

  it("replaces dev importmap with production importmap in HTML", () => {
    const devHtml = `<html><head><script type="importmap">{"imports":{"@rollforge/protocol":"/node_modules/.vite/deps/x.js"}}</script></head><body></body></html>`;
    const prod = injectProductionImportMap(devHtml);
    expect(prod).toContain("/api/extension-libs/protocol.js");
    expect(prod).toContain("/api/extension-libs/extension-api.js");
    expect(prod).not.toContain("/node_modules/.vite/deps/");
  });
});
