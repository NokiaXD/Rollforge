export interface DiceShapeDef {
  vertices: number[][];
  faces: number[][];
  normals?: number[][];
  tab?: number;
  af?: number;
  faceValues?: number[];
  rotationCombinations?: Record<string, [number, number, number]>;
  shapeClass?: string;
}

export declare const DICE_MODELS: Record<string, unknown>;
export declare const DICE_SHAPE: Record<string, DiceShapeDef>;
