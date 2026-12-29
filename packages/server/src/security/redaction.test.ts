import { describe, it, expect } from "vitest";
import type { CombatDoc, Document, SceneSystem, TokenRecord } from "@rollforge/protocol";
import {
  COMBATANT_KEY_POLICY,
  SCENE_SYSTEM_KEY_POLICY,
  TOKEN_KEY_POLICY,
  effectiveTokenOwnershipLevel,
  redactCombatDocForRecipient,
  redactSceneSystemForRecipient,
  redactTokenForRecipient,
  redactTokenPatchForRecipient,
} from "./redaction";

function makeToken(overrides: Partial<TokenRecord> = {}): TokenRecord {
  return {
    id: "tok-1",
    sceneId: "scene-1",
    x: 100,
    y: 200,
    w: 1,
    h: 1,
    ownership: { default: "NONE", alice: "OBSERVER", bob: "OWNER" },
    _rev: 3,
    name: "Bandit",
    img: "/uploads/bandit.png",
    actorId: "actor-1",
    bars: [{ attribute: "hp", maxAttribute: "hpMax" }],
    hidden: false,
    conditions: ["prone"],
    vision: { enabled: true, range: 300 },
    rotation: 45,
    elevation: 5,
    disposition: "secret",
    aura: { radius: 50, color: "#ff0000" },
    locked: false,
    flipX: true,
    flags: { cpr: { secretNote: "ambush" } },
    ownerId: "legacy-bob",
    ...overrides,
  };
}

function makeActor(id: string, ownership: Document["ownership"]): Document<unknown> {
  return {
    id,
    type: "Actor",
    name: "Hero",
    system: {},
    flags: {},
    ownership,
    schemaVersion: 0,
    migrationStatus: "ok",
    _rev: 1,
  };
}

function makeSceneSystem(): SceneSystem {
  return {
    width: 2000,
    height: 2000,
    background: "/uploads/map.png",
    grid: { size: 50, color: 0xffffff, type: "square" },
    tiles: [
      { id: "t1", x: 0, y: 0, w: 100, h: 100, img: "/uploads/a.png" },
      { id: "t2", x: 10, y: 10, w: 50, h: 50, img: "/uploads/trap.png", hidden: true },
    ],
    templates: [
      { id: "tpl1", kind: "circle", x: 0, y: 0, angle: 0, distance: 10, color: 0xff0000, flags: { gm: { note: "x" } } },
      { id: "tpl2", kind: "cone", x: 0, y: 0, angle: 0, distance: 10, color: 0x00ff00, hidden: true },
    ],
    notes: [
      { id: "n1", x: 50, y: 50, text: "Door" },
      { id: "n2", x: 80, y: 80, text: "Secret trap", hidden: true },
    ],
  };
}

describe("redaction allowlists", () => {
  it("classifies all keys of TokenRecord, SceneSystem and Combatant", () => {
    expect(Object.keys(TOKEN_KEY_POLICY).length).toBeGreaterThanOrEqual(20);
    expect(Object.keys(SCENE_SYSTEM_KEY_POLICY).length).toBeGreaterThanOrEqual(18);
    expect(Object.keys(COMBATANT_KEY_POLICY).length).toBeGreaterThanOrEqual(8);
  });

  it("hides hidden tokens from non-GM recipients", () => {
    const token = makeToken({ hidden: true });
    expect(redactTokenForRecipient(token, { userId: "bob", isGM: false })).toBeNull();
    expect(redactTokenForRecipient(token, { userId: "gm", isGM: true })).toEqual(token);
  });

  it("projects TokenRecord fields according to ownership level", () => {
    const token = makeToken();

    // NONE user: only public geometry/meta, no actorId/bars/flags/vision/secret disposition/other userIds
    const noneView = redactTokenForRecipient(token, { userId: "eve", isGM: false })!;
    expect(noneView).not.toBeNull();
    expect(noneView.name).toBe("Bandit");
    expect(noneView.actorId).toBeUndefined();
    expect(noneView.bars).toBeUndefined();
    expect(noneView.flags).toBeUndefined();
    expect(noneView.vision).toBeUndefined();
    expect(noneView.disposition).toBeUndefined();
    expect(noneView.ownerId).toBeUndefined();
    expect(noneView.hidden).toBeUndefined();
    expect(noneView.ownership).toEqual({ default: "NONE" });

    // OBSERVER user: adds actorId/bars/flags, still no vision or secret disposition
    const obsView = redactTokenForRecipient(token, { userId: "alice", isGM: false })!;
    expect(obsView.actorId).toBe("actor-1");
    expect(obsView.bars).toEqual(token.bars);
    expect(obsView.flags).toEqual(token.flags);
    expect(obsView.vision).toBeUndefined();
    expect(obsView.disposition).toBeUndefined();
    expect(obsView.ownership).toEqual({ default: "NONE", alice: "OBSERVER" });

    // OWNER user: adds vision and secret disposition, still hides other userIds
    const ownerView = redactTokenForRecipient(token, { userId: "bob", isGM: false })!;
    expect(ownerView.vision).toEqual(token.vision);
    expect(ownerView.disposition).toBe("secret");
    expect(ownerView.ownership).toEqual({ default: "NONE", bob: "OWNER" });
  });

  it("inherits ownership from linked Actor when token has no direct override", () => {
    const token = makeToken({ ownership: { default: "NONE" }, actorId: "actor-1" });
    const actor = makeActor("actor-1", { default: "NONE", carol: "OWNER" });
    const getDoc = (id: string) => (id === "actor-1" ? actor : null);

    expect(effectiveTokenOwnershipLevel("carol", token, false, getDoc)).toBe("OWNER");
    expect(effectiveTokenOwnershipLevel("eve", token, false, getDoc)).toBe("NONE");

    // Explicit token override wins over actor ownership
    const overridden = makeToken({ ownership: { default: "NONE", carol: "LIMITED" }, actorId: "actor-1" });
    expect(effectiveTokenOwnershipLevel("carol", overridden, false, getDoc)).toBe("LIMITED");
  });

  it("redacts restricted patch fields while preserving _rev and handling upgrade/downgrade", () => {
    const prev = makeToken({ ownership: { default: "NONE" } });
    const next = makeToken({
      ownership: { default: "NONE" },
      bars: [{ attribute: "hp", maxAttribute: "hpMax" }],
      _rev: 4,
    });

    const restrictedPatch = redactTokenPatchForRecipient(
      prev,
      next,
      { bars: next.bars },
      { userId: "eve", isGM: false },
    );
    expect(restrictedPatch).toEqual({});

    // Upgrade eve NONE -> OWNER
    const upgraded = makeToken({
      ownership: { default: "NONE", eve: "OWNER" },
      _rev: 5,
    });
    const upgradePatch = redactTokenPatchForRecipient(
      prev,
      upgraded,
      { ownership: upgraded.ownership },
      { userId: "eve", isGM: false },
    );
    expect(upgradePatch.actorId).toBe("actor-1");
    expect(upgradePatch.bars).toEqual(upgraded.bars);
    expect(upgradePatch.vision).toEqual(upgraded.vision);
    expect(upgradePatch.disposition).toBe("secret");

    // Downgrade eve OWNER -> OBSERVER
    const downgradedToObs = makeToken({
      ownership: { default: "NONE", eve: "OBSERVER" },
      _rev: 6,
    });
    const downObsPatch = redactTokenPatchForRecipient(
      upgraded,
      downgradedToObs,
      { ownership: downgradedToObs.ownership },
      { userId: "eve", isGM: false },
    );
    expect(downObsPatch.vision).toBeNull();
    expect(downObsPatch.disposition).toBeNull();

    // Downgrade eve OBSERVER -> NONE
    const downNonePatch = redactTokenPatchForRecipient(
      downgradedToObs,
      prev,
      { ownership: prev.ownership },
      { userId: "eve", isGM: false },
    );
    expect(downNonePatch.actorId).toBeNull();
    expect(downNonePatch.bars).toBeNull();
    expect(downNonePatch.vision).toBeNull();
    expect(downNonePatch.flags).toEqual({});
  });

  it("filters hidden tiles, templates and notes from SceneSystem for players", () => {
    const sys = makeSceneSystem();
    const playerSys = redactSceneSystemForRecipient(sys, false);
    expect(playerSys.tiles?.map((t) => t.id)).toEqual(["t1"]);
    expect(playerSys.templates?.map((t) => t.id)).toEqual(["tpl1"]);
    expect(playerSys.templates?.[0]?.flags).toBeUndefined();
    expect(playerSys.notes?.map((n) => n.id)).toEqual(["n1"]);

    const gmSys = redactSceneSystemForRecipient(sys, true);
    expect(gmSys.tiles).toHaveLength(2);
    expect(gmSys.templates).toHaveLength(2);
    expect(gmSys.notes).toHaveLength(2);
  });

  it("filters hidden drawings from SceneSystem for players and strips the flag", () => {
    const sys = {
      ...makeSceneSystem(),
      drawings: [
        { id: "d1", kind: "line", x1: 0, y1: 0, x2: 10, y2: 10, color: 1, strokeWidth: 2 },
        { id: "d2", kind: "line", x1: 0, y1: 0, x2: 5, y2: 5, color: 1, strokeWidth: 2, hidden: true },
      ],
    } as unknown as SceneSystem;
    const playerSys = redactSceneSystemForRecipient(sys, false);
    expect(playerSys.drawings?.map((d) => d.id)).toEqual(["d1"]);
    expect(playerSys.drawings?.[0]).not.toHaveProperty("hidden");

    const gmSys = redactSceneSystemForRecipient(sys, true);
    expect(gmSys.drawings?.map((d) => d.id)).toEqual(["d1", "d2"]);
  });

  it("redacts hidden combatants and sets turn=-1 when the active combatant is hidden", () => {
    const combat: CombatDoc = {
      id: "c1",
      type: "Combat",
      name: "Combate",
      flags: {},
      ownership: { default: "OBSERVER" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 1,
      system: {
        sceneId: "scene-1",
        round: 1,
        turn: 1,
        active: true,
        combatants: [
          { id: "a", name: "Hero", initiative: 18, actorId: "actor-hero", flags: { x: { y: 1 } } },
          { id: "b", name: "Assassin", initiative: 15, actorId: "actor-ass", hidden: true },
          { id: "c", name: "Goblin", initiative: 10, actorId: "actor-gob", flags: { gm: { s: 1 } } },
        ],
      },
    };

    const hiddenActive = redactCombatDocForRecipient(combat, { userId: "alice", isGM: false });
    expect(hiddenActive?.system.combatants.map((c) => c.id)).toEqual(["a", "c"]);
    expect(hiddenActive?.system.turn).toBe(-1);
    expect(hiddenActive?.system.combatants[0]?.actorId).toBeUndefined();
    expect(hiddenActive?.system.combatants[0]?.flags).toBeUndefined();

    // When visible combatant "c" is active (raw index 2), projected index becomes 1
    const visibleActive: CombatDoc = {
      ...combat,
      system: { ...combat.system, turn: 2 },
    };
    const projected = redactCombatDocForRecipient(visibleActive, { userId: "alice", isGM: false });
    expect(projected?.system.turn).toBe(1);

    // Inactive scene returns null under gateSceneActive
    const blocked = redactCombatDocForRecipient(
      combat,
      { userId: "alice", isGM: false },
      { activeSceneId: "other-scene", gateSceneActive: true },
    );
    expect(blocked).toBeNull();
  });
});
