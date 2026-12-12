import { Router, type Request, type Response } from "express";
import { DICE_LIMITS } from "@rollforge/protocol";

const PROTOCOL_ESM = `
export const DICE_LIMITS = ${JSON.stringify(DICE_LIMITS)};

const TERM_RE = /([+-]?)(\\d*)d(F|\\d+)/gi;
const KEEP_RE = /^k(h|l)?(\\d+)?/i;

export function parseDiceTerms(notation) {
  const clean = notation.replace(/\\s+/g, "");
  const out = [];
  let match;
  TERM_RE.lastIndex = 0;
  while ((match = TERM_RE.exec(clean)) !== null) {
    const sign = match[1] === "-" ? -1 : 1;
    const count = match[2] ? Number(match[2]) : 1;
    const rawSide = match[3];
    const fudge = rawSide.toUpperCase() === "F";
    const sides = fudge ? 3 : Number(rawSide);
    const rest = clean.slice(match.index + match[0].length);
    const keep = KEEP_RE.exec(rest);
    const kept = keep ? (keep[2] ? Number(keep[2]) : 1) : undefined;
    const roll = { sign, count, sides };
    if (kept !== undefined) roll.kept = kept;
    if (fudge) roll.fudge = true;
    out.push(roll);
  }
  return out;
}

export function validateDice(notation) {
  if (!notation || notation.length > DICE_LIMITS.MAX_NOTATION_LEN) {
    return { ok: false, reason: "bad-notation" };
  }
  const terms = parseDiceTerms(notation);
  if (terms.length === 0) return { ok: false, reason: "bad-notation" };
  if (terms.length > DICE_LIMITS.MAX_TERMS) return { ok: false, reason: "too-many-terms" };
  for (const t of terms) {
    if (t.count < 1 || t.count > DICE_LIMITS.MAX_DICE_PER_TERM) {
      return { ok: false, reason: "dice-count-too-large" };
    }
    if (t.sides < 2 || t.sides > DICE_LIMITS.MAX_SIDES) {
      return { ok: false, reason: "face-too-large" };
    }
    if (t.kept !== undefined && (t.kept < 1 || t.kept > t.count)) {
      return { ok: false, reason: "invalid-keep" };
    }
  }
  return { ok: true };
}
`;

const EXTENSION_API_ESM = `
export class CommandRejection extends Error {
  constructor(reason) {
    super(reason);
    this.name = "CommandRejection";
    this.reason = reason;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class DocumentUpdateRejection extends Error {
  constructor(reason, meta) {
    super(reason);
    this.name = "DocumentUpdateRejection";
    this.reason = reason;
    this.meta = meta ?? {};
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class SheetOwnerConflict extends Error {
  constructor(documentType, existingOwner, newOwner) {
    super(\`Sheet for "\${documentType}" is already owned by "\${existingOwner}", cannot register for "\${newOwner}"\`);
    this.name = "SheetOwnerConflict";
    this.documentType = documentType;
    this.existingOwner = existingOwner;
    this.newOwner = newOwner;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
`;

export const PRODUCTION_IMPORT_MAP = JSON.stringify({
  imports: {
    "@rollforge/extension-api": "/api/extension-libs/extension-api.js",
    "@rollforge/protocol": "/api/extension-libs/protocol.js",
  },
});

export function injectProductionImportMap(html: string): string {
  const tag = `<script type="importmap">${PRODUCTION_IMPORT_MAP}</script>`;
  const existingRe = /<script\s+type=["']importmap["'][^>]*>[\s\S]*?<\/script>/i;
  if (existingRe.test(html)) {
    return html.replace(existingRe, tag);
  }
  return html.replace("</head>", `  ${tag}\n  </head>`);
}

export function createExtensionLibsRouter(): Router {
  const router = Router();

  router.get("/protocol.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript");
    res.setHeader("Cache-Control", "no-store");
    res.send(PROTOCOL_ESM);
  });

  router.get("/extension-api.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript");
    res.setHeader("Cache-Control", "no-store");
    res.send(EXTENSION_API_ESM);
  });

  return router;
}
