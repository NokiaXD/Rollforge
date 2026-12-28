import { FaVolumeHigh, FaVolumeXmark } from "react-icons/fa6";
import { currentUser } from "../../state/auth";
import { audioState, localAudioMuted, localAudioVolume } from "../../state/campaign";
import { audioControlRequest } from "../../net/socket";

export function AudioSettingsTab() {
  const isGM = currentUser.value?.role === "GM";
  const ambient = audioState.value.ambient;
  const muted = localAudioMuted.value;
  const volume = localAudioVolume.value;
  const pct = Math.round(volume * 100);

  return (
    <div class="space-y-6">
      <section class="space-y-3">
        <div>
          <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
            Salida de audio local
          </h3>
          <p class="mt-0.5 text-[11px] text-[var(--rf-on-surface-variant)]">
            Controla el volumen maestro de la música ambiental y los efectos de sonido en este navegador. Tu preferencia se guarda automáticamente.
          </p>
        </div>

        <div class="space-y-4 rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)] p-5">
          <div class="flex items-center justify-between gap-4">
            <div class="flex items-center gap-3">
              <span
                class={`grid h-9 w-9 place-items-center rounded-[var(--rf-r-pill)] ${
                  muted
                    ? "bg-[var(--rf-error-container)] text-[var(--rf-on-error-container)]"
                    : "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                }`}
              >
                {muted ? (
                  <FaVolumeXmark className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <FaVolumeHigh className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
              <div>
                <div class="text-xs font-bold text-[var(--rf-on-surface)]">
                  Silenciar audio del mundo
                </div>
                <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
                  {muted ? "Todo el audio ambiental y SFX está silenciado." : "Reproducción de audio activa."}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={muted}
              onClick={() => {
                localAudioMuted.value = !localAudioMuted.value;
              }}
              class={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-[var(--rf-r-pill)] transition-colors cursor-pointer ${
                muted
                  ? "bg-[var(--rf-error)]"
                  : "bg-[var(--rf-surface-lowest)] ring-1 ring-[var(--rf-outline)]"
              }`}
            >
              <span
                class={`inline-block h-4 w-4 rounded-full transition-transform ${
                  muted
                    ? "translate-x-6 bg-[var(--rf-on-error)]"
                    : "translate-x-1 bg-[var(--rf-on-surface-variant)]"
                }`}
              />
            </button>
          </div>

          <div class="space-y-2 border-t border-[var(--rf-outline-variant)] pt-4">
            <div class="flex items-center justify-between text-xs">
              <span class="font-semibold text-[var(--rf-on-surface)]">Volumen maestro</span>
              <span class="font-mono font-bold text-[var(--rf-primary)]">
                {muted ? "Silenciado" : `${pct}%`}
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={volume}
              onInput={(e) => {
                const next = Number((e.currentTarget as HTMLInputElement).value);
                localAudioVolume.value = next;
                if (next > 0 && localAudioMuted.value) {
                  localAudioMuted.value = false;
                }
              }}
              class="w-full accent-[var(--rf-primary)] cursor-pointer"
            />
            <div class="flex flex-wrap gap-1.5 pt-1">
              {[0.25, 0.5, 0.75, 1].map((preset) => {
                const active = !muted && Math.abs(volume - preset) < 0.02;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      localAudioMuted.value = false;
                      localAudioVolume.value = preset;
                    }}
                    class={`rounded-[var(--rf-r-pill)] px-3 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                      active
                        ? "bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                        : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
                    }`}
                  >
                    {Math.round(preset * 100)}%
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section class="space-y-2.5">
        <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
          Ambiente actual en escena
        </h3>
        <div class="flex items-center justify-between gap-3 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-high)] p-4">
          {ambient && ambient.playing ? (
            <>
              <div class="min-w-0 space-y-0.5">
                <div class="truncate text-xs font-bold text-[var(--rf-on-surface)]">
                  ♫ {ambient.name}
                </div>
                <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
                  Reproduciendo en bucle para los jugadores conectados
                </p>
              </div>
              {isGM && (
                <button
                  type="button"
                  onClick={() => audioControlRequest("stopAmbient")}
                  class="shrink-0 rounded-[var(--rf-r-pill)] bg-[var(--rf-error-container)] px-3.5 py-1.5 text-xs font-bold text-[var(--rf-on-error-container)] hover:brightness-105 cursor-pointer"
                >
                  Detener
                </button>
              )}
            </>
          ) : (
            <p class="text-xs text-[var(--rf-on-surface-variant)]">
              No hay ninguna pista ambiental reproduciéndose en este momento.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
