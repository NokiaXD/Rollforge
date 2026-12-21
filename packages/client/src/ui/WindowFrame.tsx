import { type ComponentChildren } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { LuChevronDown, LuChevronUp, LuMaximize2, LuMinimize2, LuX } from "react-icons/lu";
import { clampPosition, computeResizeRect, type ResizeDir } from "./windowFrameUtils";

/**
 * Eight 8px grips on the frame edges/corners. Corners render last so they win
 * the overlap against the edges. 12px wide strips, 14px corner squares.
 */
const RESIZE_GRIPS: readonly { dir: ResizeDir; className: string; cursor: string }[] = [
  { dir: "n", className: "-top-1 left-2 right-2 h-2", cursor: "cursor-ns-resize" },
  { dir: "s", className: "-bottom-1 left-2 right-2 h-2", cursor: "cursor-ns-resize" },
  { dir: "w", className: "-left-1 top-2 bottom-2 w-2", cursor: "cursor-ew-resize" },
  { dir: "e", className: "-right-1 top-2 bottom-2 w-2", cursor: "cursor-ew-resize" },
  { dir: "ne", className: "-top-1 -right-1 h-3 w-3", cursor: "cursor-nesw-resize" },
  { dir: "nw", className: "-top-1 -left-1 h-3 w-3", cursor: "cursor-nwse-resize" },
  { dir: "se", className: "-bottom-1 -right-1 h-3 w-3", cursor: "cursor-nwse-resize" },
  { dir: "sw", className: "-bottom-1 -left-1 h-3 w-3", cursor: "cursor-nesw-resize" },
];

export interface WindowFrameProps {
  title: ComponentChildren;
  subtitle?: string;
  /** Rendered node, not a string: nerd-font panel icons are CSS classes. */
  icon?: ComponentChildren;
  children: ComponentChildren;
  onClose: () => void;
  backdrop?: "dark" | "none";
  initialX?: number;
  initialY?: number;
  initialWidth?: number;
  allowMaximize?: boolean;
  /** Collapses the window to just its header (floating panels). */
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  closeOnEscape?: boolean;
  /** The header is also a drag handle for this window's owner (floating panels). */
  onHeaderPointerDown?: (e: PointerEvent) => void;
  onFocus?: () => void;
  zIndex?: number;
}

export function WindowFrame({
  title,
  subtitle,
  icon,
  children,
  onClose,
  backdrop = "dark",
  initialX = 40,
  initialY = 60,
  initialWidth = 440,
  allowMaximize = true,
  collapsed = false,
  onToggleCollapse,
  closeOnEscape = true,
  onHeaderPointerDown,
  onFocus,
  zIndex,
}: WindowFrameProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  // Small screen detection via matchMedia
  const [isSmallScreen, setIsSmallScreen] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(max-width: 639px)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 639px)");
    const handler = (e: MediaQueryListEvent) => {
      setIsSmallScreen(e.matches);
    };
    if (mq.addEventListener) {
      mq.addEventListener("change", handler);
      return () => mq.removeEventListener("change", handler);
    } else {
      mq.addListener(handler);
      return () => mq.removeListener(handler);
    }
  }, []);

  const [maximized, setMaximized] = useState(false);
  const isMaximized = maximized || isSmallScreen;

  const [pos, setPos] = useState({ x: initialX, y: initialY });
  const prevPosRef = useRef({ x: initialX, y: initialY });
  const isDraggingRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });

  // Edge/corner resize. null = driven by content, as before.
  // ponytail: session-only; persisting it is 3 lines in layoutTransitions if wanted.
  const [customHeight, setCustomHeight] = useState<number | null>(null);
  const [customWidth, setCustomWidth] = useState<number | null>(null);
  const resizeRef = useRef<
    { dir: ResizeDir; x: number; y: number; w: number; h: number } | null
  >(null);

  const MIN_FRAME_HEIGHT = 160;
  const MIN_FRAME_WIDTH = 240;

  // Focus container on mount for immediate keyboard navigation
  useEffect(() => {
    frameRef.current?.focus();
  }, []);

  // Re-clamp position on window resize
  useEffect(() => {
    if (backdrop !== "none") return;
    const handleResize = () => {
      if (!frameRef.current) return;
      const rect = frameRef.current.getBoundingClientRect();
      const clamped = clampPosition(pos, {
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        windowWidth: rect.width || initialWidth,
        windowHeight: rect.height || 400,
        headerHeight: 40,
        minVisibleHorizontal: 60,
      });
      setPos(clamped);
    };

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [backdrop, pos, initialWidth]);

  const toggleMaximize = useCallback(() => {
    if (isMaximized) {
      setMaximized(false);
      // Restore previous position clamped
      const rect = frameRef.current?.getBoundingClientRect();
      const clamped = clampPosition(prevPosRef.current, {
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        windowWidth: rect?.width || initialWidth,
        windowHeight: rect?.height || 400,
        headerHeight: 40,
        minVisibleHorizontal: 60,
      });
      setPos(clamped);
    } else {
      prevPosRef.current = pos;
      setMaximized(true);
    }
  }, [isMaximized, pos, initialWidth]);

  // Pointer drag events on header
  const handlePointerDown = (e: PointerEvent) => {
    onFocus?.();
    if (backdrop !== "none" || isMaximized) return;

    // Do not initiate drag if clicking buttons or interactive elements in header
    const target = e.target as HTMLElement | null;
    if (target?.closest("button") || target?.closest("input") || target?.closest("select")) {
      return;
    }

    onHeaderPointerDown?.(e);

    isDraggingRef.current = true;
    dragOffsetRef.current = {
      x: e.clientX - pos.x,
      y: e.clientY - pos.y,
    };

    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture fails on certain platforms
    }
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!isDraggingRef.current || backdrop !== "none" || isMaximized) return;

    const rect = frameRef.current?.getBoundingClientRect();
    const rawX = e.clientX - dragOffsetRef.current.x;
    const rawY = e.clientY - dragOffsetRef.current.y;

    const clamped = clampPosition(
      { x: rawX, y: rawY },
      {
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        windowWidth: rect?.width || initialWidth,
        windowHeight: rect?.height || 400,
        headerHeight: 40,
        minVisibleHorizontal: 60,
      },
    );

    setPos(clamped);
  };

  const handlePointerUp = (e: PointerEvent) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  };

  const handleResizePointerDown = (e: PointerEvent, dir: ResizeDir) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect) return;
    resizeRef.current = { dir, x: rect.left, y: rect.top, w: rect.width, h: rect.height };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture fails
    }
  };

  const handleResizePointerMove = (e: PointerEvent) => {
    const st = resizeRef.current;
    if (!st) return;
    // n/w handles drag away from the bottom-right anchor, the rest toward it.
    const dx = st.dir.includes("w")
      ? e.clientX - st.x
      : e.clientX - (st.x + st.w);
    const dy = st.dir.includes("n")
      ? e.clientY - st.y
      : e.clientY - (st.y + st.h);
    const r = computeResizeRect(
      { x: st.x, y: st.y, w: st.w, h: st.h },
      { dx, dy },
      st.dir,
      {
        minWidth: MIN_FRAME_WIDTH,
        minHeight: MIN_FRAME_HEIGHT,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      },
    );
    if (r.x !== st.x || r.y !== st.y) setPos({ x: r.x, y: r.y });
    if (r.w !== st.w) setCustomWidth(r.w);
    if (r.h !== st.h) setCustomHeight(r.h);
  };

  const handleResizePointerUp = (e: PointerEvent) => {
    if (!resizeRef.current) return;
    resizeRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    // Stop all key events from leaking to global window listeners (such as ruler or app shortcuts)
    e.stopPropagation();
    if (closeOnEscape && e.key === "Escape") {
      onClose();
    }
  };

  // Dark modal mode (standard blocking dialog)
  if (backdrop === "dark") {
    return (
      <div
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        onPointerDown={onFocus}
      >
        <div
          ref={frameRef}
          tabIndex={-1}
          onKeyDown={handleKeyDown}
          class="rf-modal-surface flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden text-xs outline-none"
        >
          <div class="rf-stripe-top" />
          <header class="flex items-center justify-between px-5 pb-3 pt-4 select-none">
            <div class="flex items-center gap-2.5">
              {icon && <span class="text-base text-[var(--rf-primary)]">{icon}</span>}
              <div class="flex flex-col">
                {subtitle && (
                  <span class="text-[10px] font-bold uppercase tracking-wider text-[var(--rf-primary)]">
                    {subtitle}
                  </span>
                )}
                <h2 class="rf-display-title text-base font-bold text-[var(--rf-on-surface)]">{title}</h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              class="rf-icon-btn grid h-8 w-8 place-items-center cursor-pointer"
              title="Cerrar (Esc)"
            >
              <LuX className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>
          {children}
        </div>
      </div>
    );
  }

  // Floating window mode (backdrop: "none")
  const windowStyle = isMaximized
    ? {
        position: "fixed" as const,
        left: 0,
        top: 0,
        width: "100vw",
        height: "100dvh",
        zIndex: zIndex ?? 30,
      }
    : {
        position: "fixed" as const,
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${customWidth ?? initialWidth}px`,
        height: customHeight !== null ? `${customHeight}px` : undefined,
        zIndex: zIndex ?? 30,
      };

  return (
    <div
      class="pointer-events-none fixed inset-0 overflow-hidden"
      style={{ zIndex: zIndex ?? 30 }}
      role="dialog"
      aria-modal="false"
    >
      <div
        ref={frameRef}
        tabIndex={-1}
        onPointerDown={(e: PointerEvent) => {
          onFocus?.();
          const target = e.target as HTMLElement | null;
          const isInteractive =
            target &&
            (target.tagName === "INPUT" ||
              target.tagName === "TEXTAREA" ||
              target.tagName === "SELECT" ||
              target.tagName === "BUTTON" ||
              target.tagName === "A" ||
              target.isContentEditable);
          if (!isInteractive) {
            frameRef.current?.focus();
          }
        }}
        onKeyDown={handleKeyDown}
        style={windowStyle}
        class={`pointer-events-auto flex flex-col overflow-hidden bg-[var(--rf-surface-container)] text-[var(--rf-on-surface)] shadow-[var(--rf-elev-modal)] outline-none ${
          isMaximized
            ? "h-full w-full rounded-none border-0"
            : "max-h-[90dvh] max-w-[95vw] rounded-[var(--rf-r-xl)] ring-1 ring-[var(--rf-outline-variant)]"
        }`}
      >
        <div class="rf-stripe-top" />
        <header
          ref={headerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          class={`flex shrink-0 items-center justify-between bg-[var(--rf-surface-low)] px-4 py-3 select-none ${
            isMaximized ? "rounded-none" : "cursor-grab active:cursor-grabbing"
          }`}
          style={{ touchAction: "none" }}
        >
          <div class="flex items-center gap-2.5 pointer-events-none">
            {icon && <span class="text-base text-[var(--rf-primary)]">{icon}</span>}
            <div class="flex flex-col">
              {subtitle && (
                <span class="text-[9.5px] font-bold uppercase tracking-wider text-[var(--rf-primary)]">
                  {subtitle}
                </span>
              )}
              <span class="rf-display-title text-[15px] font-bold text-[var(--rf-on-surface)]">{title}</span>
            </div>
          </div>
          <div class="flex items-center gap-1">
            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer"
                title={collapsed ? "Expandir" : "Colapsar a la cabecera"}
              >
                {collapsed ? (
                  <LuChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <LuChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}
            {allowMaximize && !isSmallScreen && (
              <button
                type="button"
                onClick={toggleMaximize}
                class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer"
                title={isMaximized ? "Restaurar" : "Maximizar"}
              >
                {isMaximized ? (
                  <LuMinimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <LuMaximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer"
              title="Cerrar (Esc)"
            >
              <LuX className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>
        {!collapsed && (
          <div class="custom-scroll flex-1 overflow-y-auto">{children}</div>
        )}
        {!collapsed && !isMaximized && RESIZE_GRIPS.map(({ dir, className, cursor }) => (
          <div
            key={dir}
            onPointerDown={(e) => handleResizePointerDown(e, dir)}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerUp}
            onPointerCancel={handleResizePointerUp}
            onLostPointerCapture={handleResizePointerUp}
            class={`absolute z-20 ${className} ${cursor} select-none`}
            style={{ touchAction: "none" }}
          />
        ))}
      </div>
    </div>
  );
}
