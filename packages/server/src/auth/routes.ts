import { Router, type Request, type Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { UsersStore, type Role } from "./usersStore";
import { hashPassword, verifyPassword } from "./password";
import { SESSION_COOKIE, type SessionsStore } from "./sessions";
import { LoginRateLimiter } from "./rateLimit";
import { ALL_USER_ROLES, type UserRole } from "@rollforge/protocol";
import { requireAuth, requireGm, requirePrimaryGm } from "./middleware";

const USERNAME_RE = /^[a-zA-Z0-9_-]{3,32}$/;
const MIN_PASSWORD_LEN = 8;

const COOKIE_BASE = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
};

export interface AuthDeps {
  users: UsersStore;
  sessions: SessionsStore;
  rateLimiter: LoginRateLimiter;
  // test-only: skip secure-cookie check. Production sets it via NODE_ENV.
  cookieSecure?: boolean | undefined;
  // When set and registering the first user, require req.body.setupToken to match.
  setupToken?: string | null | undefined;
  onUserRoleChanged?: ((username: string, role: UserRole) => void) | undefined;
  onUserRevoked?: ((username: string, reason: "password-changed" | "deleted") => void) | undefined;
}

function safeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function createAuthRouter(deps: AuthDeps): Router {
  const { users, sessions, rateLimiter } = deps;
  const secure = deps.cookieSecure ?? process.env.NODE_ENV === "production";
  const router = Router();

  const issueSession = (res: Response, username: string, role: Role) => {
    const session = sessions.create(username);
    res.cookie(SESSION_COOKIE, session.id, { ...COOKIE_BASE, secure });
    return session;
  };

  // Register a new account. First user auto-becomes GM, rest default to Player.
  router.post("/register", async (req: Request, res: Response) => {
    const { username, password, setupToken: providedToken } = (req.body ?? {}) as {
      username?: unknown;
      password?: unknown;
      setupToken?: unknown;
    };
    if (typeof username !== "string" || !USERNAME_RE.test(username)) {
      res.status(400).json({ error: "invalid-username" });
      return;
    }
    if (typeof password !== "string" || password.length < MIN_PASSWORD_LEN) {
      res.status(400).json({ error: "weak-password" });
      return;
    }
    const isFirst = users.isFirstUser();
    if (isFirst && deps.setupToken) {
      if (typeof providedToken !== "string" || !safeTokenMatch(providedToken, deps.setupToken)) {
        res.status(403).json({ error: "invalid-setup-token" });
        return;
      }
    }
    const role: Role = isFirst ? "GM" : "Player";
    const hash = await hashPassword(password);
    try {
      users.createUser(username, hash, role);
    } catch {
      res.status(409).json({ error: "username-taken" });
      return;
    }
    issueSession(res, username, role);
    res.status(201).json({ username, role });
  });

  // Login: returns the opaque session cookie on success.
  router.post("/login", async (req: Request, res: Response) => {
    const { username, password } = (req.body ?? {}) as {
      username?: unknown;
      password?: unknown;
    };
    if (typeof username !== "string" || typeof password !== "string") {
      res.status(400).json({ error: "bad-request" });
      return;
    }
    const key = `${username}:${req.ip ?? "?"}`;
    const blocked = rateLimiter.check(key);
    if (blocked !== null) {
      res.status(429).json({ error: "rate-limited", retryAfterSeconds: blocked });
      return;
    }
    const user = users.getByUsername(username);
    if (!user) {
      rateLimiter.recordFailure(key);
      res.status(401).json({ error: "invalid-credentials" });
      return;
    }
    let ok = false;
    try {
      ok = await verifyPassword(password, user.passwordHash);
    } catch {
      ok = false;
    }
    if (!ok) {
      rateLimiter.recordFailure(key);
      res.status(401).json({ error: "invalid-credentials" });
      return;
    }
    rateLimiter.recordSuccess(key);
    issueSession(res, user.username, user.role);
    res.json({ username: user.username, role: user.role });
  });

  // Logout revokes server-side: the row is gone, the cookie is now worthless.
  router.post("/logout", (req: Request, res: Response) => {
    if (req.sessionId) sessions.delete(req.sessionId);
    res.clearCookie(SESSION_COOKIE, COOKIE_BASE);
    res.json({ ok: true });
  });

  router.get("/me", requireAuth, (req: Request, res: Response) => {
    res.json({ username: req.user!.sub, role: req.user!.role });
  });

  // Authenticated user changes their own password. Revokes prior sessions and issues a fresh cookie.
  router.post("/change-password", requireAuth, async (req: Request, res: Response) => {
    const { currentPassword, newPassword } = (req.body ?? {}) as {
      currentPassword?: unknown;
      newPassword?: unknown;
    };
    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string" ||
      newPassword.length < MIN_PASSWORD_LEN
    ) {
      res.status(400).json({ error: "weak-password" });
      return;
    }
    const username = req.user!.sub;
    const user = users.getByUsername(username);
    if (!user) {
      res.status(404).json({ error: "not-found" });
      return;
    }
    let ok = false;
    try {
      ok = await verifyPassword(currentPassword, user.passwordHash);
    } catch {
      ok = false;
    }
    if (!ok) {
      res.status(401).json({ error: "invalid-credentials" });
      return;
    }
    const newHash = await hashPassword(newPassword);
    users.setPasswordHash(username, newHash);
    sessions.deleteAllFor(username);
    issueSession(res, username, user.role);
    res.json({ ok: true });
  });

  // GM lists all users (no password hashes). Used by the GM panel.
  router.get("/users", requireAuth, requireGm, (_req: Request, res: Response) => {
    res.json(users.listUsers());
  });

  // GM resets another user's password. Used when a player forgets it.
  router.post("/gm/reset-password", requireAuth, requireGm, async (req: Request, res: Response) => {
    const { username, newPassword } = (req.body ?? {}) as {
      username?: unknown;
      newPassword?: unknown;
    };
    if (typeof username !== "string" || typeof newPassword !== "string" || newPassword.length < MIN_PASSWORD_LEN) {
      res.status(400).json({ error: "bad-request" });
      return;
    }
    const target = users.getByUsername(username);
    if (!target) {
      res.status(404).json({ error: "not-found" });
      return;
    }
    const newHash = await hashPassword(newPassword);
    users.setPasswordHash(username, newHash);
    // Old sessions die with the old password.
    sessions.deleteAllFor(username);
    deps.onUserRevoked?.(username, "password-changed");
    res.json({ ok: true });
  });

  // GM updates a user's role (GM / AssistantGM / TrustedPlayer / Player). Refuses demoting the last primary GM.
  router.patch("/users/:username/role", requireAuth, requirePrimaryGm, (req: Request, res: Response) => {
    const target = req.params.username;
    const { role } = (req.body ?? {}) as { role?: unknown };
    if (
      typeof target !== "string" ||
      !target ||
      typeof role !== "string" ||
      !ALL_USER_ROLES.includes(role as UserRole)
    ) {
      res.status(400).json({ error: "bad-request" });
      return;
    }
    const record = users.getByUsername(target);
    if (!record) {
      res.status(404).json({ error: "not-found" });
      return;
    }
    if (record.role === "GM" && role !== "GM" && users.countByRole("GM") <= 1) {
      res.status(400).json({ error: "cannot-demote-last-gm" });
      return;
    }
    users.setRole(target, role as UserRole);
    deps.onUserRoleChanged?.(target, role as UserRole);
    res.json({ ok: true, username: target, role });
  });

  // GM deletes another user. Refuses self-delete and last-GM.
  router.delete("/users/:username", requireAuth, requirePrimaryGm, (req: Request, res: Response) => {
    const target = req.params.username;
    if (typeof target !== "string" || !target) {
      res.status(400).json({ error: "bad-request" });
      return;
    }
    if (target === req.user!.sub) {
      res.status(400).json({ error: "cannot-delete-self" });
      return;
    }
    const record = users.getByUsername(target);
    if (!record) {
      res.status(404).json({ error: "not-found" });
      return;
    }
    if (record.role === "GM" && users.countByRole("GM") <= 1) {
      res.status(400).json({ error: "cannot-delete-last-gm" });
      return;
    }
    users.deleteUser(target);
    sessions.deleteAllFor(target);
    deps.onUserRevoked?.(target, "deleted");
    res.json({ ok: true });
  });

  return router;
}