import type { Document } from "@rollforge/protocol";
import { getApi, h, useCallback, useEffect, useMemo, useState } from "../../host";
import {
  type CprActorCommonSystem,
  type CprItemType,
  createDefaultItemSystem,
} from "../../shared/datamodels";
import { applyDerivedToActorSystem, computeDerivedActorData } from "../../shared/derived";
import { createActorDropZone } from "../common/actorDrop";

const STAT_KEYS = [
  "int",
  "ref",
  "dex",
  "tech",
  "cool",
  "will",
  "luck",
  "move",
  "body",
  "emp",
] as const;

export function MookSheet({ documentId }: { documentId: string }) {
  const api = getApi();
  const [actor, setActor] = useState<Document<CprActorCommonSystem> | null>(() =>
    api.documents.get<Document<CprActorCommonSystem>>(documentId),
  );
  const [children, setChildren] = useState<readonly Document[]>(() =>
    api.documents.listChildren(documentId),
  );
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const refreshChildren = useCallback(async () => {
    try {
      const list = await api.documents.fetchChildren(documentId);
      setChildren(list);
    } catch {
      setChildren(api.documents.listChildren(documentId));
    }
  }, [api, documentId]);

  useEffect(() => {
    setActor(api.documents.get<Document<CprActorCommonSystem>>(documentId));
    const unsub = api.documents.subscribe<Document<CprActorCommonSystem>>(
      documentId,
      (doc) => {
        setActor(doc);
      },
    );
    void refreshChildren();
    return unsub;
  }, [api, documentId, refreshChildren]);

  const derived = useMemo(() => {
    if (!actor) return null;
    return computeDerivedActorData(actor, children);
  }, [actor, children]);

  const updateSystem = useCallback(
    async (nextSystem: CprActorCommonSystem) => {
      if (!actor) return;
      try {
        setError(null);
        const computed = computeDerivedActorData({ ...actor, system: nextSystem }, children);
        const synced = applyDerivedToActorSystem(nextSystem, computed);
        await api.documents.update(actor.id, { system: synced });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to update mook");
      }
    },
    [api, actor, children],
  );

  const addItem = useCallback(
    async (type: CprItemType, name: string) => {
      if (!actor) return;
      if (type === "cpr-critical-injury") return;
      try {
        setError(null);
        const id = `cpr-${type.replace(/^cpr-/, "")}-${Date.now().toString(36)}`;
        const sys = createDefaultItemSystem(type) as unknown as Record<string, unknown>;
        if (
          type === "cpr-weapon" ||
          type === "cpr-armor" ||
          type === "cpr-cyberdeck" ||
          type === "cpr-gear" ||
          type === "cpr-clothing"
        ) {
          sys.equipped = "equipped";
        }
        if (api.rpc) {
          await api.rpc.call("cpr:addItem", {
            actorId: actor.id,
            id,
            type,
            name,
            system: sys,
          });
        } else {
          await api.documents.create({
            id,
            type,
            name,
            parentId: actor.id,
            system: sys,
          });
        }
        await refreshChildren();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to add item");
      }
    },
    [api, actor, refreshChildren],
  );

  const deleteItem = useCallback(
    async (itemId: string) => {
      if (!actor) return;
      try {
        setError(null);
        if (api.rpc) {
          await api.rpc.call("cpr:deleteItem", { actorId: actor.id, itemId });
        } else {
          await api.documents.delete(itemId);
        }
        await refreshChildren();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to delete item");
      }
    },
    [api, actor, refreshChildren],
  );

  if (!actor || !derived) {
    return (
      <div class="cpr-root cpr-sheet" style={{ padding: "1rem" }}>
        Loading mook...
      </div>
    );
  }

  const sys = actor.system;
  const ImagePicker = api.ui.imagePicker;
  const weapons = children.filter((c) => c.type === "cpr-weapon");
  const armors = children.filter((c) => c.type === "cpr-armor");
  const skills = children.filter((c) => c.type === "cpr-skill");
  const crits = children.filter((c) => c.type === "cpr-critical-injury");
  const gearItems = children.filter(
    (c) =>
      c.type !== "cpr-weapon" &&
      c.type !== "cpr-armor" &&
      c.type !== "cpr-skill" &&
      c.type !== "cpr-critical-injury" &&
      c.type !== "cpr-role",
  );

  const dropZone = useMemo(
    () =>
      createActorDropZone(
        api,
        documentId,
        async () => {
          await refreshChildren();
          const fresh = api.documents.get<Document<CprActorCommonSystem>>(documentId);
          if (fresh) setActor(fresh);
        },
        (msg) => setError(msg),
      ),
    [api, documentId, refreshChildren],
  );

  return (
    <div class="cpr-root cpr-sheet" {...dropZone}>
      {error ? (
        <div style={{ background: "#7f1d1d", color: "#fff", padding: "4px 8px", fontSize: "12px" }}>
          {error}
        </div>
      ) : null}

      <div class="mook-sheet">
        <div class="mook-name text-hero side-banner">
          <div class="text-largest">
            {editingName ? (
              <input
                type="text"
                style={{ writingMode: "horizontal-tb", transform: "rotate(180deg)", width: "8rem" }}
                value={nameDraft}
                onInput={(e) => setNameDraft((e.currentTarget as HTMLInputElement).value)}
                onBlur={() => {
                  setEditingName(false);
                  const trimmed = nameDraft.trim();
                  if (trimmed && trimmed !== actor.name) {
                    void api.documents.update(actor.id, { name: trimmed });
                  }
                }}
              />
            ) : (
              <a
                class="change-mook-name"
                onClick={() => {
                  setNameDraft(actor.name);
                  setEditingName(true);
                }}
              >
                {actor.name}
              </a>
            )}
          </div>
        </div>

        <div class="mook-details">
          <div class="mook-img-and-stats">
            <div class="mook-image">
              <div class="mook-image-block">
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
            </div>

            <div class="mook-stats-and-derived">
              <div class="mook-stats pad-thin text-semi">
                {STAT_KEYS.map((key) => {
                  const stat = sys.stats[key];
                  return (
                    <div key={key} class={`mook-stat-${key} text-center`}>
                      <div class="text-upper">{key}</div>
                      <input
                        type="number"
                        class="text-center text-normal"
                        value={Number(stat.value ?? 0)}
                        onChange={(e) => {
                          const v = Number((e.currentTarget as HTMLInputElement).value) || 0;
                          void updateSystem({
                            ...sys,
                            stats: {
                              ...sys.stats,
                              [key]: { ...stat, value: v },
                            },
                          });
                        }}
                      />
                    </div>
                  );
                })}
              </div>

              <div class="mook-derived-stats pad-thin">
                <div class="mook-hp">
                  <span class="text-padding-left-smallest text-semi">HP</span>
                  <div class="min-of-max-container text-normal block-data">
                    <input
                      class="text-center"
                      type="number"
                      value={Number(sys.derivedStats.hp.value)}
                      onChange={(e) =>
                        void updateSystem({
                          ...sys,
                          derivedStats: {
                            ...sys.derivedStats,
                            hp: {
                              ...sys.derivedStats.hp,
                              value: Number((e.currentTarget as HTMLInputElement).value) || 0,
                            },
                          },
                        })
                      }
                    />
                    <div class="of text-normal text-semi">/</div>
                    <input
                      class="text-center"
                      type="number"
                      value={Number(sys.derivedStats.hp.max)}
                      onChange={(e) =>
                        void updateSystem({
                          ...sys,
                          derivedStats: {
                            ...sys.derivedStats,
                            hp: {
                              ...sys.derivedStats.hp,
                              max: Number((e.currentTarget as HTMLInputElement).value) || 0,
                            },
                          },
                        })
                      }
                    />
                  </div>
                </div>

                <div class="mook-wounded">
                  <span class="text-padding-left-smallest text-semi">Wound State</span>
                  <div class="mook-wounded-stat text-center text-normal">
                    {derived.currentWoundState}
                  </div>
                </div>

                <div class="mook-deathsave">
                  <span class="text-padding-right-smallest text-semi">Death Save</span>
                  <div class="mook-deathsave-value width-full text-center text-normal text-semi">
                    <a
                      class="reset-deathsave-value text-semi"
                      title="Click to reset Death Save"
                      onClick={() =>
                        void updateSystem({
                          ...sys,
                          derivedStats: {
                            ...sys.derivedStats,
                            deathSave: { ...sys.derivedStats.deathSave, penalty: 0 },
                          },
                        })
                      }
                    >
                      {derived.deathSave.value}
                    </a>{" "}
                    <a
                      class="increase-deathsave-value"
                      title="Increase Death Save"
                      onClick={() =>
                        void updateSystem({
                          ...sys,
                          derivedStats: {
                            ...sys.derivedStats,
                            deathSave: {
                              ...sys.derivedStats.deathSave,
                              penalty: (sys.derivedStats.deathSave.penalty ?? 0) + 1,
                            },
                          },
                        })
                      }
                    >
                      <i class="far fa-circle-up text-smaller" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="mook-gear pad-thin">
            <div class="mook-weapon-list">
              <div class="flexrow flex-space-between">
                <span class="mook-weapon-header text-semi">Weapons</span>
                <a onClick={() => void addItem("cpr-weapon", "New Weapon")} title="Add Weapon">
                  <i class="fas fa-circle-plus" />
                </a>
              </div>
              <ol class="items-list">
                {weapons.map((w) => {
                  const ws = w.system as Record<string, any>;
                  return (
                    <li key={w.id} class="item flexrow">
                      <a class="item-name" onClick={() => api.ui.openDocument(w.id)}>
                        {w.name} ({ws.damage ?? "1d6"})
                      </a>
                      <a onClick={() => void deleteItem(w.id)} title="Delete">
                        <i class="fas fa-trash-can" />
                      </a>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div class="mook-armor">
              <div class="flexrow flex-space-between">
                <span class="mook-armor-header text-semi">Armor</span>
                <a onClick={() => void addItem("cpr-armor", "New Armor")} title="Add Armor">
                  <i class="fas fa-circle-plus" />
                </a>
              </div>
              <ol class="items-list">
                {armors.map((a) => {
                  const asys = a.system as Record<string, any>;
                  return (
                    <li key={a.id} class="item flexrow">
                      <a class="item-name" onClick={() => api.ui.openDocument(a.id)}>
                        {a.name} (SP {asys.bodyLocation?.sp ?? asys.headLocation?.sp ?? 0})
                      </a>
                      <a onClick={() => void deleteItem(a.id)} title="Delete">
                        <i class="fas fa-trash-can" />
                      </a>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>

          <div class="mook-skills pad-thin">
            <div class="flexrow flex-space-between">
              <span class="text-semi">Skills ({skills.length})</span>
              <a onClick={() => void addItem("cpr-skill", "Custom Skill")} title="Add Skill">
                <i class="fas fa-circle-plus" />
              </a>
            </div>
            <div class="flexrow" style={{ flexWrap: "wrap", gap: "6px" }}>
              {skills.map((sk) => {
                const ss = sk.system as Record<string, any>;
                const statKey = String(ss.stat ?? "int") as keyof typeof sys.stats;
                const statVal = Number(sys.stats[statKey]?.value ?? 0);
                const lvl = Number(ss.level ?? 0);
                return (
                  <span
                    key={sk.id}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      padding: "1px 4px",
                      background: "var(--cpr-background-box)",
                    }}
                  >
                    <a onClick={() => api.ui.openDocument(sk.id)}>
                      {sk.name}: {statVal + lvl}
                    </a>
                  </span>
                );
              })}
            </div>
          </div>

          <div class="mook-special pad-thin">
            <div class="flexrow flex-space-between">
              <span class="text-semi">Cyberware & Gear ({gearItems.length})</span>
              <a onClick={() => void addItem("cpr-gear", "New Gear")} title="Add Gear">
                <i class="fas fa-circle-plus" />
              </a>
            </div>
            <div class="flexrow" style={{ flexWrap: "wrap", gap: "6px" }}>
              {gearItems.map((it) => (
                <span key={it.id} style={{ display: "inline-flex", gap: "4px" }}>
                  <a onClick={() => api.ui.openDocument(it.id)}>{it.name}</a>
                  <a onClick={() => void deleteItem(it.id)} title="Delete">
                    <i class="fas fa-trash-can" />
                  </a>
                </span>
              ))}
            </div>
          </div>

          <div class="mook-crit pad-thin">
            <div class="flexrow flex-space-between">
              <span class="text-semi">Critical Injuries ({crits.length})</span>
              <a
                onClick={() => void addItem("cpr-critical-injury", "Critical Injury")}
                title="Add Critical Injury"
              >
                <i class="fas fa-circle-plus" />
              </a>
            </div>
            <ol class="items-list">
              {crits.map((cr) => (
                <li key={cr.id} class="item flexrow">
                  <a class="item-name" onClick={() => api.ui.openDocument(cr.id)}>
                    {cr.name}
                  </a>
                  <a onClick={() => void deleteItem(cr.id)} title="Delete">
                    <i class="fas fa-trash-can" />
                  </a>
                </li>
              ))}
            </ol>
          </div>

          <div class="mook-notes pad-thin">
            <div class="mook-notes-header text-semi">
              <span>Notes</span>
            </div>
            <div class="mook-notes-content">
              <textarea
                style={{ width: "100%", minHeight: "5rem", resize: "vertical" }}
                value={sys.information.notes ?? ""}
                onChange={(e) =>
                  void updateSystem({
                    ...sys,
                    information: {
                      ...sys.information,
                      notes: (e.currentTarget as HTMLTextAreaElement).value,
                    },
                  })
                }
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
