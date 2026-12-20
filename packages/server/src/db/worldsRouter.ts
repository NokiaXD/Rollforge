import { Router } from "express";
import { requireAuth, requireGm } from "../auth/middleware";
import { listAvailableExtensions } from "../extensions/loader";
import {
  createWorld,
  deleteWorld,
  getWorld,
  listWorlds,
  updateWorld,
  writeActiveWorldId,
} from "./worlds";

export interface WorldsRouterOpts {
  dataDir: string;
  extensionsDir: string;
  getActiveWorldId: () => string;
  onLaunchWorld?: ((worldId: string) => Promise<void> | void) | undefined;
}

export function createWorldsRouter(opts: WorldsRouterOpts): Router {
  const router = Router();

  router.get("/", requireAuth, (_req, res) => {
    const worlds = listWorlds(opts.dataDir);
    const availableExtensions = listAvailableExtensions(opts.extensionsDir);
    res.json({
      activeWorldId: opts.getActiveWorldId(),
      worlds,
      availableExtensions,
    });
  });

  router.post("/", requireAuth, requireGm, (req, res) => {
    const body = req.body as {
      id?: unknown;
      title?: unknown;
      system?: unknown;
      modules?: unknown;
    };
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const title = typeof body.title === "string" ? body.title.trim() : id;
    const system = typeof body.system === "string" && body.system.trim() ? body.system.trim() : null;
    const modules = Array.isArray(body.modules)
      ? body.modules.filter((m): m is string => typeof m === "string")
      : [];
    if (!id) {
      res.status(400).json({ error: "missing-id" });
      return;
    }
    try {
      const world = createWorld(opts.dataDir, { id, title, system, modules });
      res.status(201).json({ world });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "create-world-failed";
      res.status(msg.includes("already exists") ? 409 : 400).json({ error: msg });
    }
  });

  router.patch("/:id", requireAuth, requireGm, (req, res) => {
    const worldId = req.params.id ?? "";
    const body = req.body as {
      title?: unknown;
      system?: unknown;
      modules?: unknown;
    };
    try {
      const patch: { title?: string; system?: string | null; modules?: string[] } = {};
      if (typeof body.title === "string") patch.title = body.title;
      if (body.system === null || typeof body.system === "string") patch.system = body.system;
      if (Array.isArray(body.modules)) {
        patch.modules = body.modules.filter((m): m is string => typeof m === "string");
      }
      const world = updateWorld(opts.dataDir, worldId, patch);
      res.json({ world });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "update-world-failed";
      res.status(msg.includes("not found") ? 404 : 400).json({ error: msg });
    }
  });

  router.delete("/:id", requireAuth, requireGm, (req, res) => {
    const worldId = req.params.id ?? "";
    if (worldId === opts.getActiveWorldId()) {
      res.status(409).json({ error: "active-world" });
      return;
    }
    try {
      deleteWorld(opts.dataDir, worldId);
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "delete-world-failed";
      res.status(msg.includes("not found") ? 404 : 400).json({ error: msg });
    }
  });

  router.post("/:id/launch", requireAuth, requireGm, (req, res) => {
    const worldId = req.params.id ?? "";
    try {
      const existing = getWorld(opts.dataDir, worldId);
      if (!existing) {
        res.status(404).json({ error: "not-found" });
        return;
      }
      updateWorld(opts.dataDir, worldId, { lastPlayedAt: new Date().toISOString() });
      writeActiveWorldId(opts.dataDir, worldId);
      res.json({ ok: true, worldId });
      if (opts.onLaunchWorld) {
        setImmediate(() => {
          void opts.onLaunchWorld!(worldId);
        });
      }
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "launch-failed" });
    }
  });

  return router;
}
