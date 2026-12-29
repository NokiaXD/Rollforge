import type { NextFunction, Request, Response } from "express";

export const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export type PayloadIssue = "nul-char" | "forbidden-key" | "too-deep";

export function findDangerousPayloadIssue(
  value: unknown,
  maxDepth = 32,
): PayloadIssue | null {
  const seen = new WeakSet<object>();

  function walk(node: unknown, depth: number): PayloadIssue | null {
    if (depth > maxDepth) return "too-deep";
    if (typeof node === "string") {
      return node.includes("\0") ? "nul-char" : null;
    }
    if (node === null || typeof node !== "object") return null;
    if (seen.has(node)) return null;
    seen.add(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const issue = walk(node[i], depth + 1);
        if (issue) return issue;
      }
      return null;
    }

    // Object.getOwnPropertyNames catches own "__proto__" keys produced by JSON.parse.
    const keys = Object.getOwnPropertyNames(node);
    const record = node as Record<string, unknown>;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!;
      if (FORBIDDEN_KEYS.has(key)) return "forbidden-key";
      const issue = walk(record[key], depth + 1);
      if (issue) return issue;
    }
    return null;
  }

  return walk(value, 0);
}

export function rejectDangerousJson(req: Request, res: Response, next: NextFunction): void {
  if (req.body !== undefined && req.body !== null) {
    const issue = findDangerousPayloadIssue(req.body);
    if (issue) {
      res.status(400).json({ error: issue });
      return;
    }
  }
  next();
}
