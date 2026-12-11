import { useEffect, useState } from "preact/hooks";
import type { OwnershipLevel } from "@rollforge/protocol";
import { ownershipModalTarget, closeOwnershipModal } from "../state/ui";
import { users as usersSignal } from "../state/auth";
import { listUsers } from "../net/auth";
import { documents, patchDocument } from "../state/documents";
import { tokens } from "../state/scene";
import { updateTokenRequest } from "../net/socket";
import { WindowFrame } from "./WindowFrame";

const LEVELS: readonly { value: OwnershipLevel; label: string }[] = [
  { value: "NONE", label: "Ninguno (NONE)" },
  { value: "LIMITED", label: "Limitado (LIMITED)" },
  { value: "OBSERVER", label: "Observador (OBSERVER)" },
  { value: "OWNER", label: "Propietario (OWNER)" },
];

type OwnershipMap = Record<string, OwnershipLevel> & { default?: OwnershipLevel };

export function OwnershipModal() {
  const target = ownershipModalTarget.value;
  const [draft, setDraft] = useState<OwnershipMap>({});
  const [saving, setSaving] = useState(false);

  const doc = target?.kind === "document" ? documents.value.get(target.documentId) ?? null : null;
  const token = target?.kind === "token" ? tokens.value.get(target.tokenId) ?? null : null;

  useEffect(() => {
    if (!target) return;
    void listUsers();
    if (target.kind === "document" && doc) {
      setDraft({ ...doc.ownership });
    } else if (target.kind === "token" && token) {
      setDraft({ ...token.ownership });
    }
  }, [target?.kind, target?.kind === "document" ? target.documentId : target?.tokenId]);

  if (!target) return null;

  const title =
    target.kind === "document"
      ? `Permisos: ${doc?.name ?? target.documentId}`
      : `Permisos Token: ${token?.name ?? target.tokenId}`;

  const setLevel = (key: string, value: OwnershipLevel | "__INHERIT__") => {
    setDraft((prev) => {
      const next = { ...prev };
      if (value === "__INHERIT__") {
        delete next[key];
      } else {
        next[key] = value;
      }
      return next;
    });
  };

  const handleSave = async (e: Event) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (target.kind === "document") {
        await patchDocument(target.documentId, { patch: { ownership: draft } });
      } else {
        updateTokenRequest(target.sceneId, target.tokenId, { ownership: draft });
      }
      closeOwnershipModal();
    } finally {
      setSaving(false);
    }
  };

  const playerUsers = usersSignal.value.filter((u) => u.role !== "GM");

  return (
    <WindowFrame
      title={title}
      subtitle="Ownership"
      backdrop="dark"
      initialWidth={400}
      closeOnEscape={true}
      onClose={closeOwnershipModal}
    >
      <form onSubmit={(e) => void handleSave(e)} class="space-y-3 p-4 text-xs">
        <div class="flex items-center justify-between gap-3 rounded border border-white/10 bg-black/20 px-3 py-2">
          <span class="font-medium text-white">Por defecto (todos los jugadores)</span>
          <select
            value={draft.default ?? "__INHERIT__"}
            onChange={(e) =>
              setLevel("default", e.currentTarget.value as OwnershipLevel | "__INHERIT__")
            }
            class="rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
          >
            <option value="__INHERIT__">Heredar / NONE</option>
            {LEVELS.map((lvl) => (
              <option key={lvl.value} value={lvl.value}>
                {lvl.label}
              </option>
            ))}
          </select>
        </div>

        {playerUsers.length === 0 ? (
          <p class="text-[11px] text-muted">No hay jugadores registrados aún.</p>
        ) : (
          <div class="space-y-1.5">
            {playerUsers.map((u) => (
              <div
                key={u.id}
                class="flex items-center justify-between gap-3 rounded border border-white/5 bg-black/15 px-3 py-1.5"
              >
                <span class="truncate text-white">{u.username}</span>
                <select
                  value={draft[u.id] ?? "__INHERIT__"}
                  onChange={(e) =>
                    setLevel(u.id, e.currentTarget.value as OwnershipLevel | "__INHERIT__")
                  }
                  class="rounded border border-white/15 bg-[#12161b] px-2 py-1 text-xs text-white"
                >
                  <option value="__INHERIT__">Por defecto</option>
                  {LEVELS.map((lvl) => (
                    <option key={lvl.value} value={lvl.value}>
                      {lvl.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}

        <div class="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={closeOwnershipModal}
            class="rounded border border-white/15 px-3 py-1.5 text-xs text-muted hover:text-white"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            class="rounded bg-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {saving ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </form>
    </WindowFrame>
  );
}
