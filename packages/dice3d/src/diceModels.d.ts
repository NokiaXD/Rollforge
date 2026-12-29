export interface DiceShapeDef {
  type?: "ConvexPolyhedron" | "Cylinder";
  vertices: number[][];
  faces: number[][];
  normals?: number[][];
  tab?: number;
  af?: number;
  skipLastFaceIndex?: boolean;
  colliderVertices?: number[][];
  evenInertia?: Array<"x" | "y" | "z">;
  radiusTop?: number;
  radiusBottom?: number;
  height?: number;
  numSegments?: number;
  faceValues?: number[];
  rotationCombinations?: Record<string, [number, number, number]>;
  shapeClass?: string;
}

export declare const DICE_MODELS: Record<string, unknown>;
export declare const DICE_SHAPE: Record<string, DiceShapeDef>;
