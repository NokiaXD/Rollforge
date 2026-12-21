import { LuCheck } from "react-icons/lu";
import { activeThemeId, allThemes, setActiveTheme } from "../extensions/clientThemes";

export interface ThemePickerProps {
  compact?: boolean;
  onSelect?: (themeId: string) => void;
}

export function ThemePicker({ compact = false, onSelect }: ThemePickerProps) {
  const themes = allThemes.value;
  const activeId = activeThemeId.value;

  return (
    <div class={compact ? "flex flex-col gap-1.5" : "grid grid-cols-1 gap-2 sm:grid-cols-2"}>
      {themes.map(({ extensionId, theme }) => {
        const isActive = theme.id === activeId;
        const previewBg = theme.preview?.bg ?? (theme.colorScheme === "light" ? "#eef2f9" : "#151921");
        const previewPrimary = theme.preview?.primary ?? "#b0c6ff";
        const previewSecondary = theme.preview?.secondary ?? previewPrimary;

        return (
          <button
            key={theme.id}
            type="button"
            onClick={() => {
              setActiveTheme(theme.id, true);
              onSelect?.(theme.id);
            }}
            class={`group flex w-full items-center gap-3 rounded-[var(--rf-r-md)] p-2.5 text-left transition-all cursor-pointer ${
              isActive
                ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)] ring-1 ring-[var(--rf-primary)]/40"
                : "bg-[var(--rf-surface-high)] text-[var(--rf-on-surface)] hover:bg-[var(--rf-surface-highest)]"
            }`}
          >
            <span
              class="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--rf-r-sm)] shadow-inner"
              style={{
                background: previewBg,
                boxShadow: "inset 0 0 0 1px rgba(128,128,128,0.22)",
              }}
            >
              <span
                class="h-4 w-4 rounded-full"
                style={{
                  background: `linear-gradient(135deg, ${previewPrimary} 55%, ${previewSecondary} 100%)`,
                }}
              />
            </span>

            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-1.5">
                <span class="truncate text-xs font-bold">{theme.label}</span>
                {extensionId !== "core" && (
                  <span
                    class={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
                      isActive
                        ? "bg-[var(--rf-on-primary-container)]/15 text-[var(--rf-on-primary-container)]"
                        : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)]"
                    }`}
                  >
                    {extensionId}
                  </span>
                )}
              </span>
              {theme.description && (
                <span
                  class={`block truncate text-[10.5px] ${
                    isActive
                      ? "text-[var(--rf-on-primary-container)]/75"
                      : "text-[var(--rf-on-surface-variant)]"
                  }`}
                >
                  {theme.description}
                </span>
              )}
            </span>

            {isActive && <LuCheck className="h-4 w-4 shrink-0" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
