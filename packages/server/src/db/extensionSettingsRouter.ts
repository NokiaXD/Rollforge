import { Router, type Request, type Response } from "express";
import type { Server as SocketIOServer } from "socket.io";
import { requireAuth, requireGm } from "../auth/middleware";
import { isValidSettingKey, type ExtensionSettingsStore } from "./extensionSettingsStore";

export interface ExtensionSettingsRouterOpts {
  store: ExtensionSettingsStore | null;
  io?: SocketIOServer;
}

/**
 * HTTP endpoints for per-user extension settings (`GET /api/extension-settings/:extensionId`,
 * `PUT /api/extension-settings/:extensionId/:key`).
 */
export function createExtensionSettingsRouter(opts: ExtensionSettingsRouterOpts): Router {
  const router = Router();

  router.get("/:extensionId", requireAuth, (req: Request, res: Response) => {
    const userId = req.user?.sub;
    const extensionId = req.params.extensionId ?? "";
    if (!userId || !isValidSettingKey(extensionId)) {
      res.status(400).json({ error: "invalid-request" });
      return;
    }
    if (!opts.store) {
      res.json({ settings: {} });
      return;
    }
    const settings = opts.store.getAll(userId, extensionId);
    res.json({ settings });
  });

  router.put("/:extensionId/:key", requireAuth, (req: Request, res: Response) => {
    const userId = req.user?.sub;
    const extensionId = req.params.extensionId ?? "";
    const key = req.params.key ?? "";
    if (!userId || !isValidSettingKey(extensionId) || !isValidSettingKey(key)) {
      res.status(400).json({ error: "invalid-request" });
      return;
    }
    if (!opts.store) {
      res.status(503).json({ error: "settings-store-unavailable" });
      return;
    }
    const body = req.body as { value?: unknown } | undefined;
    if (!body || typeof body !== "object" || !("value" in body)) {
      res.status(400).json({ error: "missing-value" });
      return;
    }
    opts.store.set(userId, extensionId, key, body.value);
    res.json({ ok: true });
  });

  return router;
}

/**
 * HTTP endpoints for world-wide extension settings (`GET /api/world-settings/:extensionId`,
 * `PUT /api/world-settings/:extensionId/:key`). Readable by any authenticated user, writable by GM.
 */
export function createWorldSettingsRouter(opts: ExtensionSettingsRouterOpts): Router {
  const router = Router();

  router.get("/:extensionId", requireAuth, (req: Request, res: Response) => {
    const extensionId = req.params.extensionId ?? "";
    if (!isValidSettingKey(extensionId)) {
      res.status(400).json({ error: "invalid-request" });
      return;
    }
    if (!opts.store) {
      res.json({ settings: {} });
      return;
    }
    const settings = opts.store.getWorldAll(extensionId);
    res.json({ settings });
  });

  router.put("/:extensionId/:key", requireAuth, requireGm, (req: Request, res: Response) => {
    const extensionId = req.params.extensionId ?? "";
    const key = req.params.key ?? "";
    if (!isValidSettingKey(extensionId) || !isValidSettingKey(key)) {
      res.status(400).json({ error: "invalid-request" });
      return;
    }
    if (!opts.store) {
      res.status(503).json({ error: "settings-store-unavailable" });
      return;
    }
    const body = req.body as { value?: unknown } | undefined;
    if (!body || typeof body !== "object" || !("value" in body)) {
      res.status(400).json({ error: "missing-value" });
      return;
    }
    opts.store.setWorld(extensionId, key, body.value);
    opts.io?.emit("worldSettingsUpdated", { extensionId, key, value: body.value });
    res.json({ ok: true });
  });

  return router;
}
