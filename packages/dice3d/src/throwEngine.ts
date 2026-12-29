import { Euler, Group, MathUtils, Mesh, Quaternion, Vector3 } from "three";
import {
  BARRIERS_SCALE,
  COIN_LIFT_VELOCITY,
  LEGACY_TO_METERS,
  SPAWN_DROP_VELOCITY,
  SPAWN_HEIGHT_MIN,
  SPAWN_HEIGHT_RANGE,
  SPAWN_PLANAR_JITTER,
} from "./constants.js";
import type { DiceFactory, DiceUserConfig } from "./diceFactory.js";
import type { DiceScene } from "./diceScene.js";
import { PhysicsWorkerClient, type SimulateThrowResult } from "./physicsWorkerClient.js";
import { DiceShapeLibrary } from "./shapeLibrary.js";
import type { SoundManager } from "./soundManager.js";
import type { DiceSFXManager } from "./sfxManager.js";

export interface ThrowDieRequest {
  type: string;
  forcedResult: number;
  kept: boolean;
}

interface ActiveDie {
  id: number;
  type: string;
  shape: string;
  forcedResult: number;
  kept: boolean;
  mesh: Mesh;
  container: Group;
  startAtIteration: number;
  stepPositions: Float32Array;
  stepQuaternions: Float32Array;
  spawned: boolean;
}

/** Shoemake uniform random quaternion converted to normalized axis-angle (`a` in [0, 1]). */
export function randomPose(): { x: number; y: number; z: number; a: number } {
  const u1 = Math.random();
  const u2 = Math.random() * Math.PI * 2;
  const u3 = Math.random() * Math.PI * 2;
  const sq1 = Math.sqrt(1 - u1);
  const sq2 = Math.sqrt(u1);
  const x = sq1 * Math.sin(u2);
  const y = sq1 * Math.cos(u2);
  const z = sq2 * Math.sin(u3);
  const w = Math.max(-1, Math.min(1, sq2 * Math.cos(u3)));
  const angle = 2 * Math.acos(w);
  const s = Math.sqrt(Math.max(0, 1 - w * w));
  if (s < 1e-6) return { x: 0, y: 1, z: 0, a: 0 };
  return { x: x / s, y: y / s, z: z / s, a: angle / (Math.PI * 2) };
}

/** Computes the quaternion that rotates a landed face to the wanted face for a given shape. */
export function computeSwapQuaternion(shape: string, landedFace: number, wantedFace: number): Quaternion | null {
  const value = Math.trunc(landedFace);
  const result = Math.trunc(wantedFace);
  if (value === result) return new Quaternion();

  const shapeDef = DiceShapeLibrary.get(shape);
  if (!shapeDef?.rotationCombinations) {
    console.warn(`[dice3d] Missing rotationCombinations for shape "${shape}"`);
    return null;
  }
  const rotIndex = value > result ? `${result},${value}` : `${value},${result}`;
  const deg = shapeDef.rotationCombinations[rotIndex];
  if (!deg) {
    console.warn(`[dice3d] Missing rotationCombination "${rotIndex}" for shape "${shape}"`);
    return null;
  }

  const euler = new Euler(MathUtils.degToRad(deg[0]), MathUtils.degToRad(deg[1]), MathUtils.degToRad(deg[2]));
  const quat = new Quaternion().setFromEuler(euler);
  if (value > result) quat.invert();
  return quat;
}

export class ThrowEngine {
  private worker = new PhysicsWorkerClient();
  private workerInitialized = false;
  private activeDice: ActiveDie[] = [];
  private iteration = 0;
  private stepAccumulator = 0;
  private iterationsNeeded = 0;
  private detectedCollides: SimulateThrowResult["detectedCollides"] = [];
  private running = false;
  private rafId = 0;
  private lastTime = 0;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private nextDieId = 1;
  private sfxTriggered = false;
  private throwQueue: Promise<void> = Promise.resolve();
  private tmpQuatDst = [0, 0, 0, 1];

  constructor(
    private readonly diceScene: DiceScene,
    private readonly diceFactory: DiceFactory,
    private readonly soundManager: SoundManager,
    private readonly sfxManager: DiceSFXManager,
  ) {}

  async initPhysics(scaleMultiplier = 1): Promise<void> {
    const margin = {
      top: this.diceScene.display.margin.top * LEGACY_TO_METERS,
      bottom: this.diceScene.display.margin.bottom * LEGACY_TO_METERS,
      left: this.diceScene.display.margin.left * LEGACY_TO_METERS,
      right: this.diceScene.display.margin.right * LEGACY_TO_METERS,
    };

    if (!this.workerInitialized) {
      await this.worker.exec("init", {
        width: this.diceScene.display.containerWidth,
        height: this.diceScene.display.containerHeight,
        margin,
      });
      await this.diceFactory.ensureWorkerShapes(this.worker, scaleMultiplier);
      this.workerInitialized = true;
    } else {
      await this.worker.exec("updateBarriers", {
        width: this.diceScene.display.containerWidth,
        height: this.diceScene.display.containerHeight,
        margin,
      });
      await this.diceFactory.ensureWorkerShapes(this.worker, scaleMultiplier);
    }
  }

  clear(): void {
    if (this.fadeTimer) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    const ids = this.activeDice.map((d) => d.id);
    for (const d of this.activeDice) {
      this.diceScene.scene?.remove(d.container);
    }
    this.activeDice = [];
    this.iteration = 0;
    this.iterationsNeeded = 0;
    this.stepAccumulator = 0;
    if (ids.length > 0 && this.workerInitialized) {
      void this.worker.exec("removeDice", ids);
    }
    this.diceScene.render();
  }

  throwDice(requests: ThrowDieRequest[], config: DiceUserConfig): Promise<void> {
    const job = this.throwQueue.then(() => this.executeThrow(requests, config));
    this.throwQueue = job.catch(() => {});
    return job;
  }

  private async executeThrow(requests: ThrowDieRequest[], config: DiceUserConfig): Promise<void> {
    if (requests.length === 0 || !this.diceScene.scene) return;
    this.clear();
    this.diceFactory.setScale(this.diceScene.display.scale);
    await this.initPhysics(config.scale);
    await this.worker.exec("clearDice");
    void this.soundManager.preloadSounds();

    const forceMult = config.throwingForce === "weak" ? 0.65 : config.throwingForce === "strong" ? 1.45 : 1;
    const innerW = this.diceScene.display.innerWidth || 0.4;
    const innerH = this.diceScene.display.innerHeight || 0.3;
    const halfW = (innerW / 2) * BARRIERS_SCALE;
    const halfH = (innerH / 2) * BARRIERS_SCALE;
    const dist = Math.hypot(halfW, halfH) || 0.25;
    const boost = (Math.random() + 3) * dist * forceMult * 2.2;

    const baseVec = { x: Math.random() * 2 - 1 || 0.5, y: Math.random() * 2 - 1 || 0.5 };
    const workerSpecs: Array<Record<string, unknown>> = [];
    const newDice: ActiveDie[] = [];
    const fanSpacing = Math.max(0.024, this.diceFactory.baseScale * config.scale * 1.4);

    for (let i = 0; i < requests.length; i++) {
      const req = requests[i]!;
      const preset = this.diceFactory.getPreset(req.type);
      const appearance = this.diceFactory.resolveAppearance(config, req.type);
      const mesh = await this.diceFactory.create(
        this.diceScene.scopedTextureCache,
        preset.type,
        appearance,
        config.scale,
      );
      mesh.castShadow = this.diceFactory.shadows;
      mesh.receiveShadow = this.diceFactory.shadows;

      const container = new Group();
      container.add(mesh);

      const angle = (Math.random() * Math.PI) / 5 - Math.PI / 10;
      const vx = baseVec.x * Math.cos(angle) - baseVec.y * Math.sin(angle) || 0.01;
      const vy = baseVec.x * Math.sin(angle) + baseVec.y * Math.cos(angle) || 0.01;
      const len = Math.hypot(vx, vy) || 1;
      const nx = vx / len;
      const ny = vy / len;

      const projector = Math.min(Math.max(Math.abs(nx / (ny || 0.001)), 0.1), 10);
      const spawnX = (nx > 0 ? -1 : 1) * halfW * Math.min(1, projector);
      const spawnZ = (ny > 0 ? -1 : 1) * halfH * Math.min(1, 1 / projector);

      // Spread dice perpendicular to throw direction so they launch together without overlapping
      const lateralOffset = (i - (requests.length - 1) / 2) * fanSpacing;
      const perpX = -ny * lateralOffset;
      const perpZ = nx * lateralOffset;

      const dieRadius = preset.scale * this.diceFactory.baseScale * config.scale;
      const safeMargin = dieRadius * 1.5;
      const maxX = Math.max(0, halfW - safeMargin);
      const maxZ = Math.max(0, halfH - safeMargin);

      const pos = {
        x: MathUtils.clamp(spawnX * 0.8 + perpX + (Math.random() * 2 - 1) * SPAWN_PLANAR_JITTER * 0.4, -maxX, maxX),
        y: Math.random() * SPAWN_HEIGHT_RANGE + SPAWN_HEIGHT_MIN + (i % 3) * 0.018,
        z: MathUtils.clamp(spawnZ * 0.8 + perpZ + (Math.random() * 2 - 1) * SPAWN_PLANAR_JITTER * 0.4, -maxZ, maxZ),
      };
      const velocity = { x: nx * boost, y: SPAWN_DROP_VELOCITY, z: ny * boost };
      const angVel = {
        x: -(Math.random() * ny * 5 + preset.inertia * ny),
        y: 0,
        z: Math.random() * nx * 5 + preset.inertia * nx,
      };
      const axis = preset.shape === "d2" ? { x: 0, y: 0, z: 0, a: 0 } : randomPose();

      if (preset.shape === "d2") {
        velocity.y = COIN_LIFT_VELOCITY;
        angVel.x = -(Math.random() * 6 + 18) * (ny >= 0 ? 1 : -1);
        angVel.y = (Math.random() - 0.5) * 2;
        angVel.z = (Math.random() * 6 + 18) * (nx >= 0 ? 1 : -1);
      }

      const id = this.nextDieId++;
      const startAtIteration = 0;
      let mass = preset.mass;
      if (appearance.material === "metal") mass *= 7;
      else if (appearance.material === "wood") mass *= 0.65;
      else if (["glass", "resin", "frosted"].includes(appearance.material)) mass *= 2;
      else if (appearance.material === "stone") mass *= 1.5;

      workerSpecs.push({
        id,
        shape: preset.shape,
        material: appearance.material,
        vectordata: {
          type: preset.type,
          pos,
          velocity,
          angle: angVel,
          axis,
        },
        mass,
        startAtIteration,
      });

      newDice.push({
        id,
        type: preset.type,
        shape: preset.shape,
        forcedResult: req.forcedResult,
        kept: req.kept,
        mesh,
        container,
        startAtIteration,
        stepPositions: new Float32Array(0),
        stepQuaternions: new Float32Array(0),
        spawned: false,
      });
    }

    await this.worker.exec("createDiceBatch", workerSpecs);
    const sim = await this.worker.exec<SimulateThrowResult>("simulateThrow", {
      minIterations: 50,
      nbIterationsBetweenRolls: 1,
      framerate: 1 / 60,
      canBeFlipped: false,
    });

    const bufferById = new Map<number, { pos: Float32Array; quat: Float32Array }>();
    for (let i = 0; i < sim.ids.length; i++) {
      bufferById.set(sim.ids[i]!, {
        pos: new Float32Array(sim.positionsBuffers[i]!),
        quat: new Float32Array(sim.quaternionsBuffers[i]!),
      });
    }

    for (const die of newDice) {
      const bufs = bufferById.get(die.id);
      if (bufs) {
        die.stepPositions = bufs.pos;
        die.stepQuaternions = bufs.quat;
      }
      const landed = sim.faceValues[die.id];
      if (landed != null) {
        this.swapDiceFace(die, landed);
      }
    }

    this.activeDice = newDice;
    this.detectedCollides = sim.detectedCollides ?? [];
    this.iterationsNeeded = sim.iterationsNeeded;
    this.iteration = 0;
    this.stepAccumulator = 0;
    this.sfxTriggered = false;
    this.lastTime = performance.now();

    if (!this.running) {
      this.running = true;
      this.rafId = requestAnimationFrame((t) => this.animate(t, config));
    }
  }

  private swapDiceFace(die: ActiveDie, faceValue: number): void {
    const preset = this.diceFactory.getPreset(die.type);
    const value = Math.trunc(faceValue);
    const result = preset.faceOf(die.forcedResult);
    const quat = computeSwapQuaternion(die.shape, value, result);
    if (!quat || value === result) return;
    die.mesh.applyQuaternion(quat);
  }

  private drawBetweenSteps(frac: number): void {
    const stepA = this.iteration;
    const stepB = Math.min(this.iterationsNeeded, stepA + 1);
    const t = stepA === stepB ? 0 : Math.max(0, Math.min(1, frac));

    for (const die of this.activeDice) {
      if (!die.spawned && stepA >= die.startAtIteration) {
        die.spawned = true;
        this.diceScene.scene?.add(die.container);
      }
      if (!die.spawned) continue;

      const pos = die.stepPositions;
      const quat = die.stepQuaternions;
      if (pos.length < (stepB + 1) * 3 || quat.length < (stepB + 1) * 4) continue;

      const pa = stepA * 3;
      const pb = stepB * 3;
      die.container.position.set(
        pos[pa]! + (pos[pb]! - pos[pa]!) * t,
        pos[pa + 1]! + (pos[pb + 1]! - pos[pa + 1]!) * t,
        pos[pa + 2]! + (pos[pb + 2]! - pos[pa + 2]!) * t,
      );

      Quaternion.slerpFlat(this.tmpQuatDst, 0, quat, stepA * 4, quat, stepB * 4, t);
      die.container.quaternion.set(
        this.tmpQuatDst[0]!,
        this.tmpQuatDst[1]!,
        this.tmpQuatDst[2]!,
        this.tmpQuatDst[3]!,
      );
    }
  }

  private animate(now: number, config: DiceUserConfig): void {
    if (!this.running) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (this.iteration < this.iterationsNeeded) {
      this.stepAccumulator += dt * 60 * (config.speed || 1);
      const stepAdvance = Math.floor(this.stepAccumulator);
      if (stepAdvance > 0) {
        this.stepAccumulator -= stepAdvance;
        const targetIter = Math.min(this.iterationsNeeded, this.iteration + stepAdvance);

        for (let it = this.iteration + 1; it <= targetIter; it++) {
          const col = this.detectedCollides[it];
          if (col) {
            this.soundManager.playSprite(col[0] as "dice" | "table", col[1], col[2], col[3]);
          }
        }
        this.iteration = targetIter;
      }

      const frac = this.iteration < this.iterationsNeeded ? this.stepAccumulator : 0;
      this.drawBetweenSteps(frac);
    } else if (!this.sfxTriggered) {
      this.drawBetweenSteps(0);
      this.sfxTriggered = true;
      if (this.diceScene.scene) {
        for (const die of this.activeDice) {
          this.sfxManager.triggerForDie(
            this.diceScene.scene,
            new Vector3().copy(die.container.position),
            die.type,
            die.forcedResult,
            config.sfxRules,
          );
        }
      }
      if (config.hideAfterMs > 0) {
        this.fadeTimer = setTimeout(() => {
          this.clear();
          this.running = false;
        }, config.hideAfterMs);
      }
    }

    this.sfxManager.update(dt, this.diceScene.scene);
    this.diceScene.render();

    if (this.iteration < this.iterationsNeeded || this.activeDice.length > 0) {
      this.rafId = requestAnimationFrame((t) => this.animate(t, config));
    } else {
      this.running = false;
    }
  }

  dispose(): void {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.clear();
    this.worker.dispose();
  }
}
