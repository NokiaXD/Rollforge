import type { Document } from "@rollforge/protocol";
import { h } from "../../host";
import type { CprCharacterSystem } from "../../shared/datamodels";

type LifepathKey = keyof CprCharacterSystem["lifepath"];

const IDENTITY_FIELDS: Array<{ key: LifepathKey; label: string }> = [
  { key: "culturalOrigin", label: "Origen cultural" },
  { key: "personality", label: "Personalidad" },
  { key: "clothingStyle", label: "Estilo de vestir" },
  { key: "hairStyle", label: "Peinado" },
  { key: "affections", label: "Rasgo distintivo" },
  { key: "lifeGoals", label: "Meta vital" },
];

const VALUES_FAMILY_FIELDS: Array<{ key: LifepathKey; label: string }> = [
  { key: "valueMost", label: "Lo que más valoras" },
  { key: "aboutPeople", label: "Visión de la gente" },
  { key: "valuedPerson", label: "Persona más valorada" },
  { key: "valuedPossession", label: "Posesión más valorada" },
  { key: "familyBackground", label: "Trasfondo familiar" },
  { key: "childhoodEnvironment", label: "Entorno de infancia" },
  { key: "familyCrisis", label: "Crisis familiar" },
];

const LONG_LIFEPATH_FIELDS: Array<{ key: LifepathKey; label: string }> = [
  { key: "friends", label: "Amigos" },
  { key: "enemies", label: "Enemigos" },
  { key: "tragicLoveAffairs", label: "Amores trágicos" },
  { key: "roleLifepath", label: "Trasfondo de Rol" },
];

export interface LifepathSectionProps {
  actor: Document<CprCharacterSystem>;
  onUpdateActor: (
    patch: Partial<Document<CprCharacterSystem>>,
    recalculateDerived?: boolean,
  ) => Promise<void>;
}

export function LifepathSection({ actor, onUpdateActor }: LifepathSectionProps) {
  const sys = actor.system;

  const commitInfo = (
    key: keyof CprCharacterSystem["information"],
    value: string,
  ) => {
    const current = sys.information[key] ?? "";
    if (current === value) return;
    void onUpdateActor(
      {
        system: {
          ...sys,
          information: {
            ...sys.information,
            [key]: value,
          },
        },
      },
      false,
    );
  };

  const commitLifepath = (key: LifepathKey, value: string) => {
    const current = String(sys.lifepath[key] ?? "");
    if (current === value) return;
    void onUpdateActor(
      {
        system: {
          ...sys,
          lifepath: {
            ...sys.lifepath,
            [key]: value,
          },
        },
      },
      false,
    );
  };

  const commitLifestyle = (
    key: "lifeStyle" | "housing" | "traumaTeam" | "fashion",
    description: string,
  ) => {
    const prev = sys.lifestyle[key]?.description ?? "";
    if (prev === description) return;
    const nextLifestyle: CprCharacterSystem["lifestyle"] = {
      ...sys.lifestyle,
      [key]:
        key === "fashion"
          ? { description }
          : { ...sys.lifestyle[key], description },
    };
    void onUpdateActor(
      {
        system: {
          ...sys,
          lifestyle: nextLifestyle,
        },
      },
      false,
    );
  };

  return (
    <div class="cpr-m3-stack">
      <section class="cpr-m3-section">
        <h3 class="cpr-m3-eyebrow">Alias y notas de sesión</h3>
        <div class="cpr-m3-card">
          <div class="cpr-m3-field">
            <label class="cpr-m3-field-label">Alias / Handle en la calle</label>
            <input
              type="text"
              class="cpr-m3-input"
              placeholder="Ej. V, Silverhand, Kiwi…"
              defaultValue={sys.information.alias ?? ""}
              key={`alias-${sys.information.alias ?? ""}`}
              onBlur={(e) =>
                commitInfo("alias", (e.currentTarget as HTMLInputElement).value.trim())
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
              }}
            />
          </div>

          <div class="cpr-m3-field">
            <label class="cpr-m3-field-label">Notas del jugador</label>
            <textarea
              class="cpr-m3-textarea"
              style={{ minHeight: "108px" }}
              defaultValue={sys.information.notes ?? ""}
              key={`notes-${sys.information.notes ?? ""}`}
              placeholder="Apuntes de sesión, encargos, contactos, pistas…"
              onBlur={(e) =>
                commitInfo("notes", (e.currentTarget as HTMLTextAreaElement).value)
              }
            />
          </div>
        </div>
      </section>

      <section class="cpr-m3-section">
        <h3 class="cpr-m3-eyebrow">Estilo de vida y cobertura</h3>
        <div class="cpr-m3-card">
          <div class="cpr-m3-grid-2">
            <div class="cpr-m3-field">
              <label class="cpr-m3-field-label">Dieta / Nivel de vida</label>
              <input
                type="text"
                class="cpr-m3-input"
                defaultValue={sys.lifestyle.lifeStyle?.description ?? ""}
                key={`ls-diet-${sys.lifestyle.lifeStyle?.description ?? ""}`}
                onBlur={(e) =>
                  commitLifestyle(
                    "lifeStyle",
                    (e.currentTarget as HTMLInputElement).value,
                  )
                }
              />
            </div>

            <div class="cpr-m3-field">
              <label class="cpr-m3-field-label">Vivienda</label>
              <input
                type="text"
                class="cpr-m3-input"
                defaultValue={sys.lifestyle.housing?.description ?? ""}
                key={`ls-house-${sys.lifestyle.housing?.description ?? ""}`}
                onBlur={(e) =>
                  commitLifestyle(
                    "housing",
                    (e.currentTarget as HTMLInputElement).value,
                  )
                }
              />
            </div>

            <div class="cpr-m3-field">
              <label class="cpr-m3-field-label">Trauma Team</label>
              <input
                type="text"
                class="cpr-m3-input"
                placeholder="Sin cobertura / Silver / Executive…"
                defaultValue={sys.lifestyle.traumaTeam?.description ?? ""}
                key={`ls-tt-${sys.lifestyle.traumaTeam?.description ?? ""}`}
                onBlur={(e) =>
                  commitLifestyle(
                    "traumaTeam",
                    (e.currentTarget as HTMLInputElement).value,
                  )
                }
              />
            </div>

            <div class="cpr-m3-field">
              <label class="cpr-m3-field-label">Moda y estilo</label>
              <input
                type="text"
                class="cpr-m3-input"
                defaultValue={sys.lifestyle.fashion?.description ?? ""}
                key={`ls-fash-${sys.lifestyle.fashion?.description ?? ""}`}
                onBlur={(e) =>
                  commitLifestyle(
                    "fashion",
                    (e.currentTarget as HTMLInputElement).value,
                  )
                }
              />
            </div>
          </div>
        </div>
      </section>

      <section class="cpr-m3-section">
        <h3 class="cpr-m3-eyebrow">Lifepath · Identidad</h3>
        <div class="cpr-m3-card">
          <div class="cpr-m3-grid-2">
            {IDENTITY_FIELDS.map(({ key, label }) => {
              const val = String(sys.lifepath[key] ?? "");
              return (
                <div key={key} class="cpr-m3-field">
                  <label class="cpr-m3-field-label">{label}</label>
                  <input
                    type="text"
                    class="cpr-m3-input"
                    defaultValue={val}
                    key={`${key}-${val}`}
                    onBlur={(e) =>
                      commitLifepath(key, (e.currentTarget as HTMLInputElement).value)
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section class="cpr-m3-section">
        <h3 class="cpr-m3-eyebrow">Lifepath · Valores y familia</h3>
        <div class="cpr-m3-card">
          <div class="cpr-m3-grid-2">
            {VALUES_FAMILY_FIELDS.map(({ key, label }) => {
              const val = String(sys.lifepath[key] ?? "");
              return (
                <div key={key} class="cpr-m3-field">
                  <label class="cpr-m3-field-label">{label}</label>
                  <input
                    type="text"
                    class="cpr-m3-input"
                    defaultValue={val}
                    key={`${key}-${val}`}
                    onBlur={(e) =>
                      commitLifepath(key, (e.currentTarget as HTMLInputElement).value)
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section class="cpr-m3-section">
        <h3 class="cpr-m3-eyebrow">Lifepath · Vínculos y rol</h3>
        <div class="cpr-m3-card">
          <div class="cpr-m3-grid-2">
            {LONG_LIFEPATH_FIELDS.map(({ key, label }) => {
              const val = String(sys.lifepath[key] ?? "");
              return (
                <div key={key} class="cpr-m3-field">
                  <label class="cpr-m3-field-label">{label}</label>
                  <textarea
                    class="cpr-m3-textarea"
                    defaultValue={val}
                    key={`${key}-${val}`}
                    onBlur={(e) =>
                      commitLifepath(
                        key,
                        (e.currentTarget as HTMLTextAreaElement).value,
                      )
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
