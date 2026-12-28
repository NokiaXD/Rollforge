import type { CprSkillSystem } from "./datamodels";

export type CprStatKey = "int" | "ref" | "dex" | "tech" | "cool" | "will" | "luck" | "move" | "body" | "emp";

export type CprSkillCategory =
  | "awarenessSkills"
  | "bodySkills"
  | "controlSkills"
  | "educationSkills"
  | "fightingSkills"
  | "performanceSkills"
  | "rangedweaponSkills"
  | "socialSkills"
  | "techniqueSkills";

export type CprCyberwareType =
  | "cyberAudioSuite"
  | "cyberEye"
  | "cyberArm"
  | "cyberLeg"
  | "neuralWare"
  | "cyberwareInternal"
  | "cyberwareExternal"
  | "fashionware"
  | "borgware";

export const CPR_CYBERWARE_TYPES: ReadonlyArray<{ type: CprCyberwareType; label: string }> = [
  { type: "cyberwareInternal", label: "Internal Body Cyberware" },
  { type: "cyberwareExternal", label: "External Body Cyberware" },
  { type: "fashionware", label: "Fashionware" },
  { type: "cyberEye", label: "Cyberoptics" },
  { type: "cyberAudioSuite", label: "Cyberaudio" },
  { type: "neuralWare", label: "Neuralware" },
  { type: "cyberArm", label: "Cyberarm" },
  { type: "cyberLeg", label: "Cyberleg" },
  { type: "borgware", label: "Borgware" },
];

export interface CoreSkillSeed {
  name: string;
  category: CprSkillCategory;
  stat: CprStatKey;
  difficulty: "typical" | "difficult";
  basic: boolean;
  level: number;
  skillType: CprSkillSystem["skillType"];
}

export interface CoreCyberwareSeed {
  name: string;
  type: CprCyberwareType;
  installLocation: "mall" | "clinic" | "hospital";
  slots: number;
}

/**
 * 63 core skills from fvtt-cyberpunk-red-core/src/packs/internal/skills/.
 */
export const CORE_SKILLS: readonly CoreSkillSeed[] = [
  { name: "Accounting", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Acting", category: "performanceSkills", stat: "cool", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Air Vehicle Tech", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Animal Handling", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Archery", category: "rangedweaponSkills", stat: "ref", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Athletics", category: "bodySkills", stat: "dex", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "Autofire", category: "rangedweaponSkills", stat: "ref", difficulty: "difficult", basic: false, level: 0, skillType: "generic" },
  { name: "Basic Tech", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Brawling", category: "fightingSkills", stat: "dex", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "Bribery", category: "socialSkills", stat: "cool", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Bureaucracy", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Business", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Composition", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Conceal/Reveal Object", category: "awarenessSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Concentration", category: "awarenessSkills", stat: "will", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "Contortionist", category: "bodySkills", stat: "dex", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Conversation", category: "socialSkills", stat: "emp", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "Criminology", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Cryptography", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Cybertech", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Dance", category: "bodySkills", stat: "dex", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Deduction", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Demolitions", category: "techniqueSkills", stat: "tech", difficulty: "difficult", basic: false, level: 0, skillType: "generic" },
  { name: "Drive Land Vehicle", category: "controlSkills", stat: "ref", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Education", category: "educationSkills", stat: "int", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "Electronics/Security Tech", category: "techniqueSkills", stat: "tech", difficulty: "difficult", basic: false, level: 0, skillType: "generic" },
  { name: "Endurance", category: "bodySkills", stat: "will", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Evasion", category: "fightingSkills", stat: "dex", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "First Aid", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "Forgery", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Gamble", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Handgun", category: "rangedweaponSkills", stat: "ref", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Heavy Weapons", category: "rangedweaponSkills", stat: "ref", difficulty: "difficult", basic: false, level: 0, skillType: "generic" },
  { name: "Human Perception", category: "socialSkills", stat: "emp", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "Interrogation", category: "socialSkills", stat: "cool", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Land Vehicle Tech", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Language (Streetslang)", category: "educationSkills", stat: "int", difficulty: "typical", basic: true, level: 2, skillType: "language" },
  { name: "Library Search", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Lip Reading", category: "awarenessSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Local Expert (Your Home)", category: "educationSkills", stat: "int", difficulty: "typical", basic: true, level: 2, skillType: "localExpert" },
  { name: "Melee Weapon", category: "fightingSkills", stat: "dex", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Paint/Draw/Sculpt", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Paramedic", category: "techniqueSkills", stat: "tech", difficulty: "difficult", basic: false, level: 0, skillType: "generic" },
  { name: "Perception", category: "awarenessSkills", stat: "int", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "Personal Grooming", category: "socialSkills", stat: "cool", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Persuasion", category: "socialSkills", stat: "cool", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "Photography/Film", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Pick Lock", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Pick Pocket", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Pilot Air Vehicle", category: "controlSkills", stat: "ref", difficulty: "difficult", basic: false, level: 0, skillType: "generic" },
  { name: "Pilot Sea Vehicle", category: "controlSkills", stat: "ref", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Resist Torture/Drugs", category: "bodySkills", stat: "will", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Riding", category: "controlSkills", stat: "ref", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Sea Vehicle Tech", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Shoulder Arms", category: "rangedweaponSkills", stat: "ref", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Stealth", category: "bodySkills", stat: "dex", difficulty: "typical", basic: true, level: 2, skillType: "generic" },
  { name: "Streetwise", category: "socialSkills", stat: "cool", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Tactics", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Tracking", category: "awarenessSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Trading", category: "socialSkills", stat: "cool", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Wardrobe & Style", category: "socialSkills", stat: "cool", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Weaponstech", category: "techniqueSkills", stat: "tech", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
  { name: "Wilderness Survival", category: "educationSkills", stat: "int", difficulty: "typical", basic: false, level: 0, skillType: "generic" },
];

/**
 * 3 foundational core cyberware containers automatically added to new characters/mooks.
 */
export const CORE_CYBERWARE: readonly CoreCyberwareSeed[] = [
  { name: "External (7 Option Slots)", type: "cyberwareExternal", installLocation: "hospital", slots: 7 },
  { name: "Fashionware (7 Option Slots)", type: "fashionware", installLocation: "mall", slots: 7 },
  { name: "Internal (7 Option Slots)", type: "cyberwareInternal", installLocation: "hospital", slots: 7 },
];
