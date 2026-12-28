const KEYBOARD_SHORTCUTS: ReadonlyArray<{ action: string; keys: string }> = [
  { action: "Búsqueda global de documentos", keys: "Ctrl + K" },
  { action: "Alternar barra lateral izquierda", keys: "Ctrl + B" },
  { action: "Alternar barra lateral derecha (Chat)", keys: "Ctrl + Alt + B" },
  { action: "Mover cámara por el mapa (Pan)", keys: "Clic derecho / Arrastrar" },
  { action: "Zoom del mapa", keys: "Rueda / Pellizcar" },
  { action: "Regla de medición en cuadrícula", keys: "R / Shift + R" },
  { action: "Apuntar / alternar objetivo sobre un token", keys: "T / Shift + T" },
  { action: "Limpiar todos los objetivos apuntados", keys: "Alt + T" },
  { action: "Cerrar ventana activa o ajustes", keys: "Esc" },
];

const CHAT_COMMANDS: ReadonlyArray<{ command: string; description: string }> = [
  { command: "/roll 1d20+5", description: "Tirada estándar con modificador" },
  { command: "/roll 4d6kh3", description: "Tirar 4d6 y conservar los 3 dados más altos" },
  { command: "/roll 2d20kl1", description: "Tirar con desventaja (conservar el menor)" },
  { command: "/w [usuario] [mensaje]", description: "Enviar susurro privado a un jugador o GM" },
  { command: "/table [nombre]", description: "Realizar tirada en una tabla aleatoria" },
];

export function ShortcutsSettingsTab() {
  return (
    <div class="space-y-6">
      <section class="space-y-2.5">
        <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
          Atajos de teclado y mapa
        </h3>
        <div class="divide-y divide-[var(--rf-outline-variant)] overflow-hidden rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)]">
          {KEYBOARD_SHORTCUTS.map((item) => (
            <div
              key={item.action}
              class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
            >
              <span class="text-[var(--rf-on-surface)]">{item.action}</span>
              <kbd class="rounded-[var(--rf-r-xs)] bg-[var(--rf-surface-low)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--rf-on-surface-variant)] ring-1 ring-[var(--rf-outline-variant)]">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </section>

      <section class="space-y-2.5">
        <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
          Comandos de chat y dados
        </h3>
        <div class="divide-y divide-[var(--rf-outline-variant)] overflow-hidden rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)]">
          {CHAT_COMMANDS.map((item) => (
            <div
              key={item.command}
              class="flex flex-col gap-1 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <code class="font-mono text-[11.5px] font-bold text-[var(--rf-primary)]">
                {item.command}
              </code>
              <span class="text-[11.5px] text-[var(--rf-on-surface-variant)]">
                {item.description}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
