import { computed, signal } from "@preact/signals";
import type { ClientThemeRegistration } from "@rollforge/extension-api";

export interface RegisteredThemeEntry {
  extensionId: string;
  theme: ClientThemeRegistration;
}

const STORAGE_KEY = "rollforge.theme";
const STYLE_EL_ID = "rf-active-theme-style";
const LINK_EL_ID = "rf-active-theme-link";
export const DEFAULT_THEME_ID = "m3-dark";

export const BUILTIN_THEMES: readonly RegisteredThemeEntry[] = [
  {
    extensionId: "core",
    theme: {
      id: "m3-dark",
      label: "Rollforge Oscuro",
      description: "Tonal Material 3 · Redondeado",
      colorScheme: "dark",
      preview: { bg: "#151921", primary: "#b0c6ff", secondary: "#e0b9e5" },
    },
  },
  {
    extensionId: "core",
    theme: {
      id: "m3-light",
      label: "Rollforge Claro",
      description: "Editorial luminoso · Día",
      colorScheme: "light",
      preview: { bg: "#eef2f9", primary: "#2d59a8", secondary: "#75537b" },
    },
  },
  {
    extensionId: "core",
    theme: {
      id: "arcane",
      label: "Arcano",
      description: "Fraunces · Bosque y oro",
      colorScheme: "dark",
      preview: { bg: "#131b17", primary: "#e8c77f", secondary: "#98cfb0" },
    },
  },
];

const extensionThemes = signal<readonly RegisteredThemeEntry[]>([]);
const userExplicitChoice = signal<boolean>(readStoredTheme() !== null);

export const activeThemeId = signal<string>(readStoredTheme() ?? DEFAULT_THEME_ID);
/** Incremented whenever the active theme finishes applying to the DOM. */
export const themeRevision = signal<number>(0);

export const allThemes = computed<readonly RegisteredThemeEntry[]>(() => [
  ...BUILTIN_THEMES,
  ...extensionThemes.value,
]);

export const activeThemeEntry = computed<RegisteredThemeEntry>(() => {
  const id = activeThemeId.value;
  return (
    allThemes.value.find((t) => t.theme.id === id) ??
    BUILTIN_THEMES[0]!
  );
});

let appliedTokenKeys: string[] = [];

function readStoredTheme(): string | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function writeStoredTheme(id: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Ignore storage quota/privacy failures
  }
}

function applyThemeToDom(entry: RegisteredThemeEntry): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const { theme } = entry;

  // Clean up previous inline token overrides
  for (const key of appliedTokenKeys) {
    root.style.removeProperty(key);
  }
  appliedTokenKeys = [];

  root.setAttribute("data-rf-theme", theme.id);
  root.style.colorScheme = theme.colorScheme;

  if (theme.tokens) {
    for (const [key, value] of Object.entries(theme.tokens)) {
      if (!key.startsWith("--")) continue;
      root.style.setProperty(key, value);
      appliedTokenKeys.push(key);
    }
  }

  // Optional external stylesheet
  const existingLink = document.getElementById(LINK_EL_ID) as HTMLLinkElement | null;
  if (theme.stylesheetUrl) {
    if (existingLink) {
      if (existingLink.getAttribute("href") !== theme.stylesheetUrl) {
        existingLink.setAttribute("href", theme.stylesheetUrl);
      }
    } else {
      const link = document.createElement("link");
      link.id = LINK_EL_ID;
      link.rel = "stylesheet";
      link.href = theme.stylesheetUrl;
      document.head.appendChild(link);
    }
  } else {
    existingLink?.remove();
  }

  // Optional raw CSS block
  const existingStyle = document.getElementById(STYLE_EL_ID) as HTMLStyleElement | null;
  if (theme.cssText && theme.cssText.trim().length > 0) {
    if (existingStyle) {
      existingStyle.textContent = theme.cssText;
    } else {
      const style = document.createElement("style");
      style.id = STYLE_EL_ID;
      style.textContent = theme.cssText;
      document.head.appendChild(style);
    }
  } else {
    existingStyle?.remove();
  }

  themeRevision.value = themeRevision.value + 1;
}

export function setActiveTheme(id: string, persist = true): void {
  const target = allThemes.value.find((t) => t.theme.id === id);
  const resolved = target ?? BUILTIN_THEMES[0]!;
  activeThemeId.value = resolved.theme.id;
  if (persist) {
    userExplicitChoice.value = true;
    writeStoredTheme(resolved.theme.id);
  }
  applyThemeToDom(resolved);
}

export function cycleTheme(): void {
  const list = allThemes.value;
  if (list.length === 0) return;
  const idx = list.findIndex((t) => t.theme.id === activeThemeId.value);
  const next = list[(idx + 1) % list.length]!;
  setActiveTheme(next.theme.id, true);
}

export function registerTheme(
  extensionId: string,
  theme: ClientThemeRegistration,
): () => void {
  if (!theme.id || typeof theme.id !== "string") {
    return () => {};
  }
  const entry: RegisteredThemeEntry = { extensionId, theme };
  const idx = extensionThemes.value.findIndex((t) => t.theme.id === theme.id);
  if (idx >= 0) {
    extensionThemes.value = extensionThemes.value.map((t, i) => (i === idx ? entry : t));
  } else {
    extensionThemes.value = [...extensionThemes.value, entry];
  }

  // Re-apply if this was the user's persisted theme (loaded async after boot)
  // or if it is the system's default theme and the user hasn't explicitly chosen one.
  if (activeThemeId.value === theme.id) {
    applyThemeToDom(entry);
  } else if (theme.defaultForSystem && !userExplicitChoice.value) {
    activeThemeId.value = theme.id;
    applyThemeToDom(entry);
  }

  return () => {
    extensionThemes.value = extensionThemes.value.filter(
      (t) => !(t.extensionId === extensionId && t.theme.id === theme.id),
    );
    if (activeThemeId.value === theme.id) {
      setActiveTheme(DEFAULT_THEME_ID, false);
    }
  };
}

export function initThemeSystem(): void {
  applyThemeToDom(activeThemeEntry.value);
}

export function clearThemesForTesting(): void {
  extensionThemes.value = [];
  userExplicitChoice.value = false;
  activeThemeId.value = DEFAULT_THEME_ID;
  applyThemeToDom(BUILTIN_THEMES[0]!);
}

/** Parses a CSS hex color (`#rgb` or `#rrggbb`) into a Pixi numeric color. */
export function parseCssHexColor(raw: string | null | undefined, fallback: number): number {
  if (!raw) return fallback;
  const s = raw.trim();
  const short = /^#([0-9a-f]{3})$/i.exec(s);
  if (short) {
    const [r, g, b] = short[1]!.split("");
    return Number.parseInt(`${r}${r}${g}${g}${b}${b}`, 16);
  }
  const full = /^#([0-9a-f]{6})$/i.exec(s);
  if (full) {
    return Number.parseInt(full[1]!, 16);
  }
  return fallback;
}

/** Reads the active theme's canvas void & grid colors for Pixi rendering. */
export function readThemeCanvasColors(): { background: number; grid: number } {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { background: 0x0d1016, grid: 0x2c313a };
  }
  const styles = window.getComputedStyle(document.documentElement);
  return {
    background: parseCssHexColor(styles.getPropertyValue("--rf-map-void"), 0x0d1016),
    grid: parseCssHexColor(styles.getPropertyValue("--rf-map-grid"), 0x2c313a),
  };
}
