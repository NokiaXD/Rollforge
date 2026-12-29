import { useEffect, useRef, useState } from "preact/hooks";
import type { IconType } from "react-icons";
import { isGmRole, type Macro } from "@rollforge/protocol";
import {
  LuBrickWall,
  LuCircleDot,
  LuCloud,
  LuCrosshair,
  LuDices,
  LuEraser,
  LuEye,
  LuHand,
  LuImage,
  LuLamp,
  LuLocateFixed,
  LuMapPin,
  LuMousePointer,
  LuPencil,
  LuSlidersHorizontal,
  LuTerminal,
} from "react-icons/lu";
import {
  listExtensionToolsForGroup,
  type RegisteredCanvasTool,
} from "../extensions/clientCanvasTools";
import { registerKeybinding } from "../extensions/clientKeybindings";
import { currentUser } from "../state/auth";
import {
  cycleCenterOnMyToken,
  effectiveIsGM,
  gmPlayerPreview,
  macroHotbarPreference,
  spacePanHeld,
  toggleGmPlayerPreview,
  toggleMacroHotbar,
  viewportZoomPercent,
} from "../state/canvasToolbar";
import { listDocumentsByType } from "../state/documents";
import { activeCanvasTool, type CoreCanvasTool } from "../state/scene";
import { viewedScene } from "../state/scenes";
import { Icon } from "./Icon";
import { QuickDicePopover } from "./QuickDicePopover";
import { ViewControlsPopover } from "./ViewControlsPopover";

interface CoreToolDef {
  id: CoreCanvasTool;
  icon: IconType;
  label: string;
  title: string;
  shortcut: string;
  gmOnly?: boolean;
}

const INTERACT_CORE_PRE: readonly CoreToolDef[] = [
  {
    id: "select",
    icon: LuMousePointer,
    label: "Mover",
    title: "Seleccionar y mover tokens (Shift+arrastrar selecciona varios)",
    shortcut: "V",
  },
  {
    id: "pan",
    icon: LuHand,
    label: "Mano",
    title: "Panear cámara (también manteniendo Espacio)",
    shortcut: "H",
  },
];

const INTERACT_CORE_POST: readonly CoreToolDef[] = [
  {
    id: "ping",
    icon: LuLocateFixed,
    label: "Ping",
    title: "Enviar ping al mapa (GM: Shift+clic trae jugadores)",
    shortcut: "P",
  },
];

const TACTICAL_CORE: readonly CoreToolDef[] = [
  {
    id: "template",
    icon: LuCircleDot,
    label: "Área",
    title: "Plantillas tácticas / Áreas de efecto (AoE)",
    shortcut: "A",
  },
  {
    id: "draw",
    icon: LuPencil,
    label: "Dibujar",
    title: "Dibujo libre, formas, texto y puntero láser",
    shortcut: "D",
  },
  {
    id: "eraser",
    icon: LuEraser,
    label: "Borrar",
    title: "Borrar trazos, áreas, notas, muros o luces individuales",
    shortcut: "E",
  },
  {
    id: "note",
    icon: LuMapPin,
    label: "Nota",
    title: "Colocar o editar pines y notas vinculadas a diarios",
    shortcut: "N",
  },
];

const GM_SCENE_CORE: readonly CoreToolDef[] = [
  {
    id: "tiles",
    icon: LuImage,
    label: "Tiles",
    title: "Gestionar tiles e imágenes en escena",
    shortcut: "I",
    gmOnly: true,
  },
  {
    id: "wall",
    icon: LuBrickWall,
    label: "Paredes",
    title: "Trazar muros, puertas, cerraduras y ventanas",
    shortcut: "W",
    gmOnly: true,
  },
  {
    id: "light",
    icon: LuLamp,
    label: "Luces",
    title: "Fuentes de luz dinámica y presets",
    shortcut: "L",
    gmOnly: true,
  },
  {
    id: "fog",
    icon: LuCloud,
    label: "Niebla",
    title: "Niebla de guerra (activar, revelar y cubrir)",
    shortcut: "F",
    gmOnly: true,
  },
];

const ALL_SHORTCUT_TOOLS: readonly CoreToolDef[] = [
  ...INTERACT_CORE_PRE,
  ...INTERACT_CORE_POST,
  ...TACTICAL_CORE,
  ...GM_SCENE_CORE,
];

function CoreToolButton({
  def,
  active,
  accentWarn = false,
}: {
  def: CoreToolDef;
  active: boolean;
  accentWarn?: boolean;
}) {
  const ToolIcon = def.icon;
  return (
    <button
      type="button"
      title={`${def.title} (${def.shortcut})`}
      aria-pressed={active}
      onClick={() => {
        activeCanvasTool.value = def.id;
      }}
      class={`flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[var(--rf-r-pill)] transition-all cursor-pointer ${
        active
          ? "bg-[var(--rf-secondary-container)] px-3 text-[var(--rf-on-secondary-container)] font-bold"
          : accentWarn
            ? "w-9 bg-[color-mix(in_srgb,var(--rf-warning)_16%,transparent)] text-[var(--rf-warning)] hover:bg-[color-mix(in_srgb,var(--rf-warning)_25%,transparent)]"
            : "w-9 text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_8%,transparent)] hover:text-[var(--rf-on-surface)]"
      }`}
    >
      <ToolIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {active && <span class="text-[11px] leading-none">{def.label}</span>}
    </button>
  );
}

export function ExtensionToolButton({
  entry,
  compact = false,
}: {
  entry: RegisteredCanvasTool;
  compact?: boolean;
}) {
  const { registration: reg, toolId } = entry;
  const kind = reg.kind ?? "tool";
  const active =
    kind === "tool"
      ? activeCanvasTool.value === toolId
      : kind === "toggle"
        ? Boolean(reg.isActive?.())
        : false;
  const tip = reg.shortcut
    ? `${reg.title ?? reg.label} (${reg.shortcut})`
    : (reg.title ?? reg.label);

  const handleClick = () => {
    if (kind === "tool") {
      activeCanvasTool.value = active ? "select" : toolId;
      reg.onClick?.();
    } else {
      reg.onClick?.();
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        title={tip}
        aria-pressed={active}
        onClick={handleClick}
        class={`flex h-9 shrink-0 items-center justify-center gap-1 rounded-[var(--rf-r-pill)] px-2.5 text-[10.5px] font-bold transition-all cursor-pointer ${
          active
            ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
            : "text-[var(--rf-on-surface-variant)]"
        }`}
      >
        <Icon icon={reg.icon} class="h-3.5 w-3.5 shrink-0" />
        <span>{reg.label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      title={tip}
      aria-pressed={active}
      onClick={handleClick}
      class={`flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[var(--rf-r-pill)] transition-all cursor-pointer ${
        active
          ? "bg-[var(--rf-secondary-container)] px-3 text-[var(--rf-on-secondary-container)] font-bold"
          : "w-9 text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_8%,transparent)] hover:text-[var(--rf-on-surface)]"
      }`}
    >
      <Icon icon={reg.icon} class="h-4 w-4 shrink-0" />
      {active && <span class="text-[11px] leading-none">{reg.label}</span>}
    </button>
  );
}

export function CanvasToolbar() {
  const rawIsGM = isGmRole(currentUser.value?.role);
  const isGM = effectiveIsGM.value;
  const tool = activeCanvasTool.value;
  const panActive = tool === "pan" || spacePanHeld.value;
  const scene = viewedScene.value;
  const fogEnabled = Boolean(scene?.system.fog?.enabled);
  const previewing = rawIsGM && gmPlayerPreview.value;
  const zoomPct = viewportZoomPercent.value;

  const macros = listDocumentsByType<Macro>("Macro");
  const hasMacros = macros.some((m) => typeof m.system?.slot === "number");
  const macrosVisible = macroHotbarPreference.value ?? hasMacros;

  const [openMenu, setOpenMenu] = useState<"dice" | "view" | null>(null);
  const diceRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);

  // Declarative keyboard shortcuts feeding both listeners & tooltips (Ogres pattern)
  useEffect(() => {
    const disposers = ALL_SHORTCUT_TOOLS.map((def) =>
      registerKeybinding({
        id: `toolbar.${def.id}`,
        label: def.label,
        category: "canvas",
        key: def.shortcut.toLowerCase(),
        when: () => !def.gmOnly || effectiveIsGM.value,
        handler: (e) => {
          e.preventDefault();
          activeCanvasTool.value = def.id;
        },
      }),
    );

    disposers.push(
      registerKeybinding({
        id: "toolbar.toggleMacros",
        label: "Alternar barra de macros",
        category: "navigation",
        key: "m",
        handler: (e) => {
          e.preventDefault();
          const anyMacro = listDocumentsByType<Macro>("Macro").some(
            (m) => typeof m.system?.slot === "number",
          );
          toggleMacroHotbar(anyMacro);
        },
      }),
    );

    return () => {
      for (const off of disposers) off();
    };
  }, []);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (openMenu === "dice" && diceRef.current && !diceRef.current.contains(target)) {
        setOpenMenu(null);
      } else if (openMenu === "view" && viewRef.current && !viewRef.current.contains(target)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const extInteract = listExtensionToolsForGroup("interact", isGM);
  const extTactical = listExtensionToolsForGroup("tactical", isGM);
  const extGm = listExtensionToolsForGroup("gm", isGM);
  const extUtility = listExtensionToolsForGroup("utility", isGM);

  return (
    <div
      data-rf-shell="toolbar"
      class="rf-island-strong pointer-events-auto relative flex max-w-[calc(100vw-24px)] items-center gap-0.5 rounded-[var(--rf-r-pill)] p-1.5"
    >
      <div class="flex items-center gap-0.5 overflow-x-auto">
        {/* Group 1: Interact & Measure */}
        {INTERACT_CORE_PRE.map((def) => (
          <CoreToolButton
            key={def.id}
            def={def}
            active={def.id === "pan" ? panActive : tool === def.id && !spacePanHeld.value}
          />
        ))}
        {extInteract.map((entry) => (
          <ExtensionToolButton key={entry.toolId} entry={entry} />
        ))}
        {INTERACT_CORE_POST.map((def) => (
          <CoreToolButton key={def.id} def={def} active={tool === def.id && !spacePanHeld.value} />
        ))}

        <div class="mx-1 h-5 w-px shrink-0 bg-[var(--rf-outline-variant)]" />

        {/* Group 2: Tactical & Annotation */}
        {TACTICAL_CORE.map((def) => (
          <CoreToolButton key={def.id} def={def} active={tool === def.id && !spacePanHeld.value} />
        ))}
        {extTactical.map((entry) => (
          <ExtensionToolButton key={entry.toolId} entry={entry} />
        ))}

        {/* Group 3: GM Scene Controls (hidden for players and during GM Player Preview) */}
        {isGM && (
          <>
            <div class="mx-1 h-5 w-px shrink-0 bg-[var(--rf-outline-variant)]" />
            {GM_SCENE_CORE.map((def) => (
              <CoreToolButton
                key={def.id}
                def={def}
                active={tool === def.id && !spacePanHeld.value}
                accentWarn={def.id === "fog" && fogEnabled}
              />
            ))}
            {extGm.map((entry) => (
              <ExtensionToolButton key={entry.toolId} entry={entry} />
            ))}
          </>
        )}

        {extUtility.length > 0 && (
          <>
            <div class="mx-1 h-5 w-px shrink-0 bg-[var(--rf-outline-variant)]" />
            {extUtility.map((entry) => (
              <ExtensionToolButton key={entry.toolId} entry={entry} />
            ))}
          </>
        )}
      </div>

      <div class="mx-1 h-5 w-px shrink-0 bg-[var(--rf-outline-variant)]" />

      {/* Group 4: Dice, Macros, Camera & View */}
      <div class="flex shrink-0 items-center gap-0.5">
        {/* Quick Dice popover button */}
        <div ref={diceRef} class="relative">
          <button
            type="button"
            title="Dados rápidos (d4..d100)"
            aria-expanded={openMenu === "dice"}
            onClick={() => setOpenMenu((m) => (m === "dice" ? null : "dice"))}
            class={`flex h-9 w-9 items-center justify-center rounded-[var(--rf-r-pill)] transition-colors cursor-pointer ${
              openMenu === "dice"
                ? "bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                : "bg-[var(--rf-primary-container)]/75 text-[var(--rf-on-primary-container)] hover:bg-[var(--rf-primary-container)]"
            }`}
          >
            <LuDices className="h-4 w-4" aria-hidden="true" />
          </button>
          {openMenu === "dice" && (
            <div class="absolute bottom-12 right-0 z-50">
              <QuickDicePopover onClose={() => setOpenMenu(null)} />
            </div>
          )}
        </div>

        {/* MacroHotbar toggle */}
        <button
          type="button"
          title={`${macrosVisible ? "Ocultar" : "Mostrar"} barra de macros (M)`}
          aria-pressed={macrosVisible}
          onClick={() => toggleMacroHotbar(hasMacros)}
          class={`relative flex h-9 w-9 items-center justify-center rounded-[var(--rf-r-pill)] transition-colors cursor-pointer ${
            macrosVisible
              ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
              : "text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_8%,transparent)] hover:text-[var(--rf-on-surface)]"
          }`}
        >
          <LuTerminal className="h-4 w-4" aria-hidden="true" />
          {hasMacros && !macrosVisible && (
            <span class="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--rf-primary)]" />
          )}
        </button>

        {/* Direct: Center on my token / selection */}
        <button
          type="button"
          title="Centrar en mi token / selección (clics repetidos ciclan)"
          onClick={() => cycleCenterOnMyToken()}
          class="flex h-9 w-9 items-center justify-center rounded-[var(--rf-r-pill)] text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_8%,transparent)] hover:text-[var(--rf-on-surface)] cursor-pointer"
        >
          <LuCrosshair className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Compact 'Vista' popover (zoom -/%/+, fit, grid) */}
        <div ref={viewRef} class="relative">
          <button
            type="button"
            title="Controles de vista (zoom, encuadrar, cuadrícula)"
            aria-expanded={openMenu === "view"}
            onClick={() => setOpenMenu((m) => (m === "view" ? null : "view"))}
            class={`flex h-9 items-center gap-1 rounded-[var(--rf-r-pill)] px-2.5 text-[11px] font-bold transition-colors cursor-pointer ${
              openMenu === "view"
                ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                : "text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_8%,transparent)] hover:text-[var(--rf-on-surface)]"
            }`}
          >
            <LuSlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span class="hidden xl:inline font-mono tabular-nums">{zoomPct}%</span>
          </button>
          {openMenu === "view" && (
            <div class="absolute bottom-12 right-0 z-50">
              <ViewControlsPopover onClose={() => setOpenMenu(null)} />
            </div>
          )}
        </div>

        {/* Direct (GM): Player Preview toggle */}
        {rawIsGM && (
          <button
            type="button"
            title={
              previewing
                ? "Salir de Vista de jugador (Esc)"
                : "Vista de jugador (selecciona un token para ver solo su visión)"
            }
            aria-pressed={previewing}
            onClick={toggleGmPlayerPreview}
            class={`flex h-9 items-center gap-1.5 rounded-[var(--rf-r-pill)] transition-all cursor-pointer ${
              previewing
                ? "bg-[var(--rf-warning)] px-3 text-[11px] font-extrabold text-black shadow-md"
                : "w-9 justify-center text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_8%,transparent)] hover:text-[var(--rf-on-surface)]"
            }`}
          >
            <LuEye className="h-4 w-4 shrink-0" aria-hidden="true" />
            {previewing && <span>Vista PJ</span>}
          </button>
        )}
      </div>
    </div>
  );
}
