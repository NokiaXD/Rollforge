export function runLayerSafe(layerName: string, fn: () => void): void {
  try {
    fn();
  } catch (err) {
    console.error(`[canvas:${layerName}] render error isolated:`, err);
  }
}
