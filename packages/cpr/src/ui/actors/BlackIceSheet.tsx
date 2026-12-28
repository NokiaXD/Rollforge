import type { Document } from "@rollforge/protocol";
import { getApi, h, useCallback, useEffect, useState } from "../../host";
import type { CprBlackIceSystem } from "../../shared/datamodels";

export function BlackIceSheet({ documentId }: { documentId: string }) {
  const api = getApi();
  const [actor, setActor] = useState<Document<CprBlackIceSystem> | null>(() =>
    api.documents.get<Document<CprBlackIceSystem>>(documentId),
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setActor(api.documents.get<Document<CprBlackIceSystem>>(documentId));
    return api.documents.subscribe<Document<CprBlackIceSystem>>(documentId, (doc) => {
      setActor(doc);
    });
  }, [api, documentId]);

  const updateSystem = useCallback(
    async (nextSystem: CprBlackIceSystem & Record<string, unknown>) => {
      if (!actor) return;
      try {
        setError(null);
        await api.documents.update(actor.id, { system: nextSystem });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update Black ICE");
      }
    },
    [api, actor],
  );

  if (!actor) {
    return (
      <div class="cpr-root cpr-sheet" style={{ padding: "1rem" }}>
        Loading Black ICE...
      </div>
    );
  }

  const sys = actor.system as CprBlackIceSystem & { img?: string; damage?: string };
  const ImagePicker = api.ui.imagePicker;
  const statKeys = ["per", "spd", "atk", "def"] as const;

  return (
    <div class="cpr-root cpr-sheet">
      {error ? (
        <div style={{ background: "#7f1d1d", color: "#fff", padding: "4px 8px", fontSize: "12px" }}>
          {error}
        </div>
      ) : null}

      <div class="blackice-sheet">
        <div class="blackice-image">
          <ImagePicker
            value={actor.img ?? ""}
            compact
            onChange={(url: string) =>
              void api.documents.update(actor.id, { img: url }).catch((err) => {
                setError(err instanceof Error ? err.message : "Failed to update portrait");
              })
            }
          />
        </div>

        <div class="blackice-info">
          <div class="blackice-info-name text-hero text-large">
            <input
              type="text"
              value={actor.name}
              onChange={(e) => {
                const trimmed = (e.currentTarget as HTMLInputElement).value.trim();
                if (trimmed && trimmed !== actor.name) {
                  void api.documents.update(actor.id, { name: trimmed });
                }
              }}
            />
          </div>

          <div class="blackice-info-class">
            <div class="blackice-info-class-title text-padding-right-small text-semi">
              Class:
            </div>
            <div class="blackice-info-class-value">
              <select
                value={sys.class}
                onChange={(e) =>
                  void updateSystem({
                    ...sys,
                    class: (e.currentTarget as HTMLSelectElement).value as
                      | "antipersonnel"
                      | "antiprogram",
                  })
                }
              >
                <option value="antipersonnel">Anti-Personnel</option>
                <option value="antiprogram">Anti-Program</option>
              </select>
            </div>
          </div>

          <div class="blackice-info-price">
            <div class="blackice-info-price-title text-semi">Cost:</div>
            <div class="blackice-info-price-value">
              <input
                type="number"
                value={Number(sys.cost ?? 0)}
                onChange={(e) =>
                  void updateSystem({
                    ...sys,
                    cost: Number((e.currentTarget as HTMLInputElement).value) || 0,
                  })
                }
              />
            </div>
          </div>
        </div>

        <div class="blackice-actions text-center text-semi">
          <div class="blackice-actions-title">Actions</div>
          <div class="blackice-actions-value text-normal">
            <span title="Combat & Damage rolls coming in Fase 5">
              <i class="fas fa-shield-halved" />
            </span>
          </div>
        </div>

        <div class="blackice-stats text-normal">
          <div class="blackice-stats-rez">
            <div class="blackice-stats-rez-title text-center text-semi">REZ</div>
            <div class="blackice-stats-rez-value">
              <div class="blackice-stats-rez-value-min">
                <input
                  type="number"
                  value={Number(sys.stats.rez.value ?? 0)}
                  onChange={(e) =>
                    void updateSystem({
                      ...sys,
                      stats: {
                        ...sys.stats,
                        rez: {
                          ...sys.stats.rez,
                          value: Number((e.currentTarget as HTMLInputElement).value) || 0,
                        },
                      },
                    })
                  }
                />
              </div>
              <div class="blackice-stats-rez-value-divider">/</div>
              <div class="blackice-stats-rez-value-min">
                <input
                  type="number"
                  value={Number(sys.stats.rez.max ?? 0)}
                  onChange={(e) =>
                    void updateSystem({
                      ...sys,
                      stats: {
                        ...sys.stats,
                        rez: {
                          ...sys.stats.rez,
                          max: Number((e.currentTarget as HTMLInputElement).value) || 0,
                        },
                      },
                    })
                  }
                />
              </div>
            </div>
          </div>

          {statKeys.map((k) => (
            <div key={k} class={`blackice-stats-${k}`}>
              <div class={`blackice-stats-${k}-title text-center text-semi`}>
                {k.toUpperCase()}
              </div>
              <div class={`blackice-stats-${k}-value`}>
                <input
                  type="number"
                  value={Number(sys.stats[k] ?? 0)}
                  onChange={(e) =>
                    void updateSystem({
                      ...sys,
                      stats: {
                        ...sys.stats,
                        [k]: Number((e.currentTarget as HTMLInputElement).value) || 0,
                      },
                    })
                  }
                />
              </div>
            </div>
          ))}

          <div class="blackice-stats-dmg">
            <div class="blackice-stats-dmg-title text-center text-semi">DMG</div>
            <div class="blackice-stats-dmg-value">
              <input
                type="text"
                value={sys.damage ?? (sys.class === "antipersonnel" ? "3d6" : "2d6")}
                onChange={(e) =>
                  void updateSystem({
                    ...sys,
                    damage: (e.currentTarget as HTMLInputElement).value,
                  })
                }
              />
            </div>
          </div>
        </div>

        <div class="blackice-notes">
          <div class="blackice-notes-title text-semi">Notes</div>
          <div class="blackice-notes-value">
            <textarea
              style={{ width: "100%", minHeight: "6rem", resize: "vertical" }}
              value={sys.notes ?? ""}
              onChange={(e) =>
                void updateSystem({
                  ...sys,
                  notes: (e.currentTarget as HTMLTextAreaElement).value,
                })
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
