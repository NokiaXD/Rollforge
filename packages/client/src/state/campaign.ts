import { signal, effect } from "@preact/signals";
import type { AudioState, JournalShownEvent } from "@rollforge/protocol";

export const shownJournal = signal<JournalShownEvent | null>(null);
export const audioState = signal<AudioState>({ ambient: null });
export const localAudioVolume = signal<number>(0.7);
export const localAudioMuted = signal<boolean>(false);
export const globalSearchOpen = signal<boolean>(false);

let ambientEl: HTMLAudioElement | null = null;
let currentAmbientUrl: string | null = null;
let ambientEffectInstalled = false;

export function installAudioSync(): void {
  if (ambientEffectInstalled || typeof Audio === "undefined") return;
  ambientEffectInstalled = true;

  effect(() => {
    const ambient = audioState.value.ambient;
    const vol = localAudioMuted.value ? 0 : Math.max(0, Math.min(1, localAudioVolume.value * (ambient?.volume ?? 1)));

    if (!ambient || !ambient.playing) {
      if (ambientEl) {
        ambientEl.pause();
        ambientEl.src = "";
        ambientEl = null;
        currentAmbientUrl = null;
      }
      return;
    }

    if (!ambientEl || currentAmbientUrl !== ambient.url) {
      if (ambientEl) {
        ambientEl.pause();
        ambientEl.src = "";
      }
      ambientEl = new Audio(ambient.url);
      ambientEl.loop = true;
      currentAmbientUrl = ambient.url;
      ambientEl.volume = vol;
      void ambientEl.play().catch(() => {});
    } else {
      ambientEl.volume = vol;
    }
  });
}

export function playSfx(url: string, volume = 1): void {
  if (typeof Audio === "undefined" || localAudioMuted.value) return;
  const el = new Audio(url);
  el.volume = Math.max(0, Math.min(1, localAudioVolume.value * volume));
  void el.play().catch(() => {});
}
