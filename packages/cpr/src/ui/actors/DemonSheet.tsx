import type { Document } from "@rollforge/protocol";
import { getApi, h, useCallback, useEffect, useState } from "../../host";
import type { CprDemonSystem } from "../../shared/datamodels";

export function DemonSheet({ documentId }: { documentId: string }) {
  const api = getApi();
  const [actor, setActor] = useState<Document<CprDemonSystem> | null>(() =>
    api.documents.get<Document<CprDemonSystem>>(documentId),
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setActor(api.documents.get<Document<CprDemonSystem>>(documentId));
    return api.documents.subscribe<Document<CprDemonSystem>>(documentId, (doc) => {
      setActor(doc);
    });
  }, [api, documentId]);

  const updateSystem = useCallback(
    async (nextSystem: CprDemonSystem & Record<string, unknown>) => {
      if (!actor) return;
      try {
        setError(null);
        await api.documents.update(actor.id, { system: nextSystem });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update Demon");
      }
    },
    [api, actor],
  );

  if (!actor) {
    return (
      <div class="cpr-root cpr-sheet" style={{ padding: "1rem" }}>
        Loading Demon...
      </div>
    );
  }

  const sys = actor.system as CprDemonSystem & { img?: string };
  const ImagePicker = api.ui.imagePicker;

  return (
    <div class="cpr-root cpr-sheet">
      {error ? (
        <div style={{ background: "#7f1d1d", color: "#fff", padding: "4px 8px", fontSize: "12px" }}>
          {error}
        </div>
      ) : null}

      <div class="demon-sheet">
        <div class="demon-image">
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

        <div class="demon-name text-hero">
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

        <div class="demon-stats-title text-semi">
          <div class="demon-stats-title-rez">REZ</div>
          <div class="demon-stats-title-interface">Interface</div>
          <div class="demon-stats-title-netactions">NET Actions</div>
          <div class="demon-stats-title-combatNumber">Combat Number</div>
        </div>

        <div class="demon-stats text-normal">
          <div class="min-of-max-container">
            <input
              class="text-center text-normal"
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
            <div class="of text-normal text-semi">of</div>
            <input
              class="text-center"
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

          <div class="demon-stats-interface text-normal">
            <input
              type="number"
              value={Number(sys.stats.interface ?? 0)}
              onChange={(e) =>
                void updateSystem({
                  ...sys,
                  stats: {
                    ...sys.stats,
                    interface: Number((e.currentTarget as HTMLInputElement).value) || 0,
                  },
                })
              }
            />
          </div>

          <div class="demon-stats-actions text-normal">
            <input
              type="number"
              value={Number(sys.stats.actions ?? 0)}
              onChange={(e) =>
                void updateSystem({
                  ...sys,
                  stats: {
                    ...sys.stats,
                    actions: Number((e.currentTarget as HTMLInputElement).value) || 0,
                  },
                })
              }
            />
          </div>

          <div class="demon-stats-combatNumber text-normal">
            <input
              type="number"
              value={Number(sys.stats.combatNumber ?? 0)}
              onChange={(e) =>
                void updateSystem({
                  ...sys,
                  stats: {
                    ...sys.stats,
                    combatNumber:
                      Number((e.currentTarget as HTMLInputElement).value) || 0,
                  },
                })
              }
            />
          </div>
        </div>

        <div class="demon-notes">
          <div class="demon-edit-section">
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
