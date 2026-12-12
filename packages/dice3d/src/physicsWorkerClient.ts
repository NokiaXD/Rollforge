import { PHYSICS_WORKER_CODE } from "./physicsWorkerCode.js";

export interface SimulateThrowResult {
  ids: number[];
  quaternionsBuffers: ArrayBuffer[];
  positionsBuffers: ArrayBuffer[];
  detectedCollides: Array<[string, string | null, string | null, number] | undefined>;
  deads: Array<number | false>;
  iterationsNeeded: number;
  faceValues: Record<number, number | null>;
  finalQuaternions: Record<number, { x: number; y: number; z: number; w: number }>;
}

export class PhysicsWorkerClient {
  private worker: Worker | null = null;
  private blobUrl: string | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (!PHYSICS_WORKER_CODE || typeof Worker === "undefined") {
      throw new Error("Web Worker physics runtime unavailable");
    }
    const blob = new Blob([PHYSICS_WORKER_CODE], { type: "application/javascript" });
    this.blobUrl = URL.createObjectURL(blob);
    this.worker = new Worker(this.blobUrl);
    this.worker.onmessage = (ev: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const entry = this.pending.get(ev.data.id);
      if (!entry) return;
      this.pending.delete(ev.data.id);
      if (ev.data.error) entry.reject(new Error(ev.data.error));
      else entry.resolve(ev.data.result);
    };
    this.worker.onerror = (ev) => {
      for (const entry of this.pending.values()) {
        entry.reject(new Error(ev.message || "Physics worker error"));
      }
      this.pending.clear();
    };
    return this.worker;
  }

  exec<T = unknown>(method: string, payload?: unknown): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      worker.postMessage({ id, method, payload });
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
    this.pending.clear();
  }
}
