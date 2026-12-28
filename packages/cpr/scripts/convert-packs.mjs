#!/usr/bin/env node
// Converts Foundry VTT Cyberpunk RED YAML packs into Rollforge JSON packs.
// Usage:
//   node packages/cpr/scripts/convert-packs.mjs [--source <path-to-src/packs>] [--out <path-to-packs>]

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SOURCE = "C:\\Users\\jair2\\Desktop\\fvtt-cyberpunk-red-core\\src\\packs";
const DEFAULT_OUT = path.resolve(__dirname, "..", "packs");
const DEFAULT_ICONS_OUT = path.resolve(__dirname, "..", "assets", "icons", "compendium");
const FOUNDRY_ICON_PREFIX = "systems/cyberpunk-red-core/icons/compendium/";
const ASSET_ICON_PREFIX = "/api/extension-assets/cpr/icons/compendium/";

const FOUNDRY_TYPE_MAP = {
  weapon: "cpr-compendium-weapon",
  armor: "cpr-compendium-armor",
  ammo: "cpr-compendium-ammo",
  cyberware: "cpr-compendium-cyberware",
  cyberdeck: "cpr-compendium-cyberdeck",
  program: "cpr-compendium-program",
  skill: "cpr-compendium-skill",
  role: "cpr-compendium-role",
  criticalInjury: "cpr-compendium-critical-injury",
  drug: "cpr-compendium-drug",
  gear: "cpr-compendium-gear",
  clothing: "cpr-compendium-clothing",
  itemUpgrade: "cpr-compendium-item-upgrade",
  vehicle: "cpr-compendium-vehicle",
  netarch: "cpr-compendium-netarch",
};

const CORE_PACKS = [
  "ammo",
  "armor",
  "clothing",
  "critical-injuries-body",
  "critical-injuries-head",
  "cyberware",
  "drugs",
  "gear",
  "programs",
  "roles",
  "skills-languages",
  "skills-local-expert",
  "skills-martial-arts",
  "skills-play-instrument",
  "skills-science",
  "upgrades",
  "vehicles",
  "weapons",
];

const INTERNAL_PACKS = ["skills", "cyberware-core"];

const TABLE_PACKS = [
  { packId: "internal-critical-injury-tables", group: "internal", dir: "critical-injury-tables" },
  { packId: "internal-net-rolltables", group: "internal", dir: "net-rolltables" },
  { packId: "internal-dv-tables", group: "internal", dir: "dv-tables" },
];

const COMPENDIUM_UUID_MAP = {
  "core_critical-injuries-body": "critical-injuries-body",
  "core_critical-injuries-head": "critical-injuries-head",
  "core_ammo": "ammo",
  "core_armor": "armor",
  "core_clothing": "clothing",
  "core_cyberware": "cyberware",
  "core_drugs": "drugs",
  "core_gear": "gear",
  "core_programs": "programs",
  "core_roles": "roles",
  "core_upgrades": "upgrades",
  "core_vehicles": "vehicles",
  "core_weapons": "weapons",
};

function parseArgs(argv) {
  let source = DEFAULT_SOURCE;
  let out = DEFAULT_OUT;
  let iconsOut = DEFAULT_ICONS_OUT;
  let copyIcons = true;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--source" && argv[i + 1]) {
      source = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--out" && argv[i + 1]) {
      out = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--icons-out" && argv[i + 1]) {
      iconsOut = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--no-icons") {
      copyIcons = false;
    }
  }
  return { source, out, iconsOut, copyIcons };
}

function sanitizeId(raw) {
  return String(raw || "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 128);
}

function parseScalar(raw) {
  const s = raw.trim();
  if (s === "" || s === "null" || s === "~") return null;
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "[]") return [];
  if (s === "{}") return {};
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, "\n");
  }
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

// Lightweight YAML subset parser for Foundry CPR item pack files.
function parseSimpleYaml(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const root = {};
  const stack = [{ indent: -1, container: root, isArray: false }];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || /^\s*(#.*)?$/.test(line)) continue;

    const indent = line.match(/^ */)[0].length;
    const trimmed = line.trim();

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];

    if (trimmed.startsWith("- ")) {
      const rest = trimmed.slice(2);
      if (parent.isArray && Array.isArray(parent.container)) {
        const colonIdx = rest.indexOf(":");
        if (colonIdx > 0 && !rest.startsWith('"') && !rest.startsWith("'")) {
          const k = rest.slice(0, colonIdx).trim();
          const v = rest.slice(colonIdx + 1).trim();
          const obj = {};
          if (v === "") {
            obj[k] = null;
          } else {
            obj[k] = parseScalar(v);
          }
          parent.container.push(obj);
          stack.push({ indent: indent + 1, container: obj, isArray: false });
        } else {
          parent.container.push(parseScalar(rest));
        }
      }
      continue;
    }

    const colonIdx = trimmed.indexOf(":");
    if (colonIdx === -1) continue;
    const key = trimmed.slice(0, colonIdx).trim().replace(/^["']|["']$/g, "");
    const rawVal = trimmed.slice(colonIdx + 1).trim();

    if (rawVal === "|" || rawVal === "|-" || rawVal === ">" || rawVal === ">-") {
      const isFolded = rawVal.startsWith(">");
      const blockLines = [];
      let blockIndent = null;
      while (i + 1 < lines.length) {
        const next = lines[i + 1];
        if (next.trim() === "") {
          blockLines.push("");
          i += 1;
          continue;
        }
        const nIndent = next.match(/^ */)[0].length;
        if (nIndent <= indent) break;
        if (blockIndent === null) blockIndent = nIndent;
        blockLines.push(next.slice(blockIndent));
        i += 1;
      }
      parent.container[key] = isFolded
        ? blockLines.map((l) => l.trim()).filter(Boolean).join(" ")
        : blockLines.join("\n").trimEnd();
      continue;
    }

    if (rawVal === "") {
      // Peek next non-empty line to determine object vs array.
      let j = i + 1;
      while (j < lines.length && /^\s*(#.*)?$/.test(lines[j])) j += 1;
      const nextTrimmed = j < lines.length ? lines[j].trim() : "";
      const nextIndent = j < lines.length ? lines[j].match(/^ */)[0].length : -1;
      if (nextIndent > indent && nextTrimmed.startsWith("- ")) {
        const arr = [];
        parent.container[key] = arr;
        stack.push({ indent, container: arr, isArray: true });
      } else if (nextIndent > indent) {
        const obj = {};
        parent.container[key] = obj;
        stack.push({ indent, container: obj, isArray: false });
      } else {
        parent.container[key] = null;
      }
      continue;
    }

    parent.container[key] = parseScalar(rawVal);
  }

  return root;
}

async function resolveIcon(rawImg, iconsSourceDir, iconsOutDir, copiedIcons, copyIcons) {
  if (typeof rawImg !== "string" || !rawImg.startsWith(FOUNDRY_ICON_PREFIX)) {
    return undefined;
  }
  const relPath = rawImg.slice(FOUNDRY_ICON_PREFIX.length).replace(/\\/g, "/");
  if (!relPath || relPath.includes("..")) return undefined;

  if (copyIcons) {
    const srcFile = path.join(iconsSourceDir, relPath);
    const dstFile = path.join(iconsOutDir, relPath);
    if (!copiedIcons.has(relPath)) {
      try {
        await fs.access(srcFile);
        await fs.mkdir(path.dirname(dstFile), { recursive: true });
        await fs.copyFile(srcFile, dstFile);
        copiedIcons.add(relPath);
      } catch {
        return undefined;
      }
    }
  }
  return `${ASSET_ICON_PREFIX}${relPath}`;
}

const FOUNDRY_EFFECT_MODE_MAP = {
  0: "ADD",
  1: "MULTIPLY",
  2: "ADD",
  3: "DOWNGRADE",
  4: "UPGRADE",
  5: "OVERRIDE",
};

function coerceEffectValue(rawVal) {
  if (typeof rawVal === "number" || typeof rawVal === "boolean") return rawVal;
  if (typeof rawVal === "string") {
    const trimmed = rawVal.trim();
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
    return trimmed;
  }
  return 0;
}

async function convertEffects(rawEffects, iconOpts) {
  if (!Array.isArray(rawEffects) || rawEffects.length === 0) return [];
  const converted = [];
  for (let idx = 0; idx < rawEffects.length; idx += 1) {
    const ef = rawEffects[idx];
    if (!ef || typeof ef !== "object") continue;
    const rawChanges = Array.isArray(ef.changes) ? ef.changes : [];
    const sitMap = ef.flags?.["cyberpunk-red-core"]?.changes?.situational;
    const changes = [];
    for (let cIdx = 0; cIdx < rawChanges.length; cIdx += 1) {
      const ch = rawChanges[cIdx];
      if (!ch || typeof ch !== "object" || typeof ch.key !== "string" || !ch.key.trim()) {
        continue;
      }
      const modeNum = typeof ch.mode === "number" ? ch.mode : Number(ch.mode);
      const mode = FOUNDRY_EFFECT_MODE_MAP[modeNum] || "ADD";
      const changeObj = {
        key: ch.key.trim(),
        mode,
        value: coerceEffectValue(ch.value),
      };
      const sit = sitMap && typeof sitMap === "object" ? sitMap[String(cIdx)] : undefined;
      if (sit && typeof sit === "object") {
        if (typeof sit.isSituational === "boolean") {
          changeObj.isSituational = sit.isSituational;
        }
        if (typeof sit.onByDefault === "boolean") {
          changeObj.onByDefault = sit.onByDefault;
        }
      }
      changes.push(changeObj);
    }
    const efImg = await resolveIcon(
      ef.img,
      iconOpts.iconsSourceDir,
      iconOpts.iconsOutDir,
      iconOpts.copiedIcons,
      iconOpts.copyIcons,
    );
    const effectObj = {
      id: sanitizeId(ef._id || `ef-${idx}`),
      name: String(ef.name || `Effect ${idx + 1}`),
      disabled: Boolean(ef.disabled),
      changes,
    };
    if (efImg) {
      effectObj.img = efImg;
    }
    converted.push(effectObj);
  }
  return converted;
}

async function convertPackDir(packId, dirPath, outDir, iconOpts) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const docs = [];
  let skipped = 0;

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".yaml")) continue;
    const raw = await fs.readFile(path.join(dirPath, entry.name), "utf8");
    const parsed = parseSimpleYaml(raw);
    const rfType = FOUNDRY_TYPE_MAP[parsed.type];
    if (!rfType) {
      skipped += 1;
      continue;
    }
    const id = sanitizeId(`cpr-${packId}-${parsed._id || path.basename(entry.name, ".yaml")}`);
    const img = await resolveIcon(
      parsed.img,
      iconOpts.iconsSourceDir,
      iconOpts.iconsOutDir,
      iconOpts.copiedIcons,
      iconOpts.copyIcons,
    );
    const effects = await convertEffects(parsed.effects, iconOpts);
    const doc = {
      id,
      type: rfType,
      name: String(parsed.name || entry.name),
      schemaVersion: 1,
      system: parsed.system && typeof parsed.system === "object" ? parsed.system : {},
    };
    if (img) {
      doc.img = img;
    }
    if (effects.length > 0) {
      doc.flags = { cpr: { effects } };
    }
    docs.push(doc);
  }

  await fs.mkdir(outDir, { recursive: true });
  const outFile = path.join(outDir, `${packId}.json`);
  await fs.writeFile(
    outFile,
    JSON.stringify({ packId, count: docs.length, skipped, items: docs }, null, 2),
    "utf8",
  );
  return { packId, count: docs.length, skipped, outFile };
}

function resolveCompendiumDocId(uuid) {
  if (typeof uuid !== "string") return undefined;
  const match = uuid.match(/^Compendium\.cyberpunk-red-core\.([^.]+)\.Item\.(.+)$/);
  if (!match) return undefined;
  const targetPack = COMPENDIUM_UUID_MAP[match[1]];
  if (!targetPack) return undefined;
  return sanitizeId(`cpr-${targetPack}-${match[2]}`);
}

async function convertTablePackDir(packId, dirPath, outDir, iconOpts) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const docs = [];
  let skipped = 0;

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".yaml")) continue;
    const raw = await fs.readFile(path.join(dirPath, entry.name), "utf8");
    const parsed = parseSimpleYaml(raw);
    if (!parsed._id && !parsed.name) {
      skipped += 1;
      continue;
    }
    const id = sanitizeId(`cpr-${packId}-${parsed._id || path.basename(entry.name, ".yaml")}`);
    const img = await resolveIcon(
      parsed.img,
      iconOpts.iconsSourceDir,
      iconOpts.iconsOutDir,
      iconOpts.copiedIcons,
      iconOpts.copyIcons,
    );
    const rawResults = Array.isArray(parsed.results) ? parsed.results : [];
    const rows = [];
    for (const r of rawResults) {
      if (!r || typeof r !== "object") continue;
      const range = Array.isArray(r.range) ? r.range : [0, 0];
      const min = typeof range[0] === "number" ? range[0] : Number(range[0]) || 0;
      const max = typeof range[1] === "number" ? range[1] : Number(range[1]) || min;
      const text = String(r.name || r.description || "").trim();
      const row = { min, max, text };
      const documentId = resolveCompendiumDocId(r.documentUuid);
      if (documentId) row.documentId = documentId;
      const rowImg = await resolveIcon(
        r.img,
        iconOpts.iconsSourceDir,
        iconOpts.iconsOutDir,
        iconOpts.copiedIcons,
        iconOpts.copyIcons,
      );
      if (rowImg) row.img = rowImg;
      rows.push(row);
    }

    const doc = {
      id,
      type: "RollTable",
      name: String(parsed.name || entry.name),
      schemaVersion: 0,
      system: {
        formula: typeof parsed.formula === "string" && parsed.formula.trim() ? parsed.formula.trim() : "1d1",
        folder: null,
        rows,
      },
    };
    if (img) doc.img = img;
    docs.push(doc);
  }

  await fs.mkdir(outDir, { recursive: true });
  const outFile = path.join(outDir, `${packId}.json`);
  await fs.writeFile(
    outFile,
    JSON.stringify({ packId, count: docs.length, skipped, items: docs }, null, 2),
    "utf8",
  );
  return { packId, count: docs.length, skipped, outFile };
}

async function main() {
  const { source, out, iconsOut, copyIcons } = parseArgs(process.argv.slice(2));
  const iconOpts = {
    iconsSourceDir: path.resolve(source, "..", "icons", "compendium"),
    iconsOutDir: iconsOut,
    copiedIcons: new Set(),
    copyIcons,
  };
  const itemTargets = [
    ...CORE_PACKS.map((p) => ({ packId: p, dir: path.join(source, "core", p) })),
    ...INTERNAL_PACKS.map((p) => ({ packId: `internal-${p}`, dir: path.join(source, "internal", p) })),
  ];

  let totalDocs = 0;
  for (const target of itemTargets) {
    try {
      await fs.access(target.dir);
    } catch {
      console.warn(`[skip] missing directory: ${target.dir}`);
      continue;
    }
    const res = await convertPackDir(target.packId, target.dir, out, iconOpts);
    totalDocs += res.count;
    console.log(`[ok] ${res.packId}: ${res.count} items (skipped ${res.skipped}) -> ${res.outFile}`);
  }

  for (const target of TABLE_PACKS) {
    const dir = path.join(source, target.group, target.dir);
    try {
      await fs.access(dir);
    } catch {
      console.warn(`[skip] missing directory: ${dir}`);
      continue;
    }
    const res = await convertTablePackDir(target.packId, dir, out, iconOpts);
    totalDocs += res.count;
    console.log(`[ok] ${res.packId}: ${res.count} tables (skipped ${res.skipped}) -> ${res.outFile}`);
  }
  console.log(`Done. Total converted documents: ${totalDocs}. Icons copied: ${iconOpts.copiedIcons.size}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
