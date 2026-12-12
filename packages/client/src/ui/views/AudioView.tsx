import { useEffect, useState } from "preact/hooks";
import { currentUser } from "../../state/auth";
import { audioState, localAudioMuted, localAudioVolume } from "../../state/campaign";
import { audioControlRequest } from "../../net/socket";
import { deleteAsset, listAssets, uploadAudio, type AssetInfo } from "../../net/uploads";
import { addToast } from "../../state/toasts";

export function AudioView() {
  const isGM = currentUser.value?.role === "GM";
  const [assets, setAssets] = useState<AssetInfo[]>([]);
  const [customUrl, setCustomUrl] = useState("");
  const [customName, setCustomName] = useState("Ambiente");
  const [busy, setBusy] = useState(false);

  const refreshAssets = async () => {
    if (!isGM) return;
    try {
      setAssets(await listAssets());
    } catch {
      // ignore if unavailable
    }
  };

  useEffect(() => {
    void refreshAssets();
  }, [isGM]);

  const handleUploadAudio = async (e: Event) => {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      await uploadAudio(file);
      await refreshAssets();
      addToast({ text: `Audio subido: ${file.name}`, kind: "info" });
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al subir audio", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const ambient = audioState.value.ambient;
  const audioAssets = assets.filter((a) => a.kind === "audio");
  const imageAssets = assets.filter((a) => a.kind === "image");

  return (
    <div class="flex h-full flex-col gap-3 p-2.5 text-xs text-[#e7e9ee] overflow-y-auto">
      {/* Local Player Controls */}
      <section class="rounded border border-white/10 bg-black/25 p-2.5 space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-muted">Audio Local</span>
          <button
            type="button"
            onClick={() => {
              localAudioMuted.value = !localAudioMuted.value;
            }}
            class={`rounded px-2 py-0.5 text-[11px] font-medium ${
              localAudioMuted.value
                ? "bg-red-500/20 text-red-300 border border-red-500/30"
                : "bg-white/10 text-white border border-white/15"
            }`}
          >
            {localAudioMuted.value ? "Silenciado" : "Activo"}
          </button>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-muted text-[11px]">Volumen</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={localAudioVolume.value}
            onInput={(e) => {
              localAudioVolume.value = Number(e.currentTarget.value);
            }}
            class="flex-1 accent-accent"
          />
          <span class="w-8 text-right font-mono text-[10px] text-muted">
            {Math.round(localAudioVolume.value * 100)}%
          </span>
        </div>
        {ambient ? (
          <div class="rounded bg-white/5 px-2 py-1.5 text-[11px] flex items-center justify-between">
            <span class="truncate text-white">♫ {ambient.name}</span>
            {isGM && (
              <button
                type="button"
                onClick={() => audioControlRequest("stopAmbient")}
                class="rounded bg-red-500/20 px-2 py-0.5 text-[10px] text-red-300 hover:bg-red-500/30"
              >
                Detener
              </button>
            )}
          </div>
        ) : (
          <p class="text-[11px] text-muted">Sin música ambiental reproduciéndose.</p>
        )}
      </section>

      {isGM && (
        <>
          {/* GM Audio Upload & URL */}
          <section class="rounded border border-white/10 bg-black/25 p-2.5 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-semibold uppercase tracking-wider text-muted">Control GM (Audio)</span>
              <label class="cursor-pointer rounded bg-accent px-2 py-1 text-[11px] font-semibold text-white hover:opacity-90">
                {busy ? "Subiendo..." : "+ Subir Audio"}
                <input
                  type="file"
                  accept="audio/mpeg,audio/ogg,audio/wav,audio/webm,.mp3,.ogg,.wav,.webm"
                  class="hidden"
                  disabled={busy}
                  onChange={(e) => void handleUploadAudio(e)}
                />
              </label>
            </div>
            <div class="flex gap-1">
              <input
                type="text"
                value={customName}
                onInput={(e) => setCustomName(e.currentTarget.value)}
                placeholder="Nombre"
                class="w-24 rounded border border-white/10 bg-black/30 px-2 py-1 text-white"
              />
              <input
                type="text"
                value={customUrl}
                onInput={(e) => setCustomUrl(e.currentTarget.value)}
                placeholder="URL de audio (/uploads/...)"
                class="flex-1 rounded border border-white/10 bg-black/30 px-2 py-1 text-white"
              />
            </div>
            <div class="flex gap-1.5">
              <button
                type="button"
                disabled={!customUrl.trim()}
                onClick={() => audioControlRequest("playAmbient", { url: customUrl.trim(), name: customName })}
                class="flex-1 rounded border border-white/15 bg-white/5 py-1 text-[11px] hover:bg-white/10 disabled:opacity-40"
              >
                Reproducir Ambiente
              </button>
              <button
                type="button"
                disabled={!customUrl.trim()}
                onClick={() => audioControlRequest("playSfx", { url: customUrl.trim(), name: customName })}
                class="flex-1 rounded border border-white/15 bg-white/5 py-1 text-[11px] hover:bg-white/10 disabled:opacity-40"
              >
                Disparar SFX
              </button>
            </div>

            {audioAssets.length > 0 && (
              <div class="space-y-1 pt-1">
                {audioAssets.map((a) => (
                  <div
                    key={a.filename}
                    class="flex items-center justify-between gap-1 rounded border border-white/10 bg-black/20 px-2 py-1"
                  >
                    <span class="truncate text-[11px] text-white font-mono">{a.filename.slice(0, 12)}…</span>
                    <div class="flex items-center gap-1 text-[10px]">
                      <button
                        type="button"
                        onClick={() => audioControlRequest("playAmbient", { url: a.url, name: a.filename })}
                        class="rounded bg-accent/20 px-1.5 py-0.5 text-accent"
                      >
                        Loop
                      </button>
                      <button
                        type="button"
                        onClick={() => audioControlRequest("playSfx", { url: a.url, name: a.filename })}
                        class="rounded border border-white/10 px-1.5 py-0.5 text-white"
                      >
                        SFX
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteAsset(a.filename).then(refreshAssets)}
                        class="rounded border border-red-500/30 px-1.5 py-0.5 text-red-400"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* GM Image Asset Browser */}
          <section class="rounded border border-white/10 bg-black/25 p-2.5 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-semibold uppercase tracking-wider text-muted">
                Assets en Disco ({imageAssets.length})
              </span>
              <button
                type="button"
                onClick={() => void refreshAssets()}
                class="rounded border border-white/15 px-2 py-0.5 text-[10px] text-muted hover:text-white"
              >
                Refrescar
              </button>
            </div>
            <div class="grid grid-cols-3 gap-1.5 max-h-48 overflow-y-auto">
              {imageAssets.map((a) => (
                <div key={a.filename} class="group relative rounded border border-white/10 bg-black/40 p-1">
                  <img src={a.url} alt={a.filename} class="h-14 w-full object-cover rounded" />
                  <div class="mt-1 flex items-center justify-between gap-1 text-[9px]">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(a.url);
                        addToast({ text: "URL copiada", kind: "info" });
                      }}
                      class="truncate text-muted hover:text-white"
                      title={a.url}
                    >
                      Copiar
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteAsset(a.filename).then(refreshAssets)}
                      class="text-red-400 hover:text-red-300"
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
