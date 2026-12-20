import type { Request, Response, NextFunction } from "express";
import { isGmRole, isPrimaryGm } from "@rollforge/protocol";
import { SESSION_COOKIE, resolveSession, type SessionPayload } from "./sessions";
import type { SessionsStore } from "./sessions";
import type { UsersStore } from "./usersStore";

declare global {
  namespace Express {
    interface Request {
      user?: SessionPayload;
      sessionId?: string;
    }
  }
}

// Minimal cookie parser — no extra dep. Cookie header format:
//   name1=value1; name2=value2
export function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function authMiddleware(users: UsersStore, sessions: SessionsStore) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (!token) return next();
    const session = resolveSession(sessions, users, token);
    if (session) {
      req.user = session;
      req.sessionId = token;
    }
    next();
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
}

export function requireGm(req: Request, res: Response, next: NextFunction): void {
  if (!isGmRole(req.user?.role)) {
    res.status(403).json({ error: "gm-only" });
    return;
  }
  next();
}

export function requirePrimaryGm(req: Request, res: Response, next: NextFunction): void {
  if (!isPrimaryGm(req.user?.role)) {
    res.status(403).json({ error: "primary-gm-only" });
    return;
  }
  next();
}