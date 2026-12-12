import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Points,
  PointsMaterial,
  TextureLoader,
  Vector3,
  type Scene,
} from "three";
import type { SfxRule } from "./diceFactory.js";
import type { SoundManager } from "./soundManager.js";

interface ActiveParticleBurst {
  points: Points;
  velocities: Float32Array;
  age: number;
  maxAge: number;
  gravity: number;
}

export function matchSfxCondition(value: number, condition: string): boolean {
  const c = condition.trim();
  if (!c) return false;
  if (c.startsWith(">=")) return value >= Number(c.slice(2));
  if (c.startsWith("<=")) return value <= Number(c.slice(2));
  if (c.startsWith(">")) return value > Number(c.slice(1));
  if (c.startsWith("<")) return value < Number(c.slice(1));
  return value === Number(c);
}

export class DiceSFXManager {
  private bursts: ActiveParticleBurst[] = [];
  private sparkTexture: import("three").Texture | null = null;

  constructor(
    private readonly resolveAssetUrl: (rel: string) => string,
    private readonly soundManager: SoundManager,
  ) {}

  private getSparkTexture(): import("three").Texture {
    if (!this.sparkTexture) {
      this.sparkTexture = new TextureLoader().load(this.resolveAssetUrl("sfx/textures/sparks_core.webp"));
    }
    return this.sparkTexture;
  }

  triggerForDie(
    scene: Scene,
    position: Vector3,
    diceType: string,
    value: number,
    rules: SfxRule[],
  ): void {
    for (const rule of rules) {
      const typeMatch = rule.diceType === "any" || rule.diceType === diceType;
      if (!typeMatch) continue;
      if (!matchSfxCondition(value, rule.condition)) continue;

      switch (rule.effect) {
        case "epicwin":
          void this.soundManager.playFile("sfx/sounds/epic_win.mp3", 0.9);
          this.spawnBurst(scene, position, rule.color, 65, 0.14, 1.4, -0.22);
          break;
        case "epicfail":
          void this.soundManager.playFile("sfx/sounds/epic_fail.mp3", 0.9);
          this.spawnBurst(scene, position, rule.color || "#ef4444", 35, 0.08, 1.1, -0.05);
          break;
        case "confetti1":
          this.spawnBurst(scene, position, rule.color, 40, 0.11, 1.2, -0.18);
          break;
        case "confetti2":
          this.spawnBurst(scene, position, rule.color, 80, 0.14, 1.5, -0.2);
          break;
        case "confetti3":
          this.spawnBurst(scene, position, rule.color, 130, 0.17, 1.8, -0.22);
          break;
        case "sparkles":
        case "spiral":
        case "vortex":
        case "impact":
        case "outline":
          this.spawnBurst(scene, position, rule.color, 55, 0.12, 1.1, -0.08);
          break;
      }
    }
  }

  private spawnBurst(
    scene: Scene,
    origin: Vector3,
    colorHex: string,
    count: number,
    speed: number,
    maxAge: number,
    gravity: number,
  ): void {
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = origin.x;
      positions[i * 3 + 1] = origin.y + 0.008;
      positions[i * 3 + 2] = origin.z;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.45;
      const s = speed * (0.4 + Math.random() * 0.8);
      velocities[i * 3] = Math.cos(theta) * Math.sin(phi) * s;
      velocities[i * 3 + 1] = Math.cos(phi) * s * 1.1;
      velocities[i * 3 + 2] = Math.sin(theta) * Math.sin(phi) * s;
    }

    const geom = new BufferGeometry();
    geom.setAttribute("position", new Float32BufferAttribute(positions, 3));
    const mat = new PointsMaterial({
      size: 0.012,
      map: this.getSparkTexture(),
      color: new Color(colorHex || "#fbbf24"),
      transparent: true,
      opacity: 1,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const points = new Points(geom, mat);
    scene.add(points);
    this.bursts.push({ points, velocities, age: 0, maxAge, gravity });
  }

  update(dt: number, scene: Scene | null): void {
    if (!scene || this.bursts.length === 0) return;
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]!;
      b.age += dt;
      if (b.age >= b.maxAge) {
        scene.remove(b.points);
        b.points.geometry.dispose();
        (b.points.material as PointsMaterial).dispose();
        this.bursts.splice(i, 1);
        continue;
      }

      const posAttr = b.points.geometry.getAttribute("position") as Float32BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let j = 0; j < arr.length; j += 3) {
        b.velocities[j + 1] = (b.velocities[j + 1] ?? 0) + b.gravity * dt;
        arr[j] = (arr[j] ?? 0) + (b.velocities[j] ?? 0) * dt;
        arr[j + 1] = Math.max(0.002, (arr[j + 1] ?? 0) + (b.velocities[j + 1] ?? 0) * dt);
        arr[j + 2] = (arr[j + 2] ?? 0) + (b.velocities[j + 2] ?? 0) * dt;
      }
      posAttr.needsUpdate = true;
      (b.points.material as PointsMaterial).opacity = Math.max(0, 1 - b.age / b.maxAge);
    }
  }
}
