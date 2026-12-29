import { Vector3 } from "three";
import { DICE_SHAPE, type DiceShapeDef } from "./diceModels.js";

export class DiceShapeLibrary {
  static shapes = new Map<string, DiceShapeDef>();
  static builtins = new Set<string>();

  static register(name: string, definition: DiceShapeDef, { builtin = false } = {}): void {
    if (this.shapes.has(name)) return;
    this.shapes.set(name, definition);
    if (builtin) this.builtins.add(name);
  }

  static get(name: string): DiceShapeDef | null {
    return this.shapes.get(name) ?? null;
  }

  static has(name: string): boolean {
    return this.shapes.has(name);
  }

  static getWorkerDefinition(name: string): Omit<DiceShapeDef, "rotationCombinations" | "colliderVertices"> | null {
    const def = this.shapes.get(name);
    if (!def) return null;
    const { rotationCombinations: _omitRot, colliderVertices, ...workerDef } = def;
    if (colliderVertices) {
      workerDef.vertices = colliderVertices;
    }
    return workerDef;
  }
}

for (const [name, data] of Object.entries(DICE_SHAPE)) {
  const definition: DiceShapeDef = { ...data };
  if (definition.vertices) {
    definition.vertices = definition.vertices.map((v) => {
      const n = new Vector3().fromArray(v).normalize();
      return [n.x, n.y, n.z];
    });
  }
  if (definition.colliderVertices) {
    definition.colliderVertices = definition.colliderVertices.map((v) => {
      const n = new Vector3().fromArray(v).normalize();
      return [n.x, n.y, n.z];
    });
  }
  DiceShapeLibrary.register(name, definition, { builtin: true });
}
