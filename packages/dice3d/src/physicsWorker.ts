import {
  World,
  Material,
  NaiveBroadphase,
  ContactMaterial,
  Body,
  Plane,
  Vec3,
  Cylinder,
  ConvexPolyhedron,
  type ContactEquation,
  type Shape,
} from "cannon-es";
import { Vector3 } from "three";
import { BARRIERS_SCALE, LEGACY_TO_METERS, METERS_TO_LEGACY } from "./constants.js";
import type { DiceShapeDef } from "./diceModels.d.js";

interface DiceBody extends Body {
  diceType?: string;
  diceShape?: string;
  diceMaterial?: string;
  secretRoll?: boolean;
  persistent?: boolean;
  startAtIteration?: number;
  result?: number | null;
  dead?: number | false;
}

class PhysicsSimulation {
  private world!: World;
  private dice_body_material!: Material;
  private desk_body_material!: Material;
  private barrier_body_material!: Material;
  private barriers: Body[] = [];
  private barriersScale = BARRIERS_SCALE;
  private shapeList = new Map<string, Shape>();
  private shapeDefs = new Map<string, DiceShapeDef>();
  private diceList = new Map<number, DiceBody>();
  private soundDelay = 2;
  private lastSoundType = "";
  private lastSoundStep = 0;
  private lastSound = 0;
  private detectedCollides: Array<[string, string | null, string | null, number] | undefined> = [];
  private animstate = "throw";
  private iteration = 0;
  private iterationsNeeded = 0;
  private muteSoundSecretRolls = false;

  init(data: {
    height: number;
    width: number;
    margin: { top: number; bottom: number; left: number; right: number };
    muteSoundSecretRolls?: boolean;
  }) {
    this.world = new World();
    this.dice_body_material = new Material();
    this.desk_body_material = new Material();
    this.barrier_body_material = new Material();
    this.diceList = new Map();
    this.world.gravity.set(0, -9.8 * 800, 0);
    this.world.broadphase = new NaiveBroadphase();
    this.world.solver.iterations = 14;
    this.world.allowSleep = true;
    this.muteSoundSecretRolls = data.muteSoundSecretRolls ?? false;

    this.addContactMaterials();
    this.addDesk();
    this.addBarriers(
      data.height * METERS_TO_LEGACY,
      data.width * METERS_TO_LEGACY,
      {
        top: data.margin.top * METERS_TO_LEGACY,
        bottom: data.margin.bottom * METERS_TO_LEGACY,
        left: data.margin.left * METERS_TO_LEGACY,
        right: data.margin.right * METERS_TO_LEGACY,
      },
    );
    this.reset();
    this.animstate = "throw";
    return { ok: true };
  }

  private addContactMaterials() {
    const configs = [
      { m: [this.desk_body_material, this.dice_body_material] as const, opts: { friction: 0.01, restitution: 0.5 } },
      { m: [this.barrier_body_material, this.dice_body_material] as const, opts: { friction: 0, restitution: 0.95 } },
      { m: [this.dice_body_material, this.dice_body_material] as const, opts: { friction: 0.01, restitution: 0.7 } },
    ];
    for (const c of configs) {
      this.world.addContactMaterial(new ContactMaterial(c.m[0], c.m[1], c.opts));
    }
  }

  private addDesk() {
    const desk = new Body({
      allowSleep: false,
      mass: 0,
      shape: new Plane(),
      material: this.desk_body_material,
    });
    desk.quaternion.setFromAxisAngle(new Vec3(1, 0, 0), -Math.PI / 2);
    this.world.addBody(desk);
  }

  private addBarriers(
    height: number,
    width: number,
    margin: { top: number; bottom: number; left: number; right: number },
  ) {
    this.barriers = [];
    const barriersConfig = [
      { axis: new Vec3(1, 0, 0), angle: Math.PI, position: new Vec3(0, 0, (height - margin.bottom * 2) * this.barriersScale) },
      { axis: new Vec3(1, 0, 0), angle: 0, position: new Vec3(0, 0, (-height + margin.top * 2) * this.barriersScale) },
      { axis: new Vec3(0, 1, 0), angle: -Math.PI / 2, position: new Vec3((width - margin.right * 2) * this.barriersScale, 0, 0) },
      { axis: new Vec3(0, 1, 0), angle: Math.PI / 2, position: new Vec3((-width + margin.left * 2) * this.barriersScale, 0, 0) },
    ];
    for (const cfg of barriersConfig) {
      const barrier = new Body({
        allowSleep: false,
        mass: 0,
        shape: new Plane(),
        material: this.barrier_body_material,
      });
      barrier.quaternion.setFromAxisAngle(cfg.axis, cfg.angle);
      barrier.position.copy(cfg.position);
      this.world.addBody(barrier);
      this.barriers.push(barrier);
    }
  }

  updateBarriers({
    height,
    width,
    margin,
  }: {
    height: number;
    width: number;
    margin: { top: number; bottom: number; left: number; right: number };
  }) {
    if (this.barriers.length < 4) return { ok: false };
    const h = height * METERS_TO_LEGACY;
    const w = width * METERS_TO_LEGACY;
    const mt = margin.top * METERS_TO_LEGACY;
    const mb = margin.bottom * METERS_TO_LEGACY;
    const mr = margin.right * METERS_TO_LEGACY;
    const ml = margin.left * METERS_TO_LEGACY;
    this.barriers[0]!.position.set(0, 0, (h - mb * 2) * this.barriersScale);
    this.barriers[1]!.position.set(0, 0, (-h + mt * 2) * this.barriersScale);
    this.barriers[2]!.position.set((w - mr * 2) * this.barriersScale, 0, 0);
    this.barriers[3]!.position.set((-w + ml * 2) * this.barriersScale, 0, 0);
    return { ok: true };
  }

  private _evenInertia(body: Body, axes: Array<"x" | "y" | "z">) {
    if (!axes || axes.length < 2) return;
    let sum = 0;
    for (const axis of axes) sum += body.inertia[axis];
    const avg = sum / axes.length;
    if (avg <= 0) return;
    for (const axis of axes) {
      body.inertia[axis] = avg;
      body.invInertia[axis] = 1 / avg;
    }
    body.updateInertiaWorld(true);
  }

  private forgetPreviousStep(body: Body) {
    body.previousPosition.copy(body.position);
    body.previousQuaternion.copy(body.quaternion);
    body.interpolatedPosition.copy(body.position);
    body.interpolatedQuaternion.copy(body.quaternion);
  }

  createShape({ name, radius, definition }: { name: string; radius: number; definition: DiceShapeDef & { type?: string; skipLastFaceIndex?: boolean; radiusTop?: number; radiusBottom?: number; height?: number; numSegments?: number } }) {
    const legacyRadius = radius * METERS_TO_LEGACY;
    if (definition.type === "Cylinder") {
      this.shapeList.set(
        name,
        new Cylinder(
          legacyRadius * (definition.radiusTop ?? 1),
          legacyRadius * (definition.radiusBottom ?? 1),
          legacyRadius * (definition.height ?? 0.1),
          definition.numSegments ?? 20,
        ),
      );
    } else {
      const cv = definition.vertices.map((v) => new Vec3(v[0]! * legacyRadius, v[1]! * legacyRadius, v[2]! * legacyRadius));
      const cf = definition.faces.map((f) => (definition.skipLastFaceIndex ? f.slice(0, f.length - 1) : f));
      this.shapeList.set(name, new ConvexPolyhedron({ vertices: cv, faces: cf }));
    }
    this.shapeDefs.set(name, definition);
    return { ok: true };
  }

  createDiceBatch(
    specs: Array<{
      id: number;
      shape: string;
      material: string;
      vectordata: {
        type: string;
        pos: { x: number; y: number; z: number };
        velocity: { x: number; y: number; z: number };
        angle: { x: number; y: number; z: number };
        axis: { x: number; y: number; z: number; a: number };
      };
      mass: number;
      startAtIteration: number;
      options?: { secret?: boolean; persistent?: boolean };
    }>,
  ) {
    for (const spec of specs) {
      const resolvedShape = this.shapeList.get(spec.shape);
      if (!resolvedShape) continue;
      const body = new Body({
        allowSleep: true,
        sleepSpeedLimit: 75,
        sleepTimeLimit: 0.9,
        mass: spec.mass,
        shape: resolvedShape,
        material: this.dice_body_material,
      }) as DiceBody;
      body.type = Body.DYNAMIC;
      const vd = spec.vectordata;
      body.position.set(vd.pos.x * METERS_TO_LEGACY, vd.pos.y * METERS_TO_LEGACY, vd.pos.z * METERS_TO_LEGACY);
      body.quaternion.setFromAxisAngle(new Vec3(vd.axis.x, vd.axis.y, vd.axis.z), vd.axis.a * Math.PI * 2);
      body.angularVelocity.set(vd.angle.x, vd.angle.y, vd.angle.z);
      body.velocity.set(vd.velocity.x * METERS_TO_LEGACY, vd.velocity.y * METERS_TO_LEGACY, vd.velocity.z * METERS_TO_LEGACY);
      const def = this.shapeDefs.get(spec.shape);
      if (def?.evenInertia) {
        this._evenInertia(body, def.evenInertia);
      }
      body.linearDamping = 0.1;
      body.angularDamping = 0.1;
      body.addEventListener("collide", (ev: { body: DiceBody; target: DiceBody; contact?: ContactEquation }) =>
        this.eventCollide(ev),
      );
      body.diceType = vd.type;
      body.diceShape = spec.shape;
      body.diceMaterial = spec.material;
      body.secretRoll = spec.options?.secret ?? false;
      body.persistent = spec.options?.persistent ?? false;
      body.startAtIteration = spec.startAtIteration;
      this.forgetPreviousStep(body);
      this.diceList.set(spec.id, body);
      if (spec.startAtIteration === 0) {
        this.world.addBody(body);
      }
    }
    return { ok: true };
  }

  clearDice() {
    for (const [, dice] of this.diceList) {
      this.world.removeBody(dice);
    }
    this.diceList.clear();
    return { ok: true };
  }

  removeDice(ids: number[]) {
    for (const id of ids) {
      const dice = this.diceList.get(id);
      if (dice) {
        this.world.removeBody(dice);
        this.diceList.delete(id);
      }
    }
    for (const [, dice] of this.diceList) dice.wakeUp();
    return { ok: true };
  }

  private impactStrength(impact: number, min: number): number {
    if (impact < min) return 0;
    return Math.max(Math.min((impact - min) / 450, 1), 0.2);
  }

  private eventCollide({ body, target, contact }: { body: DiceBody; target: DiceBody; contact?: ContactEquation }) {
    if (!body || !target) return;
    if (body.collisionResponse === false || target.collisionResponse === false) return;
    const now = this.world.stepnumber;
    const currentSoundType = body.mass > 0 ? "dice" : "table";
    if (this.lastSoundStep === now || this.lastSound > now) {
      if (currentSoundType === "dice" && this.lastSoundType === "dice") return;
    }

    const impact = contact
      ? Math.abs(contact.getImpactVelocityAlongNormal())
      : Math.max(body.velocity.length(), target.velocity.length());

    if (body.mass > 0) {
      const strength = this.impactStrength(impact, 100);
      if (strength <= 0) return;
      if (this.animstate === "simulate") {
        this.detectedCollides[this.iteration] = ["dice", body.diceType ?? null, body.diceMaterial ?? null, strength];
      }
      this.lastSoundType = "dice";
    } else {
      const strength = this.impactStrength(impact, 50);
      if (strength <= 0) return;
      if (this.animstate === "simulate") {
        this.detectedCollides[this.iteration] = ["table", null, null, strength];
      }
      this.lastSoundType = "table";
    }
    this.lastSoundStep = now;
    this.lastSound = now + this.soundDelay;
  }

  getDiceValue(id: number): number | null {
    const dice = this.diceList.get(id);
    if (!dice) return null;
    if (dice.result != null) return dice.result;

    const def = dice.diceShape ? this.shapeDefs.get(dice.diceShape) : undefined;
    const faceValues = def?.faceValues;
    if (!faceValues) return 1;

    const vector = new Vector3(0, dice.diceShape === "d4" ? -1 : 1, 0);
    const faceCannon = new Vector3();
    const shape = dice.shapes[0] as ConvexPolyhedron | undefined;
    if (!shape || !("faceNormals" in shape)) return faceValues[0] ?? 1;

    let closestFace = 0;
    let closestAngle = Math.PI * 2;
    for (let i = 0; i < shape.faceNormals.length; ++i) {
      if (faceValues[i] === 0) continue;
      const fn = shape.faceNormals[i]!;
      faceCannon.set(fn.x, fn.y, fn.z);
      const q = dice.quaternion;
      faceCannon.applyQuaternion({ x: q.x, y: q.y, z: q.z, w: q.w } as unknown as THREE.Quaternion);
      const angle = faceCannon.angleTo(vector);
      if (angle < closestAngle) {
        closestAngle = angle;
        closestFace = i;
      }
    }
    const dieValue = faceValues[closestFace] ?? 1;
    dice.result = dieValue;
    return dieValue;
  }

  private reset() {
    this.lastSoundType = "";
    this.lastSoundStep = 0;
    this.lastSound = 0;
    this.detectedCollides = new Array(1000);
    this.iterationsNeeded = 0;
    this.animstate = "simulate";
    this.iteration = 0;
  }

  simulateThrow({
    minIterations,
    nbIterationsBetweenRolls,
    framerate,
    canBeFlipped,
  }: {
    minIterations: number;
    nbIterationsBetweenRolls: number;
    framerate: number;
    canBeFlipped: boolean;
  }) {
    this.reset();
    const MAX_FRAMES = 1001;
    const maxIterations = 1000;
    const tracked = new Map<number, { dice: DiceBody; posBuffer: Float32Array; quatBuffer: Float32Array }>();

    const startTracking = (trackId: number, dice: DiceBody, frame: number) => {
      const posBuffer = new Float32Array(MAX_FRAMES * 3);
      const quatBuffer = new Float32Array(MAX_FRAMES * 4);
      const bfPos = [
        dice.position.x * LEGACY_TO_METERS,
        dice.position.y * LEGACY_TO_METERS,
        dice.position.z * LEGACY_TO_METERS,
      ];
      const bfQuat = [dice.quaternion.x, dice.quaternion.y, dice.quaternion.z, dice.quaternion.w];
      for (let f = 0; f <= frame; f++) {
        posBuffer.set(bfPos, f * 3);
        quatBuffer.set(bfQuat, f * 4);
      }
      tracked.set(trackId, { dice, posBuffer, quatBuffer });
    };

    const primaryDiceRefs: DiceBody[] = [];
    for (const [id, dice] of this.diceList) {
      if ((dice.startAtIteration ?? 0) > 0 || dice.mass === 0 || dice.sleepState >= 2) continue;
      if (!dice.persistent) primaryDiceRefs.push(dice);
      startTracking(id, dice, 0);
    }

    while (this.iteration < maxIterations) {
      ++this.iteration;
      if (!(this.iteration % nbIterationsBetweenRolls)) {
        for (const [id, dice] of this.diceList) {
          if (dice.startAtIteration === this.iteration) {
            this.world.addBody(dice);
            if (!tracked.has(id)) startTracking(id, dice, this.iteration);
          }
        }
      }

      this.world.step(framerate);

      for (const entry of tracked.values()) {
        const d = entry.dice;
        entry.posBuffer.set(
          [d.position.x * LEGACY_TO_METERS, d.position.y * LEGACY_TO_METERS, d.position.z * LEGACY_TO_METERS],
          this.iteration * 3,
        );
        entry.quatBuffer.set([d.quaternion.x, d.quaternion.y, d.quaternion.z, d.quaternion.w], this.iteration * 4);
      }

      if (this.iteration >= (minIterations || 0)) {
        let allSettled = true;
        for (const ref of primaryDiceRefs) {
          if (ref.sleepState < 2) {
            allSettled = false;
            break;
          }
        }
        if (allSettled) break;
      }
    }

    this.iterationsNeeded = this.iteration;
    const faceValues: Record<number, number | null> = {};
    const finalQuaternions: Record<number, { x: number; y: number; z: number; w: number }> = {};

    for (const [id, dice] of this.diceList) {
      if (tracked.has(id)) {
        dice.result = null;
        faceValues[id] = this.getDiceValue(id);
        finalQuaternions[id] = {
          x: dice.quaternion.x,
          y: dice.quaternion.y,
          z: dice.quaternion.z,
          w: dice.quaternion.w,
        };
      }
      if (!dice.persistent && !canBeFlipped) {
        if (!dice.result) dice.result = this.getDiceValue(id);
        dice.mass = 0;
        dice.dead = this.iterationsNeeded;
        dice.updateMassProperties();
      }
    }

    this.animstate = "throw";

    const ids: number[] = [];
    const quaternionsBuffers: ArrayBuffer[] = [];
    const positionsBuffers: ArrayBuffer[] = [];
    const deads: Array<number | false> = [];

    for (const [trackId, entry] of tracked) {
      ids.push(trackId);
      quaternionsBuffers.push(entry.quatBuffer.buffer as ArrayBuffer);
      positionsBuffers.push(entry.posBuffer.buffer as ArrayBuffer);
      deads.push(entry.dice.dead ?? false);
    }

    return {
      result: {
        ids,
        quaternionsBuffers,
        positionsBuffers,
        detectedCollides: this.detectedCollides,
        deads,
        iterationsNeeded: this.iterationsNeeded,
        faceValues,
        finalQuaternions,
      },
      transfer: [...quaternionsBuffers, ...positionsBuffers],
    };
  }
}

const sim = new PhysicsSimulation();

self.onmessage = (event: MessageEvent<{ id: number; method: string; payload: unknown }>) => {
  const { id, method, payload } = event.data;
  try {
    const fn = (sim as unknown as Record<string, unknown>)[method];
    if (typeof fn !== "function") {
      self.postMessage({ id, error: `Unknown physics method: ${method}` });
      return;
    }
    const res = (fn as (arg: unknown) => unknown).call(sim, payload);
    if (res && typeof res === "object" && "transfer" in res && "result" in res) {
      (self as unknown as { postMessage(msg: unknown, transfer: Transferable[]): void }).postMessage(
        { id, result: res.result },
        res.transfer as Transferable[],
      );
    } else {
      self.postMessage({ id, result: res });
    }
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
