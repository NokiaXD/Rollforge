//  Served RAW at /api/extension-sources/:id.js, so this file can only use
//  what the host hands it: no relative imports (an `import "./pack.js"` would
//  404), which is why PACK_TYPE and IMPORT_TYPE are repeated here instead of
//  shared with src/pack.js. One comment, one duplication — not a module system.
//
//  No `import "preact"` either: index.html's import map resolves it to the
//  unversioned optimizer url while the app imports the same dep as `?v=<hash>`,
//  so the extension would get a second preact whose hooks never render (every
//  useState throws "__H of undefined"). api.ui.preact is the host's preact.
//
//  No createBoundInput either: @rollforge/extension-api/client/binding is not
//  in the import map, and extending the map for a demo field is not worth it.

const PACK_TYPE = "compendium-actor";
const IMPORT_TYPE = "compendium-monster";

//  Assigned by activate() below. They are only read while a component renders,
//  which cannot happen before the panel is registered.
let h, useRef, useState;

function NumberField(props) {
  const { api, documentId, path, value } = props;
  const [status, setStatus] = useState("");
  const timer = useRef(null);

  const onInput = (e) => {
    const parsed = Number(e.currentTarget.value);
    setStatus("guardando…");
    clearTimeout(timer.current);
    // Same 350ms debounce as the core BoundInput; a number input fires on
    // every keystroke and each one would otherwise be a server write.
    timer.current = setTimeout(async () => {
      try {
        await api.documents.update(documentId, { [path]: Number.isFinite(parsed) ? parsed : 0 });
        setStatus("guardado");
      } catch (err) {
        setStatus(err && err.reason ? err.reason : "network-error");
      }
    }, 350);
  };

  return h(
    "label",
    { class: "flex items-center justify-between gap-2 text-[11px]" },
    h("span", { class: "text-muted" }, props.label),
    h("input", {
      type: "number",
      value: value ?? 0,
      onInput,
      class: "w-20 rounded border border-white/10 bg-black/30 px-1 py-0.5 text-right",
    }),
    status ? h("span", { class: "text-[10px] text-muted" }, status) : null,
  );
}

/**
 * Sheet for an IMPORTED monster (IMPORT_TYPE). Its existence is the proof
 * that an import produced ordinary, editable campaign state: the wrapper
 * type is read-only over HTTP, so if the import had kept the pack's type
 * these inputs would come back 403 forbidden.
 */
export function MonsterSheet({ documentId, api }) {
  const doc = api.documents.get(documentId);
  if (!doc) return h("p", { class: "text-muted text-xs" }, "Cargando…");
  const system = doc.system ?? {};
  const blocked = doc.migrationStatus === "blocked";

  return h(
    "div",
    { class: "space-y-2" },
    h("h2", { class: "text-sm font-semibold" }, doc.name),
    h("p", { class: "text-[10px] font-mono text-muted" }, `${doc.type} · v${doc.schemaVersion}`),
    blocked
      ? h(
          "p",
          { class: "rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-200" },
          "Migración bloqueada: esta entrada no pudo migrarse a la versión actual. " +
            "El GM puede revisarla con /migrations review.",
        )
      : null,
    h(NumberField, { api, documentId, path: "system.ac", value: system.ac, label: "CA" }),
    h(NumberField, {
      api,
      documentId,
      path: "system.hp.current",
      value: system.hp && system.hp.current,
      label: "PV",
    }),
    Array.isArray(system.traits)
      ? h(
          "p",
          { class: "text-[11px] text-muted" },
          `Rasgos: ${system.traits.join(", ")}`,
        )
      : null,
  );
}

export default function activate(api) {
  ({ h, useRef, useState } = api.ui.preact);
  api.ui.registerSheet({
    documentType: IMPORT_TYPE,
    component: (props) => h(MonsterSheet, { ...props, api }),
    default: true,
  });
}
