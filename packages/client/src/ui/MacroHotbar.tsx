import { useEffect, useState } from "preact/hooks";
import { roleHasPermission, type Macro } from "@rollforge/protocol";
import { LuX } from "react-icons/lu";
import { fetchDocuments, listDocumentsByType, documents } from "../state/documents";
import { currentUser } from "../state/auth";
import { macroHotbarPreference, toggleMacroHotbar } from "../state/canvasToolbar";
import { currentSceneId, tokens, viewedScene } from "../state/scene";
import { httpDeleteDocument, httpPatchDocument, httpPostDocument } from "../extensions/documentTransport";
import { sendChatMessage } from "../net/socket";
import { addToast } from "../state/toasts";
import { worldPermissions } from "../state/permissions";
import { isEditableTarget } from "../extensions/clientKeybindings";

const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] as const;

export function MacroHotbar() {
  const userId = currentUser.value?.username;
  const [editingSlot, setEditingSlot] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [kind, setKind] = useState<"chat" | "script">("chat");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetchDocuments("Macro").catch(() => {});
  }, []);

  const macros = listDocumentsByType<Macro>("Macro");
  const bySlot = new Map<number, Macro>();
  for (const m of macros) {
    const slot = m.system?.slot;
    if (typeof slot === "number") bySlot.set(slot, m);
  }

  const runSlot = (slot: number) => {
    const m = bySlot.get(slot);
    if (!m || !m.system?.command?.trim()) return;
    const code = m.system.command.trim();
    if (m.system.kind === "script") {
      const role = currentUser.value?.role;
      if (!roleHasPermission(role, "useScriptMacros", worldPermissions.value)) {
        addToast({ text: "Tu rol no tiene permiso para ejecutar macros de script.", kind: "error" });
        return;
      }
      try {
        const helperApi = {
          chat: { send: (msg: string) => sendChatMessage(msg) },
          documents: {
            get: (id: string) => documents.value.get(id) ?? null,
            list: () => [...documents.value.values()],
          },
          scene: {
            id: currentSceneId.value,
            current: viewedScene.value,
            tokens: [...tokens.value.values()],
          },
          toast: (text: string, kind: "info" | "error" = "info") => addToast({ text, kind }),
        };
        const fn = new Function("api", "scene", "tokens", "sendChat", code) as (
          api: typeof helperApi,
          scene: unknown,
          toks: unknown,
          sendChat: (msg: string) => void,
        ) => unknown;
        void Promise.resolve(fn(helperApi, viewedScene.value, [...tokens.value.values()], (msg) => sendChatMessage(msg))).catch(
          (err: unknown) => {
            addToast({
              text: `Error en macro "${m.name}": ${err instanceof Error ? err.message : String(err)}`,
              kind: "error",
            });
          },
        );
      } catch (err) {
        addToast({
          text: `Error en macro "${m.name}": ${err instanceof Error ? err.message : String(err)}`,
          kind: "error",
        });
      }
      return;
    }
    sendChatMessage(code);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isEditableTarget(e.target)) return;
      if (!/^[0-9]$/.test(e.key)) return;
      const slot = Number(e.key);
      if (bySlot.has(slot)) {
        e.preventDefault();
        runSlot(slot);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [macros]);

  const openEditor = (slot: number) => {
    const existing = bySlot.get(slot);
    setEditingSlot(slot);
    setName(existing?.name ?? `Macro ${slot}`);
    setCommand(existing?.system?.command ?? "/roll 1d20");
    setKind(existing?.system?.kind ?? "chat");
  };

  const save = async () => {
    if (editingSlot === null || !command.trim()) return;
    setBusy(true);
    try {
      const existing = bySlot.get(editingSlot);
      if (existing) {
        await httpPatchDocument(existing.id, {
          name: name.trim() || `Macro ${editingSlot}`,
          system: { command: command.trim(), kind, slot: editingSlot },
        });
      } else {
        await httpPostDocument({
          id: `macro-${crypto.randomUUID().slice(0, 8)}`,
          type: "Macro",
          name: name.trim() || `Macro ${editingSlot}`,
          system: { command: command.trim(), kind, slot: editingSlot },
          ownership: userId ? { [userId]: "OWNER", default: "NONE" } : { default: "OWNER" },
        });
      }
      setEditingSlot(null);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al guardar macro", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const clearSlot = async () => {
    if (editingSlot === null) return;
    const existing = bySlot.get(editingSlot);
    if (!existing) {
      setEditingSlot(null);
      return;
    }
    try {
      await httpDeleteDocument(existing.id);
      setEditingSlot(null);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al borrar macro", kind: "error" });
    }
  };

  const visible = macroHotbarPreference.value ?? bySlot.size > 0;
  if (!visible) return null;

  return (
    <div class="rf-island pointer-events-auto relative flex max-w-[calc(100vw-24px)] items-center gap-1 rounded-[var(--rf-r-pill)] px-2 py-1">
      {SLOTS.map((slot) => {
        const m = bySlot.get(slot);
        return (
          <button
            key={slot}
            type="button"
            onClick={() => (m ? runSlot(slot) : openEditor(slot))}
            onContextMenu={(e) => {
              e.preventDefault();
              openEditor(slot);
            }}
            title={m ? `${m.name}: ${m.system.command} (clic derecho para editar)` : `Slot ${slot} (vacío)`}
            class={`relative flex h-8 w-9 flex-col items-center justify-center rounded-[var(--rf-r-sm)] text-[10px] transition-all cursor-pointer ${
              m
                ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)] font-bold hover:brightness-110"
                : "bg-[color-mix(in_srgb,var(--rf-on-surface)_5%,transparent)] text-[var(--rf-on-surface-variant)] hover:bg-[var(--rf-surface-highest)] hover:text-[var(--rf-on-surface)]"
            }`}
          >
            <span class="absolute left-1 top-0.5 text-[7.5px] font-mono opacity-60">{slot}</span>
            <span class="truncate max-w-[30px] px-0.5 font-semibold">{m ? m.name : "+"}</span>
          </button>
        );
      })}
      <button
        type="button"
        title="Ocultar barra de macros (M)"
        onClick={() => toggleMacroHotbar(bySlot.size > 0)}
        class="ml-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-[var(--rf-r-pill)] text-[var(--rf-on-surface-variant)] hover:bg-[var(--rf-surface-highest)] hover:text-[var(--rf-on-surface)] cursor-pointer"
      >
        <LuX className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {editingSlot !== null && (
        <div class="rf-island-strong absolute bottom-12 left-1/2 -translate-x-1/2 w-72 rounded-[var(--rf-r-lg)] p-3.5 text-xs space-y-2.5">
          <div class="rf-display-title font-bold text-[var(--rf-on-surface)]">Macro — Slot {editingSlot}</div>
          <div class="flex gap-1.5">
            <button
              type="button"
              onClick={() => setKind("chat")}
              class={`flex-1 rounded-[var(--rf-r-pill)] px-2 py-1.5 text-[10.5px] font-bold cursor-pointer ${
                kind === "chat"
                  ? "bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                  : "bg-[var(--rf-surface-high)] text-[var(--rf-on-surface-variant)]"
              }`}
            >
              Chat / Comando
            </button>
            <button
              type="button"
              onClick={() => setKind("script")}
              class={`flex-1 rounded-[var(--rf-r-pill)] px-2 py-1.5 text-[10.5px] font-bold cursor-pointer ${
                kind === "script"
                  ? "bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                  : "bg-[var(--rf-surface-high)] text-[var(--rf-on-surface-variant)]"
              }`}
            >
              Script (JS)
            </button>
          </div>
          <input
            type="text"
            value={name}
            onInput={(e) => setName(e.currentTarget.value)}
            placeholder="Nombre corto"
            class="w-full rounded border border-white/10 bg-black/30 px-2 py-1 text-white"
          />
          {kind === "script" ? (
            <textarea
              rows={4}
              value={command}
              onInput={(e) => setCommand(e.currentTarget.value)}
              placeholder={'api.chat.send("/roll 1d20");\napi.toast("Listo");'}
              class="w-full rounded border border-white/10 bg-black/30 px-2 py-1 font-mono text-[11px] text-white"
            />
          ) : (
            <input
              type="text"
              value={command}
              onInput={(e) => setCommand(e.currentTarget.value)}
              placeholder="/roll 1d20+5"
              class="w-full rounded border border-white/10 bg-black/30 px-2 py-1 font-mono text-white"
            />
          )}
          <div class="flex items-center justify-between gap-1.5">
            {bySlot.has(editingSlot) ? (
              <button
                type="button"
                onClick={() => void clearSlot()}
                class="rounded border border-red-500/30 px-2 py-1 text-red-400 hover:bg-red-500/10"
              >
                Borrar
              </button>
            ) : (
              <span />
            )}
            <div class="flex gap-1.5">
              <button
                type="button"
                onClick={() => setEditingSlot(null)}
                class="rounded border border-white/15 px-2 py-1"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save()}
                class="rounded bg-accent px-2.5 py-1 font-semibold text-white"
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
