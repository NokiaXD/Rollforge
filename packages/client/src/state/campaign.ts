import { signal, effect } from "@preact/signals";
import type { AudioState, JournalShownEvent } from "@rollforge/protocol";

const AUDIO_PREFS_STORAGE_KEY = "rollforge.audio";

function loadSavedAudioPrefs(): { volume: number; muted: boolean } {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return { volume: 0.7, muted: false };
    }
    const raw = window.localStorage.getItem(AUDIO_PREFS_STORAGE_KEY);
    if (!raw) return { volume: 0.7, muted: false };
    const parsed = JSON.parse(raw) as { volume?: unknown; muted?: unknown };
    const volume =
      typeof parsed.volume === "number" && Number.isFinite(parsed.volume)
        ? Math.max(0, Math.min(1, parsed.volume))
        : 0.7;
    const muted = typeof parsed.muted === "boolean" ? parsed.muted : false;
    return { volume, muted };
  } catch {
    return { volume: 0.7, muted: false };
  }
}

const initialAudioPrefs = loadSavedAudioPrefs();

export const shownJournal = signal<JournalShownEvent | null>(null);
export const audioState = signal<AudioState>({ ambient: null });
export const localAudioVolume = signal<number>(initialAudioPrefs.volume);
export const localAudioMuted = signal<boolean>(initialAudioPrefs.muted);
export const globalSearchOpen = signal<boolean>(false);

effect(() => {
  const volume = localAudioVolume.value;
  const muted = localAudioMuted.value;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(
        AUDIO_PREFS_STORAGE_KEY,
        JSON.stringify({ volume, muted }),
      );
    }
  } catch {
    // Ignore private mode / quota errors
  }
});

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
