import { useEffect, useMemo, useState } from "preact/hooks";
import type { ClientExtensionAPI, ClientSettingField } from "@rollforge/extension-api";
import { currentUser } from "../../state/auth";
import { addToast } from "../../state/toasts";
import { worldSettingsRevision } from "../../extensions/worldSettingsCache";

export interface DeclarativeSettingsFieldsProps {
  extensionId: string;
  fields: readonly ClientSettingField[];
  api: ClientExtensionAPI;
}

export function DeclarativeSettingsFields({
  extensionId,
  fields,
  api,
}: DeclarativeSettingsFieldsProps) {
  const isGM = currentUser.value?.role === "GM";
  const worldRev = worldSettingsRevision.value;
  const [userValues, setUserValues] = useState<Record<string, unknown>>({});
  const [worldValues, setWorldValues] = useState<Record<string, unknown>>({});
  const [loaded, setLoaded] = useState(false);

  const hasUserFields = useMemo(
    () => fields.some((f) => (f.scope ?? "user") === "user"),
    [fields],
  );
  const hasWorldFields = useMemo(
    () => fields.some((f) => f.scope === "world"),
    [fields],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [u, w] = await Promise.all([
          hasUserFields && api.storage ? api.storage.getAll() : Promise.resolve({}),
          hasWorldFields && api.worldSettings ? api.worldSettings.getAll() : Promise.resolve({}),
        ]);
        if (cancelled) return;
        setUserValues(u);
        setWorldValues(w);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [extensionId, api, hasUserFields, hasWorldFields, worldRev]);

  const visibleFields = useMemo(
    () => fields.filter((f) => !(f.gmOnly && !isGM)),
    [fields, isGM],
  );

  const groups = useMemo(() => {
    const map = new Map<string, ClientSettingField[]>();
    for (const field of visibleFields) {
      const key = field.group ?? "";
      const bucket = map.get(key);
      if (bucket) {
        bucket.push(field);
      } else {
        map.set(key, [field]);
      }
    }
    return [...map.entries()];
  }, [visibleFields]);

  const readFieldValue = (field: ClientSettingField): unknown => {
    const source = field.scope === "world" ? worldValues : userValues;
    const raw = source[field.key];
    return raw !== undefined ? raw : field.defaultValue;
  };

  const updateFieldValue = async (field: ClientSettingField, nextValue: unknown) => {
    const scope = field.scope ?? "user";
    if (scope === "world") {
      if (!isGM) return;
      setWorldValues((prev) => ({ ...prev, [field.key]: nextValue }));
      try {
        await api.worldSettings?.set(field.key, nextValue);
      } catch (err) {
        addToast({
          text: err instanceof Error ? err.message : `No se pudo guardar "${field.label}"`,
          kind: "error",
        });
        return;
      }
    } else {
      setUserValues((prev) => ({ ...prev, [field.key]: nextValue }));
      try {
        await api.storage?.set(field.key, nextValue);
      } catch (err) {
        addToast({
          text: err instanceof Error ? err.message : `No se pudo guardar "${field.label}"`,
          kind: "error",
        });
        return;
      }
    }
    const cb = field.onChange as ((val: unknown, extApi: ClientExtensionAPI) => void) | undefined;
    cb?.(nextValue, api);
  };

  if (visibleFields.length === 0) return null;

  return (
    <div class="space-y-5">
      {groups.map(([groupTitle, groupFields]) => (
        <section key={groupTitle || "__default"} class="space-y-2.5">
          {groupTitle && (
            <h3 class="text-[11px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
              {groupTitle}
            </h3>
          )}
          <div class="space-y-2.5">
            {groupFields.map((field) => {
              const scope = field.scope ?? "user";
              const readOnly = !loaded || (scope === "world" && !isGM);
              const val = readFieldValue(field);

              return (
                <div
                  key={field.key}
                  class="rounded-[var(--rf-r-md)] bg-[var(--rf-surface-high)] p-4 transition-colors"
                >
                  <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div class="min-w-0 flex-1 space-y-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="text-xs font-bold text-[var(--rf-on-surface)]">
                          {field.label}
                        </span>
                        {scope === "world" && (
                          <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-[var(--rf-on-secondary-container)]">
                            {isGM ? "Mundo" : "Mundo · Solo GM"}
                          </span>
                        )}
                      </div>
                      {field.description && (
                        <p class="text-[11px] leading-relaxed text-[var(--rf-on-surface-variant)]">
                          {field.description}
                        </p>
                      )}
                    </div>

                    <div class="shrink-0 sm:min-w-[180px] flex items-center justify-end">
                      {field.type === "boolean" && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(val)}
                          disabled={readOnly}
                          onClick={() => void updateFieldValue(field, !Boolean(val))}
                          class={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-[var(--rf-r-pill)] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            Boolean(val)
                              ? "bg-[var(--rf-primary)]"
                              : "bg-[var(--rf-surface-lowest)] ring-1 ring-[var(--rf-outline)]"
                          }`}
                        >
                          <span
                            class={`inline-block h-4 w-4 rounded-full transition-transform ${
                              Boolean(val)
                                ? "translate-x-6 bg-[var(--rf-on-primary)]"
                                : "translate-x-1 bg-[var(--rf-on-surface-variant)]"
                            }`}
                          />
                        </button>
                      )}

                      {field.type === "select" && (
                        <select
                          value={String(val ?? field.defaultValue)}
                          disabled={readOnly}
                          onChange={(e) =>
                            void updateFieldValue(
                              field,
                              (e.currentTarget as HTMLSelectElement).value,
                            )
                          }
                          class="custom-select w-full sm:w-52 rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] px-3 py-1.5 text-xs font-semibold outline-none focus:border-[var(--rf-primary)]"
                        >
                          {field.options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      )}

                      {field.type === "range" && (
                        <div class="flex w-full sm:w-56 items-center gap-2.5">
                          <input
                            type="range"
                            min={field.min}
                            max={field.max}
                            step={field.step ?? 1}
                            value={Number(val ?? field.defaultValue)}
                            disabled={readOnly}
                            onInput={(e) =>
                              void updateFieldValue(
                                field,
                                Number((e.currentTarget as HTMLInputElement).value),
                              )
                            }
                            class="flex-1 accent-[var(--rf-primary)] cursor-pointer disabled:opacity-45"
                          />
                          <span class="min-w-[46px] text-right font-mono text-[11px] font-semibold text-[var(--rf-on-surface)]">
                            {Number(val ?? field.defaultValue)}
                            {field.unit ?? ""}
                          </span>
                        </div>
                      )}

                      {field.type === "number" && (
                        <input
                          type="number"
                          value={Number(val ?? field.defaultValue)}
                          {...(field.min !== undefined ? { min: field.min } : {})}
                          {...(field.max !== undefined ? { max: field.max } : {})}
                          {...(field.step !== undefined ? { step: field.step } : {})}
                          disabled={readOnly}
                          onChange={(e) => {
                            const parsed = Number((e.currentTarget as HTMLInputElement).value);
                            if (Number.isFinite(parsed)) {
                              void updateFieldValue(field, parsed);
                            }
                          }}
                          class="w-full sm:w-36 rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-3 py-1.5 text-right font-mono text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)] disabled:opacity-45"
                        />
                      )}

                      {field.type === "text" && (
                        <input
                          type="text"
                          value={String(val ?? field.defaultValue)}
                          {...(field.placeholder !== undefined
                            ? { placeholder: field.placeholder }
                            : {})}
                          disabled={readOnly}
                          onChange={(e) =>
                            void updateFieldValue(
                              field,
                              (e.currentTarget as HTMLInputElement).value,
                            )
                          }
                          class="w-full sm:w-56 rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-3 py-1.5 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)] disabled:opacity-45"
                        />
                      )}

                      {field.type === "color" && (
                        <label class="inline-flex items-center gap-2 rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-2.5 py-1">
                          <input
                            type="color"
                            value={String(val ?? field.defaultValue)}
                            disabled={readOnly}
                            onInput={(e) =>
                              void updateFieldValue(
                                field,
                                (e.currentTarget as HTMLInputElement).value,
                              )
                            }
                            class="h-6 w-8 cursor-pointer border-0 bg-transparent p-0 disabled:cursor-not-allowed"
                          />
                          <span class="font-mono text-[11px] text-[var(--rf-on-surface-variant)]">
                            {String(val ?? field.defaultValue)}
                          </span>
                        </label>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
