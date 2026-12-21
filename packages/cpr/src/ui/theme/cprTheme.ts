import type { ClientThemeRegistration } from "@rollforge/extension-api";

export const CPR_THEME: ClientThemeRegistration = {
  id: "cpr",
  label: "Cyberpunk RED",
  description: "Chakra Petch · Obsidiana y carmesí",
  colorScheme: "dark",
  defaultForSystem: true,
  preview: {
    bg: "#131012",
    primary: "#ff453a",
    secondary: "#ffd059",
  },
  tokens: {
    "--rf-font-display": '"Chakra Petch", "Plus Jakarta Sans", system-ui, sans-serif',

    "--rf-primary": "#ff453a",
    "--rf-on-primary": "#1c0202",
    "--rf-primary-container": "#b80d14",
    "--rf-on-primary-container": "#fff0ef",

    "--rf-secondary": "#ffd059",
    "--rf-on-secondary": "#261b00",
    "--rf-secondary-container": "#3a1a1d",
    "--rf-on-secondary-container": "#ffe2dc",

    "--rf-tertiary": "#2ef2e2",
    "--rf-on-tertiary": "#00201d",
    "--rf-tertiary-container": "#074743",
    "--rf-on-tertiary-container": "#a8fff7",

    "--rf-error": "#ff453a",
    "--rf-on-error": "#290000",
    "--rf-error-container": "#5c1012",
    "--rf-on-error-container": "#ffd9d6",

    "--rf-success": "#2ef2e2",
    "--rf-warning": "#ffd059",

    "--rf-surface": "#0c0a0b",
    "--rf-surface-lowest": "#070506",
    "--rf-surface-low": "#131012",
    "--rf-surface-container": "#1a1416",
    "--rf-surface-high": "#241b1e",
    "--rf-surface-highest": "#302327",

    "--rf-on-surface": "#f5eff0",
    "--rf-on-surface-variant": "#b7a2a6",
    "--rf-outline": "#7c5c62",
    "--rf-outline-variant": "rgba(255, 69, 58, 0.22)",

    "--rf-glass": "rgba(16, 12, 14, 0.84)",
    "--rf-glass-strong": "rgba(22, 16, 19, 0.95)",

    "--rf-map-void": "#0a0708",
    "--rf-map-grid": "#4d1b20",

    "--rf-r-xs": "2px",
    "--rf-r-sm": "4px",
    "--rf-r-md": "6px",
    "--rf-r-lg": "8px",
    "--rf-r-xl": "10px",
    "--rf-r-pill": "6px",

    "--rf-head-transform": "uppercase",
    "--rf-head-tracking": "0.055em",
    "--rf-accent-stripe": "linear-gradient(90deg, #ff453a 0%, #ffd059 100%)",
    "--rf-card-notch": "polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%)",
  },
  cssText: `
    html[data-rf-theme="cpr"] .cpr-root,
    html[data-rf-theme="cpr"] .cpr-sheet,
    html[data-rf-theme="cpr"] .cpr-dialog {
      --cpr-color-red: #ff453a;
      --cpr-background-window: #131012;
      --cpr-background-box: #1a1416;
      --cpr-background-header: #0c0a0b;
      --cpr-background-border: #ff453a;
      --cpr-text-normal: #f5eff0;
      --cpr-text-hint: #b7a2a6;
    }
  `,
};
