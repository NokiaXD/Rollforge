import type { Document } from "@rollforge/protocol";
import { h } from "../../host";
import type { CprCharacterSystem } from "../../shared/datamodels";

type LifepathKey = keyof CprCharacterSystem["lifepath"];

const LIFEPATH_FIELDS: Array<{ key: LifepathKey; label: string }> = [
  { key: "culturalOrigin", label: "Cultural Origins" },
  { key: "personality", label: "Personality" },
  { key: "clothingStyle", label: "Clothing Style" },
  { key: "hairStyle", label: "Hairstyle" },
  { key: "affectations", label: "Affectations" },
  { key: "valueMost", label: "What Do You Value Most?" },
  { key: "aboutPeople", label: "How Do You Feel About Most People?" },
  { key: "valuedPerson", label: "Most Valued Person in Your Life" },
  { key: "valuedPossession", label: "Most Valued Possession" },
  { key: "familyBackground", label: "Family Background" },
  { key: "childhoodEnvironment", label: "Childhood Environment" },
  { key: "familyCrisis", label: "Family Crisis" },
  { key: "friends", label: "Friends" },
  { key: "enemies", label: "Enemies" },
  { key: "tragicLoveAffairs", label: "Tragic Love Affairs" },
  { key: "lifeGoals", label: "Life Goals" },
  { key: "roleLifepath", label: "Role-Specific Lifepath" },
];

export interface LifepathTabProps {
  actor: Document<CprCharacterSystem>;
  onUpdateActor: (patch: Partial<Document<CprCharacterSystem>>, recalc?: boolean) => Promise<void>;
}

export function LifepathTab({ actor, onUpdateActor }: LifepathTabProps) {
  const sys = actor.system;

  const commitNotes = (value: string) => {
    if (value === sys.information.notes) return;
    void onUpdateActor(
      { system: { ...sys, information: { ...sys.information, notes: value } } },
      false,
    );
  };

  const commitLifepath = (key: LifepathKey, value: string) => {
    if (value === sys.lifepath[key]) return;
    void onUpdateActor(
      { system: { ...sys, lifepath: { ...sys.lifepath, [key]: value } } },
      false,
    );
  };

  return (
    <div class="lifepath-tab-grid">
      <div class="notes-section">
        <div class="notes-details">
          <div class="notes-label section-name text-nowrap text-padding-left-smallest">
            Player Notes
          </div>
          <div class="note-pad">
            <textarea
              class="cpr-notes-textarea"
              value={sys.information.notes}
              placeholder="Character notes, contacts, aliases..."
              onChange={(e) => commitNotes((e.currentTarget as HTMLTextAreaElement).value)}
            />
          </div>
        </div>
      </div>

      <div class="lifepath-section">
        {LIFEPATH_FIELDS.map((field) => (
          <div key={field.key} class="cpr-lifepath-entry">
            <div class="lifepath-label section-name text-nowrap text-padding-left-smallest">
              {field.label}
            </div>
            <div class="lifepath-value">
              <textarea
                class="cpr-lifepath-textarea"
                rows={2}
                value={sys.lifepath[field.key]}
                onChange={(e) =>
                  commitLifepath(field.key, (e.currentTarget as HTMLTextAreaElement).value)
                }
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
