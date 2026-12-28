import { h } from "../../host";

export type CprIconName =
  | "dice"
  | "trash"
  | "edit"
  | "plus"
  | "minus"
  | "circle-plus"
  | "eye"
  | "eye-slash"
  | "note"
  | "shield"
  | "rotate-left"
  | "circle-up"
  | "circle-down"
  | "wrench"
  | "diamond"
  | "xmark"
  | "check"
  | "circle"
  | "circle-check"
  | "facedown"
  | "equip"
  | "unequip"
  | "install"
  | "uninstall"
  | "crosshair"
  | "bolt"
  | "copy";

const ICON_PATHS: Record<CprIconName, string[]> = {
  dice: [
    "M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5Z",
    "M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01",
  ],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",
    "M10 11v6",
    "M14 11v6",
  ],
  edit: [
    "M12 20h9",
    "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z",
  ],
  plus: ["M12 5v14", "M5 12h14"],
  minus: ["M5 12h14"],
  "circle-plus": ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z", "M12 8v8", "M8 12h8"],
  eye: [
    "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z",
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  ],
  "eye-slash": [
    "M3 3l18 18",
    "M10.58 10.58a2 2 0 0 0 2.84 2.84",
    "M9.88 5.09A10.94 10.94 0 0 1 12 5c6.5 0 10 7 10 7a18.2 18.2 0 0 1-4.12 4.86",
    "M6.61 6.61A18.25 18.25 0 0 0 2 12s3.5 7 10 7a10.7 10.7 0 0 0 4.39-.93",
  ],
  note: [
    "M4 4h16v12l-4 4H4V4Z",
    "M16 20v-4h4",
    "M8 9h8",
    "M8 13h5",
  ],
  shield: ["M12 2 4 5v6c0 5.25 3.4 9.74 8 11 4.6-1.26 8-5.75 8-11V5l-8-3Z"],
  "rotate-left": ["M3 12a9 9 0 1 0 3-6.7L3 8", "M3 3v5h5"],
  "circle-up": ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z", "M16 12l-4-4-4 4", "M12 16V8"],
  "circle-down": ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z", "M8 12l4 4 4-4", "M12 8v8"],
  wrench: [
    "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z",
  ],
  diamond: ["M12 2 22 12 12 22 2 12Z"],
  xmark: ["M18 6 6 18", "M6 6l12 12"],
  check: ["M20 6 9 17l-5-5"],
  circle: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z"],
  "circle-check": ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z", "m9 12 2 2 4-4"],
  facedown: [
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z",
    "M8 9l3 1.5",
    "M16 9l-3 1.5",
    "M9 16c1-1.5 5-1.5 6 0",
  ],
  equip: ["M6 4h12l-1 16H7L6 4Z", "M9 8h6"],
  unequip: ["M6 4h12l-1 16H7L6 4Z", "M3 3l18 18"],
  install: ["M12 3v12", "m7 10 5 5 5-5", "M5 21h14"],
  uninstall: ["M12 15V3", "m7 8 5-5 5 5", "M5 21h14"],
  crosshair: [
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z",
    "M22 12h-4",
    "M6 12H2",
    "M12 6V2",
    "M12 22v-4",
  ],
  bolt: ["M13 2 3 14h7l-1 8 10-12h-7l1-8Z"],
  copy: [
    "M9 9h11v11H9z",
    "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  ],
};

export function CprIcon({
  name,
  size = 13,
  class: cls,
}: {
  name: CprIconName;
  size?: number;
  class?: string;
}) {
  const paths = ICON_PATHS[name] ?? ICON_PATHS.circle;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      class={cls ? `cpr-svg-icon ${cls}` : "cpr-svg-icon"}
      aria-hidden="true"
    >
      {paths.map((d, idx) => (
        <path key={idx} d={d} />
      ))}
    </svg>
  );
}

const WOUND_COLORS: Record<string, { color: string; label: string; bars: number }> = {
  notWounded: { color: "#2d8a4e", label: "Not Wounded", bars: 4 },
  lightlyWounded: { color: "#c9961a", label: "Lightly Wounded", bars: 3 },
  seriouslyWounded: { color: "#d45518", label: "Seriously Wounded (-2)", bars: 2 },
  mortallyWounded: { color: "#bd0713", label: "Mortally Wounded (-4)", bars: 1 },
};

export function WoundStateIcon({ state }: { state: string }) {
  const info = WOUND_COLORS[state] ?? WOUND_COLORS["notWounded"]!;
  return (
    <span class="cpr-wound-badge" title={info.label} style={{ color: info.color }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-label={info.label}>
        <rect x="3" y="15" width="3.5" height="6" rx="0.5" opacity={info.bars >= 1 ? 1 : 0.22} />
        <rect x="8.5" y="11" width="3.5" height="10" rx="0.5" opacity={info.bars >= 2 ? 1 : 0.22} />
        <rect x="14" y="7" width="3.5" height="14" rx="0.5" opacity={info.bars >= 3 ? 1 : 0.22} />
        <rect x="19.5" y="3" width="3.5" height="18" rx="0.5" opacity={info.bars >= 4 ? 1 : 0.22} />
      </svg>
    </span>
  );
}
