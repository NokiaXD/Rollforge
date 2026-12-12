import { Router, type Request, type Response } from "express";
import { existsSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { requireAuth } from "../auth/middleware";
import type { ExtensionManager } from "../extensions/manager";

export interface ExtensionAssetsRouterOpts {
  extensionManager: ExtensionManager;
}

// GET /api/extension-assets/:id/* — serves static files strictly from
// <extensionRoot>/assets/ so client extensions can load textures/sounds/models
// without hardcoding server paths (clients use `api.assets.url(relPath)`).
export function createExtensionAssetsRouter(opts: ExtensionAssetsRouterOpts): Router {
  const router = Router();

  router.get("/:id/*", requireAuth, (req: Request, res: Response) => {
    const id = req.params.id;
    const rawRel = (req.params as Record<string, string | undefined>)[0] ?? "";
    if (!id || !rawRel) {
      res.status(404).end();
      return;
    }

    const ext = opts.extensionManager.getExtension(id);
    if (!ext || !ext.entry.root) {
      res.status(404).end();
      return;
    }

    const rel = rawRel.replace(/^\/+/, "");
    if (!rel || rel.includes("..") || rel.includes("\0")) {
      res.status(404).end();
      return;
    }

    const assetsRoot = resolve(ext.entry.root, "assets");
    const resolvedPath = resolve(assetsRoot, rel);
    if (!resolvedPath.startsWith(assetsRoot + sep)) {
      res.status(404).end();
      return;
    }

    if (!existsSync(resolvedPath)) {
      res.status(404).end();
      return;
    }

    try {
      if (!statSync(resolvedPath).isFile()) {
        res.status(404).end();
        return;
      }
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.sendFile(resolvedPath);
    } catch {
      res.status(404).end();
    }
  });

  return router;
}
