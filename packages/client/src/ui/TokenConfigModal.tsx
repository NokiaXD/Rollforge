import { useEffect, useState } from "preact/hooks";
import type { TokenBar, TokenDisposition } from "@rollforge/protocol";
import { ActiveEffectsPanel } from "./ActiveEffectsPanel";
import { LuEye, LuEyeOff, LuPlus, LuTrash2 } from "react-icons/lu";
import { closeTokenConfigModal, tokenConfigModalTarget } from "../state/ui";
import { currentUser } from "../state/auth";
import { actorTypes, documents } from "../state/documents";
import { cellSize, tokens, viewedScene } from "../state/scene";
import { tokenConditions } from "../state/conditions";
import { sendIntent, updateTokenRequest } from "../net/socket";
import { ImagePicker } from "./ImagePicker";
import { WindowFrame } from "./WindowFrame";

type DraftBar =
  | { kind: "manual"; value: number; max: number }
  | { kind: "linked"; attribute: string; maxAttribute: string };

const SIZE_PRESETS = [
  { label: "1×1", w: 1, h: 1 },
  { label: "2×2", w: 2, h: 2 },
  { label: "3×3", w: 3, h: 3 },
  { label: "4×4", w: 4, h: 4 },
] as const;

export function TokenConfigModal() {
  const target = tokenConfigModalTarget.value;
  const token = target ? tokens.value.get(target.tokenId) ?? null : null;
  const isGM = currentUser.value?.role === "GM";
  const scene = viewedScene.value;
  const cell = cellSize.value;
  const cellLength = scene?.system.cellLength ?? 5;
  const units = scene?.system.units ?? "ft";
  const pxPerUnit = cellLength > 0 ? cell / cellLength : cell / 5;

  const [name, setName] = useState("");
  const [img, setImg] = useState<string | null>(null);
  const [w, setW] = useState(1);
  const [h, setH] = useState(1);
  const [actorId, setActorId] = useState("");
  const [hidden, setHidden] = useState(false);
  const [locked, setLocked] = useState(false);
  const [flipX, setFlipX] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [elevation, setElevation] = useState(0);
  const [disposition, setDisposition] = useState<TokenDisposition>("neutral");
  const [auraEnabled, setAuraEnabled] = useState(false);
  const [auraRadius, setAuraRadius] = useState(10);
  const [auraColor, setAuraColor] = useState("#38bdf8");
  const [visionEnabled, setVisionEnabled] = useState(false);
  const [visionRangeUnits, setVisionRangeUnits] = useState(60);
  const [visionDimUnits, setVisionDimUnits] = useState(0);
  const [conditions, setConditions] = useState<string[]>([]);
  const [bars, setBars] = useState<DraftBar[]>([]);

  useEffect(() => {
    if (!target || !token) return;
    setName(token.name ?? "");
    setImg(token.img ?? null);
    setW(token.w);
    setH(token.h);
    setActorId(token.actorId ?? "");
    setHidden(Boolean(token.hidden));
    setLocked(Boolean(token.locked));
    setFlipX(Boolean(token.flipX));
    setRotation(token.rotation ?? 0);
    setElevation(token.elevation ?? 0);
    setDisposition(token.disposition ?? "neutral");
    setAuraEnabled(Boolean(token.aura && token.aura.radius > 0));
    setAuraRadius(token.aura?.radius ?? 10);
    setAuraColor(token.aura?.color ?? "#38bdf8");
    setVisionEnabled(Boolean(token.vision?.enabled));
    setVisionRangeUnits(
      token.vision ? Math.round((token.vision.range / pxPerUnit) * 10) / 10 : 60,
    );
    setVisionDimUnits(
      token.vision?.dimRange ? Math.round((token.vision.dimRange / pxPerUnit) * 10) / 10 : 0,
    );
    setConditions([...(token.conditions ?? [])]);
    setBars(
      (token.bars ?? []).map((b): DraftBar => {
        if ("value" in b) {
          return { kind: "manual", value: b.value, max: b.max };
        }
        return { kind: "linked", attribute: b.attribute, maxAttribute: b.maxAttribute ?? "" };
      }),
    );
  }, [target?.tokenId]);

  if (!target || !token) return null;

  const validActorTypes = new Set(actorTypes());
  const availableActors = [...documents.value.values()]
    .filter((d) => validActorTypes.has(d.type))
    .sort((a, b) => a.name.localeCompare(b.name));

  const linkedMode = actorId.length > 0;

  const handleActorChange = (nextActorId: string) => {
    setActorId(nextActorId);
    const hasActor = nextActorId.length > 0;
    // Reset incompatible bar shapes when switching between linked and unlinked
    setBars((prev) =>
      prev.filter((b) => (hasActor ? b.kind === "linked" : b.kind === "manual")),
    );
    if (hasActor && !name.trim()) {
      const doc = documents.value.get(nextActorId);
      if (doc) setName(doc.name);
    }
  };

  const addBar = () => {
    if (bars.length >= 4) return;
    setBars((prev) => [
      ...prev,
      linkedMode
        ? { kind: "linked", attribute: "system.hp", maxAttribute: "" }
        : { kind: "manual", value: 10, max: 10 },
    ]);
  };

  const removeBar = (index: number) => {
    setBars((prev) => prev.filter((_, i) => i !== index));
  };

  const updateBar = (index: number, next: DraftBar) => {
    setBars((prev) => prev.map((b, i) => (i === index ? next : b)));
  };

  const toggleCondition = (condId: string) => {
    setConditions((prev) =>
      prev.includes(condId) ? prev.filter((c) => c !== condId) : [...prev, condId],
    );
  };

  const handleSave = (e: Event) => {
    e.preventDefault();

    const prevActorId = token.actorId ?? "";
    const actorChanged = actorId !== prevActorId;

    if (actorChanged) {
      sendIntent({
        type: "LinkToken",
        sceneId: token.sceneId,
        tokenId: token.id,
        ...(actorId ? { actorId } : {}),
      });
    }

    const cleanBars: TokenBar[] = [];
    for (const b of bars) {
      if (linkedMode && b.kind === "linked") {
        const attr = b.attribute.trim();
        if (!attr) continue;
        const maxAttr = b.maxAttribute.trim();
        cleanBars.push({
          attribute: attr,
          ...(maxAttr ? { maxAttribute: maxAttr } : {}),
        });
      } else if (!linkedMode && b.kind === "manual") {
        if (!Number.isFinite(b.value) || !Number.isFinite(b.max) || b.max < 0) continue;
        cleanBars.push({ value: b.value, max: b.max });
      }
    }

    const clampedW = Math.max(0.5, Math.min(20, Number.isFinite(w) ? w : 1));
    const clampedH = Math.max(0.5, Math.min(20, Number.isFinite(h) ? h : 1));

    const patch: Parameters<typeof updateTokenRequest>[2] = {
      name: name.trim() ? name.trim() : null,
      img: img && img.trim() ? img.trim() : null,
      w: clampedW,
      h: clampedH,
      bars: cleanBars.length > 0 ? cleanBars : null,
      conditions,
      rotation: Number.isFinite(rotation) ? ((rotation % 360) + 360) % 360 : 0,
      elevation: Number.isFinite(elevation) ? elevation : 0,
      disposition,
      flipX,
      aura: auraEnabled && auraRadius > 0 ? { radius: auraRadius, color: auraColor, alpha: 0.22 } : null,
    };

    if (isGM) {
      patch.hidden = hidden;
      patch.locked = locked;
      patch.vision = visionEnabled
        ? {
            enabled: true,
            range: Math.max(0, (Number.isFinite(visionRangeUnits) ? visionRangeUnits : 0) * pxPerUnit),
            ...(visionDimUnits > 0 ? { dimRange: visionDimUnits * pxPerUnit } : {}),
          }
        : null;
    }

    updateTokenRequest(token.sceneId, token.id, patch);
    closeTokenConfigModal();
  };

  return (
    <WindowFrame
      title={`Configurar token: ${token.name ?? token.id}`}
      subtitle={`${token.w}×${token.h}`}
      backdrop="dark"
      initialWidth={460}
      closeOnEscape={true}
      onClose={closeTokenConfigModal}
    >
      <form
        onSubmit={handleSave}
        class="custom-scroll max-h-[75vh] space-y-4 overflow-y-auto p-4 text-xs"
      >
        {/* Identidad */}
        <section class="space-y-2.5">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-muted">Identidad</h3>
          <div class="space-y-1">
            <label class="block text-[11px] text-white/80">Nombre</label>
            <input
              type="text"
              maxLength={100}
              value={name}
              onInput={(e) => setName(e.currentTarget.value)}
              placeholder={token.id}
              class="w-full rounded border border-white/15 bg-[#12161b] px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
            />
          </div>

          <div class="space-y-1.5">
            <label class="block text-[11px] text-white/80">Imagen</label>
            <ImagePicker value={img} onChange={(next) => setImg(next)} label="Token" />
            <input
              type="text"
              maxLength={500}
              value={img ?? ""}
              onInput={(e) => setImg(e.currentTarget.value.trim() ? e.currentTarget.value : null)}
              placeholder="O pega una URL de imagen (/api/uploads/... o https://...)"
              class="w-full rounded border border-white/10 bg-[#12161b] px-2.5 py-1 text-[11px] text-white/90 outline-none focus:border-accent"
            />
          </div>

          <div class="space-y-1">
            <label class="block text-[11px] text-white/80">Actor vinculado</label>
            <select
              value={actorId}
              onChange={(e) => handleActorChange(e.currentTarget.value)}
              class="w-full rounded border border-white/15 bg-[#12161b] px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
            >
              <option value="">— Sin vincular —</option>
              {availableActors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.type})
                </option>
              ))}
            </select>
          </div>
        </section>

        {/* Tamaño */}
        <section class="space-y-2 border-t border-white/10 pt-3">
          <div class="flex items-center justify-between">
            <h3 class="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Tamaño (celdas)
            </h3>
            <div class="flex gap-1">
              {SIZE_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setW(p.w);
                    setH(p.h);
                  }}
                  class={`rounded border px-1.5 py-0.5 text-[10px] transition ${
                    w === p.w && h === p.h
                      ? "border-accent bg-accent/20 text-white"
                      : "border-white/10 bg-black/20 text-muted hover:text-white"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <label class="space-y-1">
              <span class="block text-[10px] text-muted">Ancho (w)</span>
              <input
                type="number"
                min={0.5}
                max={20}
                step={0.5}
                value={w}
                onInput={(e) => setW(Number(e.currentTarget.value))}
                class="w-full rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
              />
            </label>
            <label class="space-y-1">
              <span class="block text-[10px] text-muted">Alto (h)</span>
              <input
                type="number"
                min={0.5}
                max={20}
                step={0.5}
                value={h}
                onInput={(e) => setH(Number(e.currentTarget.value))}
                class="w-full rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
              />
            </label>
          </div>
        </section>

        {/* Barras */}
        <section class="space-y-2 border-t border-white/10 pt-3">
          <div class="flex items-center justify-between">
            <h3 class="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Barras ({bars.length}/4)
            </h3>
            <button
              type="button"
              disabled={bars.length >= 4}
              onClick={addBar}
              class="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] text-white hover:bg-white/10 disabled:opacity-40"
            >
              <LuPlus className="h-3 w-3" aria-hidden="true" /> Añadir barra
            </button>
          </div>
          {bars.length === 0 ? (
            <p class="text-[11px] text-muted/80">
              {linkedMode
                ? "Sin barras. Añade una ruta como system.hp o system.derivedStats.hp."
                : "Sin barras. Añade una barra manual (ej. vida actual / máxima)."}
            </p>
          ) : (
            <div class="space-y-1.5">
              {bars.map((b, idx) => (
                <div
                  key={idx}
                  class="flex items-center gap-2 rounded border border-white/10 bg-black/20 p-2"
                >
                  <span class="w-4 shrink-0 text-center font-mono text-[10px] text-muted">
                    #{idx + 1}
                  </span>
                  {b.kind === "manual" ? (
                    <>
                      <input
                        type="number"
                        value={b.value}
                        onInput={(e) =>
                          updateBar(idx, { ...b, value: Number(e.currentTarget.value) })
                        }
                        aria-label={`Valor barra ${idx + 1}`}
                        class="w-20 rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
                      />
                      <span class="text-muted">/</span>
                      <input
                        type="number"
                        min={0}
                        value={b.max}
                        onInput={(e) =>
                          updateBar(idx, { ...b, max: Number(e.currentTarget.value) })
                        }
                        aria-label={`Máximo barra ${idx + 1}`}
                        class="w-20 rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
                      />
                    </>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={b.attribute}
                        placeholder="system.hp"
                        onInput={(e) =>
                          updateBar(idx, { ...b, attribute: e.currentTarget.value })
                        }
                        class="min-w-0 flex-1 rounded border border-white/15 bg-[#12161b] px-2 py-1 text-[11px] text-white"
                      />
                      <input
                        type="text"
                        value={b.maxAttribute}
                        placeholder="max (opcional)"
                        onInput={(e) =>
                          updateBar(idx, { ...b, maxAttribute: e.currentTarget.value })
                        }
                        class="w-28 rounded border border-white/15 bg-[#12161b] px-2 py-1 text-[11px] text-white"
                      />
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => removeBar(idx)}
                    title="Quitar barra"
                    class="ml-auto rounded p-1 text-muted hover:bg-red-500/20 hover:text-red-300"
                  >
                    <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Visibilidad y visión (solo GM) */}
        {isGM && (
          <section class="space-y-2.5 border-t border-white/10 pt-3">
            <h3 class="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Visibilidad y visión
            </h3>
            <label class="flex cursor-pointer items-center justify-between rounded border border-white/10 bg-black/20 px-3 py-2">
              <span class="inline-flex items-center gap-2 text-white">
                {hidden ? (
                  <LuEyeOff className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                ) : (
                  <LuEye className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                )}
                Ocultar a jugadores
              </span>
              <input
                type="checkbox"
                checked={hidden}
                onChange={(e) => setHidden(e.currentTarget.checked)}
                class="accent-[var(--color-accent)]"
              />
            </label>

            <div class="space-y-2 rounded border border-white/10 bg-black/20 p-3">
              <label class="flex cursor-pointer items-center justify-between">
                <span class="text-white">Activar visión dinámica</span>
                <input
                  type="checkbox"
                  checked={visionEnabled}
                  onChange={(e) => setVisionEnabled(e.currentTarget.checked)}
                  class="accent-[var(--color-accent)]"
                />
              </label>
              {visionEnabled && (
                <div class="grid grid-cols-2 gap-2 pt-1">
                  <label class="space-y-1">
                    <span class="block text-[10px] text-muted">Rango ({units})</span>
                    <input
                      type="number"
                      min={0}
                      step={cellLength}
                      value={visionRangeUnits}
                      onInput={(e) => setVisionRangeUnits(Number(e.currentTarget.value))}
                      class="w-full rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
                    />
                  </label>
                  <label class="space-y-1">
                    <span class="block text-[10px] text-muted">Penumbra ({units})</span>
                    <input
                      type="number"
                      min={0}
                      step={cellLength}
                      value={visionDimUnits}
                      onInput={(e) => setVisionDimUnits(Number(e.currentTarget.value))}
                      class="w-full rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
                    />
                  </label>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Tokens v2: Posición, Disposición, Aura */}
        <section class="space-y-2 border-t border-white/10 pt-3">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Apariencia y Aura
          </h3>
          <div class="grid grid-cols-3 gap-2">
            <label class="space-y-1">
              <span class="block text-[10px] text-muted">Rotación (°)</span>
              <input
                type="number"
                step={15}
                value={rotation}
                onInput={(e) => setRotation(Number(e.currentTarget.value))}
                class="w-full rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
              />
            </label>
            <label class="space-y-1">
              <span class="block text-[10px] text-muted">Elevación ({units})</span>
              <input
                type="number"
                step={cellLength}
                value={elevation}
                onInput={(e) => setElevation(Number(e.currentTarget.value))}
                class="w-full rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
              />
            </label>
            <label class="space-y-1">
              <span class="block text-[10px] text-muted">Disposición</span>
              <select
                value={disposition}
                onChange={(e) => setDisposition(e.currentTarget.value as TokenDisposition)}
                class="w-full rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
              >
                <option value="friendly">Aliado</option>
                <option value="neutral">Neutral</option>
                <option value="hostile">Hostil</option>
                <option value="secret">Secreto</option>
              </select>
            </label>
          </div>
          <div class="flex flex-wrap items-center gap-3 text-[11px]">
            <label class="inline-flex items-center gap-1.5 text-white/90">
              <input
                type="checkbox"
                checked={flipX}
                onChange={(e) => setFlipX(e.currentTarget.checked)}
              />
              Espejar horizontal
            </label>
            {isGM && (
              <label class="inline-flex items-center gap-1.5 text-white/90">
                <input
                  type="checkbox"
                  checked={locked}
                  onChange={(e) => setLocked(e.currentTarget.checked)}
                />
                Bloquear movimiento (jugadores)
              </label>
            )}
            <label class="inline-flex items-center gap-1.5 text-white/90">
              <input
                type="checkbox"
                checked={auraEnabled}
                onChange={(e) => setAuraEnabled(e.currentTarget.checked)}
              />
              Aura
            </label>
          </div>
          {auraEnabled && (
            <div class="grid grid-cols-2 gap-2">
              <label class="space-y-1">
                <span class="block text-[10px] text-muted">Radio aura ({units})</span>
                <input
                  type="number"
                  min={0}
                  step={cellLength}
                  value={auraRadius}
                  onInput={(e) => setAuraRadius(Number(e.currentTarget.value))}
                  class="w-full rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
                />
              </label>
              <label class="space-y-1">
                <span class="block text-[10px] text-muted">Color aura</span>
                <input
                  type="color"
                  value={auraColor}
                  onInput={(e) => setAuraColor(e.currentTarget.value)}
                  class="h-7 w-full cursor-pointer rounded border border-white/15 bg-[#12161b]"
                />
              </label>
            </div>
          )}
        </section>

        {/* Efectos Activos del actor vinculado o token */}
        <section class="border-t border-white/10 pt-3">
          <ActiveEffectsPanel parentId={actorId || token.id} />
        </section>

        {/* Condiciones */}
        <section class="space-y-2 border-t border-white/10 pt-3">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Condiciones
          </h3>
          <div class="flex flex-wrap gap-1.5">
            {tokenConditions.value.map((cond) => {
              const active = conditions.includes(cond.id);
              const hex = `#${cond.color.toString(16).padStart(6, "0")}`;
              return (
                <button
                  key={cond.id}
                  type="button"
                  onClick={() => toggleCondition(cond.id)}
                  class={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition ${
                    active
                      ? "border-white/50 bg-white/15 text-white"
                      : "border-white/10 bg-black/20 text-muted hover:text-white"
                  }`}
                >
                  <span
                    class="h-2 w-2 rounded-full"
                    style={{ backgroundColor: hex }}
                  />
                  {cond.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Acciones */}
        <div class="flex justify-end gap-2 border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={closeTokenConfigModal}
            class="rounded border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/80 hover:bg-white/10"
          >
            Cancelar
          </button>
          <button
            type="submit"
            class="rounded bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            Guardar
          </button>
        </div>
      </form>
    </WindowFrame>
  );
}
