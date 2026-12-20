import { Router, type Request, type Response } from "express";
import { CommandRejection } from "@rollforge/extension-api";
import { requireAuth } from "../auth/middleware";
import { invocationStorage } from "../sync/invocationContext";
import type { ExtensionManager } from "./manager";

export interface ExtensionRpcRouterOpts {
  extensionManager: ExtensionManager;
}

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._:-]{1,128}$/;

/**
 * HTTP RPC bridge for client-to-server extension calls:
 * `POST /api/extensions/:extensionId/rpc/:method`
 */
export function createExtensionRpcRouter(opts: ExtensionRpcRouterOpts): Router {
  const router = Router();

  router.post("/:extensionId/rpc/:method", requireAuth, async (req: Request, res: Response) => {
    const extensionId = req.params.extensionId ?? "";
    const method = req.params.method ?? "";
    if (!SAFE_SEGMENT_RE.test(extensionId) || !SAFE_SEGMENT_RE.test(method)) {
      res.status(400).json({ error: "invalid-request" });
      return;
    }

    const ext = opts.extensionManager.getExtension(extensionId);
    if (!ext) {
      res.status(404).json({ error: "extension-not-found" });
      return;
    }
    if (ext.state !== "Active") {
      res.status(503).json({ error: "extension-not-ready" });
      return;
    }

    const userId = req.user?.sub ?? "";
    const role = (req.user?.role ?? null) as "GM" | "Player" | null;

    try {
      const result = await invocationStorage.run(
        {
          userId,
          username: userId,
          role: role ?? "Player",
          isGM: role === "GM",
        },
        () =>
          opts.extensionManager.invokeRpc(extensionId, method, req.body, {
            userId,
            role,
            isGM: role === "GM",
          }),
      );
      res.json({ result });
    } catch (err) {
      if (err instanceof RpcNotFoundError) {
        res.status(404).json({ error: "rpc-not-found" });
        return;
      }
      if (err instanceof CommandRejection) {
        res.status(403).json({ error: "forbidden", message: err.message });
        return;
      }
      res.status(500).json({
        error: "rpc-error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return router;
}

export class RpcNotFoundError extends Error {
  constructor(extensionId: string, method: string) {
    super(`RPC method "${method}" not registered for extension "${extensionId}"`);
    this.name = "RpcNotFoundError";
  }
}
