import { Vector3 } from "three";

export const WORLD_UP = Object.freeze(new Vector3(0, 1, 0));
export const TARGET_D6_EDGE_METERS = 0.016;
export const GRAVITY_Y = -9.81;
export const LEGACY_TO_METERS = TARGET_D6_EDGE_METERS / 50;
export const METERS_TO_LEGACY = 1 / LEGACY_TO_METERS;
export const BARRIERS_SCALE = 0.97;

export const SPAWN_HEIGHT_MIN = 200 * LEGACY_TO_METERS;
export const SPAWN_HEIGHT_RANGE = 200 * LEGACY_TO_METERS;
export const SPAWN_DROP_VELOCITY = -10 * LEGACY_TO_METERS;
export const SPAWN_PLANAR_JITTER = 100 * LEGACY_TO_METERS;
export const COIN_LIFT_VELOCITY = 220 * LEGACY_TO_METERS;

export const AMBIANCE_LIST: Record<string, string> = {
  foyer_1k: "Neutral (Foyer)",
  warm_restaurant_night_1k: "Taberna (Cálida)",
  shanghai_bund_1k: "Neón (Cyberpunk)",
};
