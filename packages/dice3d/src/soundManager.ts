interface AudioSprite {
  start: number;
  end: number;
  loop?: boolean;
}

interface SpritemapJson {
  resources: string[];
  spritemap: Record<string, AudioSprite>;
}

export class SoundManager {
  private ctx: AudioContext | null = null;
  private diceBuffer: AudioBuffer | null = null;
  private tableBuffer: AudioBuffer | null = null;
  private soundsDice: Record<string, AudioSprite[]> = {};
  private soundsTable: Record<string, AudioSprite[]> = {};
  private preloaded = false;
  private loadingPromise: Promise<void> | null = null;

  sounds = true;
  volume = 1;
  soundsSurface: "felt" | "wood" | "metal" | "glass" = "felt";

  constructor(private readonly resolveAssetUrl: (rel: string) => string) {}

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  async preloadSounds(): Promise<void> {
    if (this.preloaded) return;
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      try {
        const ctx = this.ensureContext();
        if (!ctx) return;

        const [surfacesRes, dicehitRes] = await Promise.all([
          fetch(this.resolveAssetUrl("sounds/surfaces.json"), { credentials: "include" }),
          fetch(this.resolveAssetUrl("sounds/dicehit.json"), { credentials: "include" }),
        ]);

        if (surfacesRes.ok) {
          const surfacesJson = (await surfacesRes.json()) as SpritemapJson;
          this.parseSpritemap(this.soundsTable, surfacesJson, "surface");
          const audioUrl = this.resolveAssetUrl(`sounds/${surfacesJson.resources[0] ?? "surfaces.mp3"}`);
          this.tableBuffer = await this.decodeAudio(ctx, audioUrl);
        }

        if (dicehitRes.ok) {
          const dicehitJson = (await dicehitRes.json()) as SpritemapJson;
          this.parseSpritemap(this.soundsDice, dicehitJson, "dicehit");
          const audioUrl = this.resolveAssetUrl(`sounds/${dicehitJson.resources[0] ?? "dicehit.mp3"}`);
          this.diceBuffer = await this.decodeAudio(ctx, audioUrl);
        }

        this.preloaded = true;
      } catch {
        // Ignore audio preload failures (e.g. headless/blocked autoplay)
      }
    })();
    return this.loadingPromise;
  }

  private async decodeAudio(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    try {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      return await ctx.decodeAudioData(buf);
    } catch {
      return null;
    }
  }

  private parseSpritemap(target: Record<string, AudioSprite[]>, jsonData: SpritemapJson, prefix: string): void {
    const re = new RegExp(`${prefix}_([a-z_]*)`);
    for (const [key, sprite] of Object.entries(jsonData.spritemap)) {
      const match = key.match(re);
      const type = match?.[1] ?? "default";
      if (!target[type]) target[type] = [];
      target[type]!.push(sprite);
    }
  }

  playSprite(source: "dice" | "table", diceType: string | null, diceMaterial: string | null, strength: number): void {
    if (!this.sounds || this.volume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const buffer = source === "dice" ? this.diceBuffer : this.tableBuffer;
    if (!buffer) return;

    let list: AudioSprite[] | undefined;
    if (source === "dice") {
      if (diceType === "dc") {
        list = this.soundsDice["coin"];
      } else {
        list = (diceMaterial && this.soundsDice[diceMaterial]) || this.soundsDice["plastic"];
      }
    } else {
      list = this.soundsTable[this.soundsSurface] || this.soundsTable["felt"];
    }

    if (!list || list.length === 0) return;
    const sprite = list[Math.floor(Math.random() * list.length)]!;
    const duration = Math.max(0.02, sprite.end - sprite.start);

    const srcNode = ctx.createBufferSource();
    srcNode.buffer = buffer;
    const gainNode = ctx.createGain();
    gainNode.gain.value = Math.max(0, Math.min(1, strength * this.volume));
    srcNode.connect(gainNode);
    gainNode.connect(ctx.destination);
    srcNode.start(0, sprite.start, duration);
  }

  async playFile(relPath: string, vol = 1): Promise<void> {
    if (!this.sounds || this.volume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const buffer = await this.decodeAudio(ctx, this.resolveAssetUrl(relPath));
    if (!buffer) return;
    const srcNode = ctx.createBufferSource();
    srcNode.buffer = buffer;
    const gainNode = ctx.createGain();
    gainNode.gain.value = Math.max(0, Math.min(1, vol * this.volume));
    srcNode.connect(gainNode);
    gainNode.connect(ctx.destination);
    srcNode.start(0);
  }
}
