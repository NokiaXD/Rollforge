import { Router, type Request, type Response } from "express";
import { requireAuth, requirePrimaryGm } from "../auth/middleware";
import type { ExtensionManager } from "./manager";

export interface ExtensionManageRouterOpts {
  extensionManager: ExtensionManager;
}

export function createExtensionManageRouter(opts: ExtensionManageRouterOpts): Router {
  const router = Router();

  router.get("/", requireAuth, (_req: Request, res: Response) => {
    res.json({ extensions: opts.extensionManager.listExtensionSummaries() });
  });

  router.post("/:id/toggle", requireAuth, requirePrimaryGm, async (req: Request, res: Response) => {
    const id = req.params.id ?? "";
    const { enabled } = (req.body ?? {}) as { enabled?: unknown };
    const summary = opts.extensionManager.listExtensionSummaries().find((e) => e.id === id);
    if (!summary) {
      res.status(404).json({ error: "not-found" });
      return;
    }
    if (summary.builtin && enabled === false) {
      res.status(400).json({ error: "cannot-disable-builtin" });
      return;
    }
    try {
      if (enabled === false) {
        await opts.extensionManager.deactivateExtension(id);
      } else {
        await opts.extensionManager.retryExtension(id);
      }
      const updated = opts.extensionManager.listExtensionSummaries().find((e) => e.id === id);
      res.json({ ok: true, extension: updated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "toggle-failed" });
    }
  });

  router.post("/:id/reload", requireAuth, requirePrimaryGm, async (req: Request, res: Response) => {
    const id = req.params.id ?? "";
    const summary = opts.extensionManager.listExtensionSummaries().find((e) => e.id === id);
    if (!summary) {
      res.status(404).json({ error: "not-found" });
      return;
    }
    try {
      await opts.extensionManager.reloadExtension(id);
      const updated = opts.extensionManager.listExtensionSummaries().find((e) => e.id === id);
      res.json({ ok: true, extension: updated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "reload-failed" });
    }
  });

  return router;
}
