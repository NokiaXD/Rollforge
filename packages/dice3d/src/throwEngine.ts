import { Euler, Group, MathUtils, Mesh, Quaternion, Vector3 } from "three";
import { LEGACY_TO_METERS } from "./constants.js";
import type { DiceFactory, DiceUserConfig } from "./diceFactory.js";
import type { DiceScene } from "./diceScene.js";
import { PhysicsWorkerClient, type SimulateThrowResult } from "./physicsWorkerClient.js";
import { DiceShapeLibrary } from "./shapeLibrary.js";
import type { SoundManager } from "./soundManager.js";
import type { DiceSFXManager } from "./sfxManager.js";

const SPAWN_HEIGHT_MIN = 200 * LEGACY_TO_METERS;
const SPAWN_HEIGHT_RANGE = 200 * LEGACY_TO_METERS;
const SPAWN_DROP_VELOCITY = -10 * LEGACY_TO_METERS;
const SPAWN_PLANAR_JITTER = 100 * LEGACY_TO_METERS;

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

export class ThrowEngine {
  private worker = new PhysicsWorkerClient();
  private workerInitialized = false;
  private activeDice: ActiveDie[] = [];
  private iteration = 0;
  private iterationsNeeded = 0;
  private detectedCollides: SimulateThrowResult["detectedCollides"] = [];
  private running = false;
  private rafId = 0;
  private lastTime = 0;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private nextDieId = 1;
  private sfxTriggered = false;

  constructor(
    private readonly diceScene: DiceScene,
    private readonly diceFactory: DiceFactory,
    private readonly soundManager: SoundManager,
    private readonly sfxManager: DiceSFXManager,
  ) {}

  async initPhysics(): Promise<void> {
    if (!this.workerInitialized) {
      await this.worker.exec("init", {
        width: this.diceScene.display.containerWidth,
        height: this.diceScene.display.containerHeight,
        margin: {
          top: this.diceScene.display.margin.top * LEGACY_TO_METERS,
          bottom: this.diceScene.display.margin.bottom * LEGACY_TO_METERS,
          left: this.diceScene.display.margin.left * LEGACY_TO_METERS,
          right: this.diceScene.display.margin.right * LEGACY_TO_METERS,
        },
      });
      await this.diceFactory.ensureWorkerShapes(this.worker);
      this.workerInitialized = true;
    } else {
      await this.worker.exec("updateBarriers", {
        width: this.diceScene.display.containerWidth,
        height: this.diceScene.display.containerHeight,
        margin: {
          top: this.diceScene.display.margin.top * LEGACY_TO_METERS,
          bottom: this.diceScene.display.margin.bottom * LEGACY_TO_METERS,
          left: this.diceScene.display.margin.left * LEGACY_TO_METERS,
          right: this.diceScene.display.margin.right * LEGACY_TO_METERS,
        },
      });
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
    if (ids.length > 0 && this.workerInitialized) {
      void this.worker.exec("removeDice", ids);
    }
    this.diceScene.render();
  }

  async throwDice(requests: ThrowDieRequest[], config: DiceUserConfig): Promise<void> {
    if (requests.length === 0 || !this.diceScene.scene) return;
    this.clear();
    await this.initPhysics();
    void this.soundManager.preloadSounds();

    const forceMult = config.throwingForce === "weak" ? 0.65 : config.throwingForce === "strong" ? 1.45 : 1;
    const w = this.diceScene.display.innerWidth || 0.2;
    const h = this.diceScene.display.innerHeight || 0.15;
    const dist = Math.hypot(w, h) || 0.25;
    const boost = (Math.random() + 3) * dist * forceMult * 2.2;

    const baseVec = { x: (Math.random() * 2 - 1) || 0.5, y: (Math.random() * 2 - 1) || 0.5 };
    const workerSpecs: Array<Record<string, unknown>> = [];
    const newDice: ActiveDie[] = [];
    const fanSpacing = 0.024;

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

      // Spread dice perpendicular to throw direction so they all launch together without overlapping
      const lateralOffset = (i - (requests.length - 1) / 2) * fanSpacing;
      const perpX = -ny * lateralOffset;
      const perpZ = nx * lateralOffset;

      const pos = {
        x: w * (nx > 0 ? -1 : 1) * 0.75 + perpX + (Math.random() * 2 - 1) * SPAWN_PLANAR_JITTER * 0.4,
        y: Math.random() * SPAWN_HEIGHT_RANGE + SPAWN_HEIGHT_MIN + (i % 3) * 0.018,
        z: h * (ny > 0 ? -1 : 1) * 0.75 + perpZ + (Math.random() * 2 - 1) * SPAWN_PLANAR_JITTER * 0.4,
      };
      const velocity = { x: nx * boost, y: SPAWN_DROP_VELOCITY, z: ny * boost };
      const angVel = {
        x: -(Math.random() * ny * 5 + preset.inertia * ny),
        y: 0,
        z: Math.random() * nx * 5 + preset.inertia * nx,
      };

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
          axis: { x: 0, y: 0, z: 0, a: 0 },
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
    this.sfxTriggered = false;
    this.lastTime = performance.now();

    if (!this.running) {
      this.running = true;
      this.rafId = requestAnimationFrame((t) => this.animate(t, config));
    }
  }

  private swapDiceFace(die: ActiveDie, faceValue: number): void {
    const preset = this.diceFactory.getPreset(die.type);
    let value = Math.trunc(faceValue);
    let result = Math.trunc(die.forcedResult);
    if (die.shape === "d10" && result === 0) result = 10;
    if (preset.valueMap && preset.valueMap[result] != null) {
      result = preset.valueMap[result]!;
    }
    if (value === result) return;

    const shapeDef = DiceShapeLibrary.get(die.shape);
    if (!shapeDef?.rotationCombinations) return;
    const rotIndex = value > result ? `${result},${value}` : `${value},${result}`;
    const deg = shapeDef.rotationCombinations[rotIndex];
    if (!deg) return;

    const euler = new Euler(MathUtils.degToRad(deg[0]), MathUtils.degToRad(deg[1]), MathUtils.degToRad(deg[2]));
    const quat = new Quaternion().setFromEuler(euler);
    if (value > result) quat.invert();
    die.mesh.applyQuaternion(quat);
  }

  private animate(now: number, config: DiceUserConfig): void {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.iteration < this.iterationsNeeded) {
      const stepAdvance = Math.max(1, Math.round(dt * 60 * (config.speed || 1)));
      const targetIter = Math.min(this.iterationsNeeded, this.iteration + stepAdvance);

      for (let it = this.iteration + 1; it <= targetIter; it++) {
        const col = this.detectedCollides[it];
        if (col) {
          this.soundManager.playSprite(col[0] as "dice" | "table", col[1], col[2], col[3]);
        }
      }
      this.iteration = targetIter;

      for (const die of this.activeDice) {
        if (!die.spawned && this.iteration >= die.startAtIteration) {
          die.spawned = true;
          this.diceScene.scene?.add(die.container);
        }
        if (die.spawned && die.stepPositions.length >= (this.iteration + 1) * 3) {
          die.container.position.fromArray(die.stepPositions, this.iteration * 3);
          die.container.quaternion.fromArray(die.stepQuaternions, this.iteration * 4);
        }
      }
    } else if (!this.sfxTriggered) {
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
