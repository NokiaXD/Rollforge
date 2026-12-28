// TypeScript DataModels and default system factories for Cyberpunk RED,
// ported 1:1 from fvtt-cyberpunk-red-core/src/modules/datamodels/.

export const CPR_ACTOR_TYPES = [
  "cpr-character",
  "cpr-mook",
  "cpr-container",
  "cpr-black-ice",
  "cpr-demon",
] as const;

export type CprActorType = (typeof CPR_ACTOR_TYPES)[number];

export const CPR_ITEM_TYPES = [
  "cpr-weapon",
  "cpr-armor",
  "cpr-ammo",
  "cpr-cyberware",
  "cpr-cyberdeck",
  "cpr-program",
  "cpr-skill",
  "cpr-role",
  "cpr-critical-injury",
  "cpr-drug",
  "cpr-gear",
  "cpr-clothing",
  "cpr-item-upgrade",
  "cpr-vehicle",
  "cpr-netarch",
] as const;

export type CprItemType = (typeof CPR_ITEM_TYPES)[number];

export const CPR_DOCUMENT_TYPES = [...CPR_ACTOR_TYPES, ...CPR_ITEM_TYPES] as const;
export type CprDocumentType = (typeof CPR_DOCUMENT_TYPES)[number];

// ---------------------------------------------------------------------------
// Shared / Component Schemas
// ---------------------------------------------------------------------------

export interface CprStat {
  value: number;
}

export interface CprMaxStat extends CprStat {
  max: number;
}

export type CprTransaction = [string, string];

export interface CprLedger {
  transactions: CprTransaction[];
  value: number;
}

export interface CprHp {
  max: number;
  transactions: CprTransaction[];
  value: number;
}

export interface CprExternalResource {
  id: string;
  value: number;
  max: number;
}

export interface CprInstalledItems {
  allowed: boolean;
  allowedTypes: string[];
  list: string[];
  usedSlots?: number;
  slots?: number;
}

export interface CprLifestyleOption {
  cost: number;
  description: string;
}

export interface CprDerivedStats {
  currentWoundState: "notWounded" | "lightlyWounded" | "seriouslyWounded" | "mortallyWounded";
  deathSave: {
    basePenalty: number;
    penalty: number;
    value: number;
  };
  hp: CprHp;
  humanity: {
    max: number;
    transactions: CprTransaction[];
    value: number;
  };
  run: { value: number };
  seriouslyWounded: number;
  walk: { value: number };
}

export interface CprActorCommonSystem {
  stats: {
    int: CprStat;
    ref: CprStat;
    dex: CprStat;
    tech: CprStat;
    cool: CprStat;
    will: CprStat;
    luck: CprMaxStat;
    move: CprStat;
    body: CprStat;
    emp: CprMaxStat;
  };
  externalData: {
    currentArmorBody: CprExternalResource;
    currentArmorHead: CprExternalResource;
    currentArmorShield: CprExternalResource;
    currentWeapon: CprExternalResource;
  };
  derivedStats: CprDerivedStats;
  information: {
    alias: string;
    description: string;
    history: string;
    notes: string;
  };
  reputation: CprLedger;
  roleInfo: {
    activeNetRole: string;
    activeRole: string;
  };
  installedItems: CprInstalledItems;
}

// ---------------------------------------------------------------------------
// Actor DataModels (5)
// ---------------------------------------------------------------------------

export interface CprCharacterSystem extends CprActorCommonSystem {
  wealth: CprLedger;
  improvementPoints: CprLedger;
  lifepath: {
    aboutPeople: string;
    affections: string;
    childhoodEnvironment: string;
    clothingStyle: string;
    culturalOrigin: string;
    enemies: string;
    familyBackground: string;
    familyCrisis: string;
    friends: string;
    hairStyle: string;
    lifeGoals: string;
    personality: string;
    roleLifepath: string;
    tragicLoveAffairs: string;
    valueMost: string;
    valuedPerson: string;
    valuedPossession: string;
  };
  lifestyle: {
    fashion: { description: string };
    housing: CprLifestyleOption;
    lifeStyle: CprLifestyleOption;
    traumaTeam: CprLifestyleOption;
  };
}

export type CprMookSystem = CprActorCommonSystem;

export interface CprVendorItemConfig {
  isPurchasing: boolean;
  purchasePercentage: number;
}

export interface CprContainerSystem {
  wealth: CprLedger;
  armor: {
    sp: number;
    ablation: number;
  };
  hp: CprHp;
  DV: number;
  reinforced: boolean;
  restricted: boolean;
  vendor: {
    itemTypes: {
      ammo: CprVendorItemConfig;
      armor: CprVendorItemConfig;
      clothing: CprVendorItemConfig;
      cyberdeck: CprVendorItemConfig;
      cyberware: CprVendorItemConfig;
      drug: CprVendorItemConfig;
      gear: CprVendorItemConfig;
      itemUpgrade: CprVendorItemConfig;
      vehicle: CprVendorItemConfig;
      weapon: CprVendorItemConfig;
    };
  };
}

export interface CprBlackIceSystem {
  class: "antipersonnel" | "antiprogram";
  stats: {
    per: number;
    spd: number;
    atk: number;
    def: number;
    rez: CprHp;
  };
  cost: number;
  notes: string;
}

export interface CprDemonSystem {
  stats: {
    rez: CprHp;
    interface: number;
    actions: number;
    combatNumber: number;
  };
  notes: string;
}

// ---------------------------------------------------------------------------
// Item Mixins
// ---------------------------------------------------------------------------

export interface CprItemCommon {
  description: { value: string };
  favorite: boolean;
  ignoredByBrowser: boolean;
  sources: Array<{ book: string; page: number }>;
}

export interface CprPhysicalMixin {
  concealable: {
    concealable: boolean;
    isConcealed: boolean;
  };
  brand: string;
}

export interface CprValuableMixin {
  price: {
    market: number;
  };
}

export interface CprEquippableMixin {
  equipped: "owned" | "carried" | "equipped";
}

export interface CprEffectsMixin {
  revealed: boolean;
  usage: "always" | "carried" | "equipped" | "installed" | "rezzed" | "snorted" | "toggled";
}

export interface CprElectronicMixin {
  isElectronic: boolean;
  providesHardening: boolean;
}

export interface CprInstallableMixin {
  installLocation: "mall" | "clinic" | "hospital" | "notApplicable";
  size: number;
}

export interface CprLoadableMixin {
  usesType: string;
  magazine: {
    value: number;
    max: number;
  };
  ammoVariety: string[];
}

export interface CprQualityMixin {
  quality: "poor" | "standard" | "excellent";
}

export interface CprStackableMixin {
  amount: number;
}

export interface CprAttackableMixin {
  weaponType: string;
  weaponSkill: string;
  fireModes: {
    autoFire: number;
    suppressiveFire: boolean;
  };
  damage: string;
  damageCrit: {
    threshold: number;
    count: number;
    bonus: number;
  };
  rof: number;
  dvTable: string;
  isRanged: boolean;
  unarmedAutomaticCalculation: boolean;
  attackmod: number;
  critFailEffect: "jammed" | "none";
  canIgnoreArmor: boolean;
  ignoreArmorPercent: number;
  ignoreBelowSP: number;
}

// ---------------------------------------------------------------------------
// Item DataModels (15)
// ---------------------------------------------------------------------------

export interface CprWeaponSystem
  extends CprItemCommon,
    CprAttackableMixin,
    CprEffectsMixin,
    CprEquippableMixin,
    CprLoadableMixin,
    CprPhysicalMixin,
    CprQualityMixin,
    CprValuableMixin {
  installedItems: CprInstalledItems;
  handsReq: number;
}

export interface CprArmorSystem
  extends CprItemCommon,
    CprEffectsMixin,
    CprElectronicMixin,
    CprEquippableMixin,
    CprPhysicalMixin,
    CprValuableMixin {
  installedItems: CprInstalledItems;
  isBodyLocation: boolean;
  isHeadLocation: boolean;
  isShield: boolean;
  bodyLocation: { sp: number; ablation: number };
  headLocation: { sp: number; ablation: number };
  shieldHitPoints: { value: number; max: number };
  penalty: number;
}

export interface CprAmmoSystem
  extends CprItemCommon,
    CprInstallableMixin,
    CprPhysicalMixin,
    CprStackableMixin,
    CprValuableMixin {
  ablationValue: number;
  overrides: {
    autofire: { minimum: number; mode: string; value: number };
    damage: { minimum: string; mode: string; value: string };
    crit: { override: boolean; threshold: number; count: number; bonus: number };
  };
  type: string;
  variety: string;
}

export interface CprCyberwareSystem
  extends CprItemCommon,
    CprAttackableMixin,
    CprEffectsMixin,
    CprElectronicMixin,
    CprInstallableMixin,
    CprLoadableMixin,
    CprPhysicalMixin,
    CprValuableMixin {
  installedItems: CprInstalledItems;
  type: string;
  isWeapon: boolean;
  isFoundational: boolean;
  core: boolean;
  humanityLoss: {
    static: number;
    roll: string;
  };
}

export interface CprCyberdeckSystem
  extends CprItemCommon,
    CprElectronicMixin,
    CprEquippableMixin,
    CprInstallableMixin,
    CprPhysicalMixin,
    CprQualityMixin,
    CprValuableMixin {
  installedItems: CprInstalledItems;
}

export interface CprProgramSystem
  extends CprItemCommon,
    CprEffectsMixin,
    CprInstallableMixin,
    CprValuableMixin {
  class: string;
  blackIceType: string;
  prototypeActor: string;
  interface: number;
  isRezzed: boolean;
  damage: { standard: string; blackIce: string };
  per: number;
  spd: number;
  atk: number;
  def: number;
  rez: CprHp;
}

export interface CprSkillSystem extends CprItemCommon {
  level: number;
  stat: string;
  category: string;
  difficulty: "typical" | "difficult";
  skillType: "generic" | "custom" | "language" | "localExpert" | "science";
  core: boolean;
  basic: boolean;
}

export interface CprRoleAbility {
  name: string;
  rank: number;
  multiplier: number;
  hasRoll: boolean;
  stat: string;
  skill: string;
  bonuses: Record<string, unknown>[];
  universalBonuses: string[];
  description: string;
}

export interface CprRoleSystem extends CprItemCommon {
  rank: number;
  mainRoleAbility: string;
  hasRoll: boolean;
  addRoleAbilityRank: boolean;
  stat: string;
  skill: string;
  bonuses: Record<string, unknown>[];
  universalBonuses: string[];
  bonusRatio: number;
  abilities: CprRoleAbility[];
  isSituational: boolean;
  onByDefault: boolean;
}

export interface CprCriticalInjurySystem extends CprItemCommon, CprEffectsMixin {
  location: "body" | "head";
  quickFix: {
    type: string;
    dvFirstAid: number;
    dvParamedic: number;
  };
  treatment: {
    type: string;
    dvParamedic: number;
    dvSurgery: number;
  };
  deathSaveIncrease: boolean;
}

export interface CprDrugSystem
  extends CprItemCommon,
    CprEffectsMixin,
    CprEquippableMixin,
    CprPhysicalMixin,
    CprStackableMixin,
    CprValuableMixin {
  consumed: string;
}

export interface CprGearSystem
  extends CprItemCommon,
    CprEffectsMixin,
    CprElectronicMixin,
    CprEquippableMixin,
    CprPhysicalMixin,
    CprStackableMixin,
    CprValuableMixin {
  installedItems: CprInstalledItems;
}

export interface CprClothingSystem
  extends CprItemCommon,
    CprEffectsMixin,
    CprElectronicMixin,
    CprEquippableMixin,
    CprPhysicalMixin,
    CprStackableMixin,
    CprValuableMixin {
  installedItems: CprInstalledItems;
  type: string;
  style: string;
}

export interface CprUpgradeModifier {
  type: "modifier" | "override";
  value: number | null;
  isSituational: boolean;
  onByDefault: boolean;
}

export interface CprItemUpgradeSystem
  extends CprItemCommon,
    CprAttackableMixin,
    CprEffectsMixin,
    CprElectronicMixin,
    CprInstallableMixin,
    CprLoadableMixin,
    CprPhysicalMixin,
    CprValuableMixin {
  installedItems: CprInstalledItems;
  handsReq: number;
  modifiers: {
    secondaryWeapon: { configured: boolean };
    attackmod?: CprUpgradeModifier;
    damage?: CprUpgradeModifier;
    rof?: CprUpgradeModifier;
    magazine?: CprUpgradeModifier;
    sdp?: CprUpgradeModifier;
    seats?: CprUpgradeModifier;
    speedCombat?: CprUpgradeModifier;
    slots?: CprUpgradeModifier;
    bodySp?: CprUpgradeModifier;
    headSp?: CprUpgradeModifier;
    shieldHp?: CprUpgradeModifier;
  };
  type: string;
}

export interface CprVehicleSystem
  extends CprItemCommon,
    CprPhysicalMixin,
    CprValuableMixin {
  installedItems: CprInstalledItems;
  sdp: number;
  seats: number;
  speedCombat: number;
  speedNarrative: string;
}

export interface CprNetArchFloor {
  blackice: string;
  branch: string;
  content: string;
  description: string;
  dv: string;
  floor: string;
}

export interface CprNetArchSystem extends CprItemCommon, CprValuableMixin {
  floors: CprNetArchFloor[];
}

export type CprActorSystemMap = {
  "cpr-character": CprCharacterSystem;
  "cpr-mook": CprMookSystem;
  "cpr-container": CprContainerSystem;
  "cpr-black-ice": CprBlackIceSystem;
  "cpr-demon": CprDemonSystem;
};

export type CprItemSystemMap = {
  "cpr-weapon": CprWeaponSystem;
  "cpr-armor": CprArmorSystem;
  "cpr-ammo": CprAmmoSystem;
  "cpr-cyberware": CprCyberwareSystem;
  "cpr-cyberdeck": CprCyberdeckSystem;
  "cpr-program": CprProgramSystem;
  "cpr-skill": CprSkillSystem;
  "cpr-role": CprRoleSystem;
  "cpr-critical-injury": CprCriticalInjurySystem;
  "cpr-drug": CprDrugSystem;
  "cpr-gear": CprGearSystem;
  "cpr-clothing": CprClothingSystem;
  "cpr-item-upgrade": CprItemUpgradeSystem;
  "cpr-vehicle": CprVehicleSystem;
  "cpr-netarch": CprNetArchSystem;
};

// ---------------------------------------------------------------------------
// Default Builders
// ---------------------------------------------------------------------------

function makeLedger(value = 0): CprLedger {
  return { transactions: [], value };
}

function makeHp(initial = 40): CprHp {
  return { max: initial, transactions: [], value: initial };
}

function makeExternalResource(): CprExternalResource {
  return { id: "", value: 0, max: 0 };
}

function makeActorCommon(): CprActorCommonSystem {
  return {
    stats: {
      int: { value: 6 },
      ref: { value: 6 },
      dex: { value: 6 },
      tech: { value: 6 },
      cool: { value: 6 },
      will: { value: 6 },
      luck: { value: 6, max: 6 },
      move: { value: 6 },
      body: { value: 6 },
      emp: { value: 6, max: 6 },
    },
    externalData: {
      currentArmorBody: makeExternalResource(),
      currentArmorHead: makeExternalResource(),
      currentArmorShield: makeExternalResource(),
      currentWeapon: makeExternalResource(),
    },
    derivedStats: {
      currentWoundState: "notWounded",
      deathSave: { basePenalty: 0, penalty: 0, value: 0 },
      hp: makeHp(40),
      humanity: { max: 60, transactions: [], value: 60 },
      run: { value: 24 },
      seriouslyWounded: 20,
      walk: { value: 12 },
    },
    information: {
      alias: "",
      description: "",
      history: "",
      notes: "",
    },
    reputation: makeLedger(0),
    roleInfo: {
      activeNetRole: "",
      activeRole: "",
    },
    installedItems: {
      allowed: true,
      allowedTypes: ["cyberware"],
      list: [],
    },
  };
}

export function defaultCharacterSystem(): CprCharacterSystem {
  return {
    ...makeActorCommon(),
    wealth: makeLedger(0),
    improvementPoints: makeLedger(0),
    lifepath: {
      aboutPeople: "",
      affections: "",
      childhoodEnvironment: "",
      clothingStyle: "",
      culturalOrigin: "",
      enemies: "",
      familyBackground: "",
      familyCrisis: "",
      friends: "",
      hairStyle: "",
      lifeGoals: "",
      personality: "",
      roleLifepath: "",
      tragicLoveAffairs: "",
      valueMost: "",
      valuedPerson: "",
      valuedPossession: "",
    },
    lifestyle: {
      fashion: { description: "" },
      housing: { cost: 1000, description: "Cargo Container" },
      lifeStyle: { cost: 100, description: "Kibble" },
      traumaTeam: { cost: 0, description: "" },
    },
  };
}

export function defaultMookSystem(): CprMookSystem {
  return makeActorCommon();
}

export function defaultContainerSystem(): CprContainerSystem {
  const vendorItem = (): CprVendorItemConfig => ({
    isPurchasing: true,
    purchasePercentage: 100,
  });
  return {
    wealth: makeLedger(0),
    armor: { sp: 0, ablation: 0 },
    hp: makeHp(40),
    DV: 0,
    reinforced: true,
    restricted: true,
    vendor: {
      itemTypes: {
        ammo: vendorItem(),
        armor: vendorItem(),
        clothing: vendorItem(),
        cyberdeck: vendorItem(),
        cyberware: vendorItem(),
        drug: vendorItem(),
        gear: vendorItem(),
        itemUpgrade: vendorItem(),
        vehicle: vendorItem(),
        weapon: vendorItem(),
      },
    },
  };
}

export function defaultBlackIceSystem(): CprBlackIceSystem {
  return {
    class: "antipersonnel",
    stats: {
      per: 0,
      spd: 0,
      atk: 0,
      def: 0,
      rez: makeHp(10),
    },
    cost: 100,
    notes: "",
  };
}

export function defaultDemonSystem(): CprDemonSystem {
  return {
    stats: {
      rez: makeHp(10),
      interface: 0,
      actions: 2,
      combatNumber: 14,
    },
    notes: "",
  };
}

function makeItemCommon(): CprItemCommon {
  return {
    description: { value: "" },
    favorite: false,
    ignoredByBrowser: false,
    sources: [],
  };
}

function makePhysical(): CprPhysicalMixin {
  return {
    concealable: { concealable: false, isConcealed: false },
    brand: "",
  };
}

function makeValuable(market = 100): CprValuableMixin {
  return { price: { market } };
}

function makeEquippable(): CprEquippableMixin {
  return { equipped: "owned" };
}

function makeEffects(): CprEffectsMixin {
  return { revealed: true, usage: "toggled" };
}

function makeElectronic(isElectronic = false, providesHardening = false): CprElectronicMixin {
  return { isElectronic, providesHardening };
}

function makeInstallable(initialSize = 1): CprInstallableMixin {
  return { installLocation: "mall", size: initialSize };
}

function makeLoadable(): CprLoadableMixin {
  return {
    usesType: "magazine",
    magazine: { value: 0, max: 0 },
    ammoVariety: [],
  };
}

function makeQuality(): CprQualityMixin {
  return { quality: "standard" };
}

function makeStackable(): CprStackableMixin {
  return { amount: 1 };
}

function makeItemContainer(allowedTypes = ["itemUpgrade"], slots = 3): CprInstalledItems {
  return {
    allowed: true,
    allowedTypes,
    list: [],
    usedSlots: 0,
    slots,
  };
}

function makeAttackable(): CprAttackableMixin {
  return {
    weaponType: "",
    weaponSkill: "Handgun",
    fireModes: { autoFire: 0, suppressiveFire: false },
    damage: "1d6",
    damageCrit: { threshold: 0, count: 2, bonus: 5 },
    rof: 1,
    dvTable: "",
    isRanged: false,
    unarmedAutomaticCalculation: true,
    attackmod: 0,
    critFailEffect: "jammed",
    canIgnoreArmor: false,
    ignoreArmorPercent: 0,
    ignoreBelowSP: 0,
  };
}

export function defaultWeaponSystem(): CprWeaponSystem {
  return {
    ...makeItemCommon(),
    ...makeAttackable(),
    ...makeEffects(),
    ...makeEquippable(),
    ...makeLoadable(),
    ...makePhysical(),
    ...makeQuality(),
    ...makeValuable(100),
    installedItems: makeItemContainer(["itemUpgrade", "ammo"], 3),
    handsReq: 1,
  };
}

export function defaultArmorSystem(): CprArmorSystem {
  return {
    ...makeItemCommon(),
    ...makeEffects(),
    ...makeElectronic(false, false),
    ...makeEquippable(),
    ...makePhysical(),
    ...makeValuable(100),
    installedItems: makeItemContainer(["itemUpgrade"], 3),
    isBodyLocation: true,
    isHeadLocation: false,
    isShield: false,
    bodyLocation: { sp: 7, ablation: 0 },
    headLocation: { sp: 7, ablation: 0 },
    shieldHitPoints: { value: 10, max: 10 },
    penalty: 0,
  };
}

export function defaultAmmoSystem(): CprAmmoSystem {
  return {
    ...makeItemCommon(),
    ...makeInstallable(0),
    ...makePhysical(),
    ...makeStackable(),
    ...makeValuable(10),
    ablationValue: 1,
    overrides: {
      autofire: { minimum: 3, mode: "none", value: -1 },
      damage: { minimum: "1d6", mode: "none", value: "3d6" },
      crit: { override: false, threshold: 0, count: 2, bonus: 5 },
    },
    type: "basic",
    variety: "heavyPistol",
  };
}

export function defaultCyberwareSystem(): CprCyberwareSystem {
  return {
    ...makeItemCommon(),
    ...makeAttackable(),
    ...makeEffects(),
    ...makeElectronic(true, false),
    ...makeInstallable(1),
    ...makeLoadable(),
    ...makePhysical(),
    ...makeValuable(100),
    installedItems: makeItemContainer(["cyberware", "itemUpgrade"], 3),
    type: "cyberArm",
    isWeapon: false,
    isFoundational: true,
    core: false,
    humanityLoss: { static: 3, roll: "1d6" },
  };
}

export function defaultCyberdeckSystem(): CprCyberdeckSystem {
  return {
    ...makeItemCommon(),
    ...makeElectronic(true, false),
    ...makeEquippable(),
    ...makeInstallable(1),
    ...makePhysical(),
    ...makeQuality(),
    ...makeValuable(500),
    installedItems: makeItemContainer(["itemUpgrade", "program"], 7),
  };
}

export function defaultProgramSystem(): CprProgramSystem {
  return {
    ...makeItemCommon(),
    ...makeEffects(),
    ...makeInstallable(1),
    ...makeValuable(100),
    class: "defender",
    blackIceType: "antipersonnel",
    prototypeActor: "",
    interface: 0,
    isRezzed: false,
    damage: { standard: "1d6", blackIce: "" },
    per: 0,
    spd: 0,
    atk: 0,
    def: 0,
    rez: makeHp(10),
  };
}

export function defaultSkillSystem(): CprSkillSystem {
  return {
    ...makeItemCommon(),
    level: 0,
    stat: "int",
    category: "awarenessSkills",
    difficulty: "typical",
    skillType: "generic",
    core: false,
    basic: false,
  };
}

export function defaultRoleSystem(): CprRoleSystem {
  return {
    ...makeItemCommon(),
    rank: 0,
    mainRoleAbility: "",
    hasRoll: false,
    addRoleAbilityRank: false,
    stat: "--",
    skill: "--",
    bonuses: [],
    universalBonuses: [],
    bonusRatio: 1,
    abilities: [],
    isSituational: false,
    onByDefault: false,
  };
}

export function defaultCriticalInjurySystem(): CprCriticalInjurySystem {
  return {
    ...makeItemCommon(),
    ...makeEffects(),
    location: "body",
    quickFix: { type: "firstAidParamedic", dvFirstAid: 0, dvParamedic: 0 },
    treatment: { type: "paramedicSurgery", dvParamedic: 0, dvSurgery: 0 },
    deathSaveIncrease: false,
  };
}

export function defaultDrugSystem(): CprDrugSystem {
  return {
    ...makeItemCommon(),
    ...makeEffects(),
    ...makeEquippable(),
    ...makePhysical(),
    ...makeStackable(),
    ...makeValuable(50),
    consumed: "None",
  };
}

export function defaultGearSystem(): CprGearSystem {
  return {
    ...makeItemCommon(),
    ...makeEffects(),
    ...makeElectronic(false, false),
    ...makeEquippable(),
    ...makePhysical(),
    ...makeStackable(),
    ...makeValuable(100),
    installedItems: makeItemContainer(["itemUpgrade"], 3),
  };
}

export function defaultClothingSystem(): CprClothingSystem {
  return {
    ...makeItemCommon(),
    ...makeEffects(),
    ...makeElectronic(false, false),
    ...makeEquippable(),
    ...makePhysical(),
    ...makeStackable(),
    ...makeValuable(100),
    installedItems: makeItemContainer(["itemUpgrade"], 3),
    type: "jacket",
    style: "genericChic",
  };
}

export function defaultItemUpgradeSystem(): CprItemUpgradeSystem {
  return {
    ...makeItemCommon(),
    ...makeAttackable(),
    ...makeEffects(),
    ...makeElectronic(false, false),
    ...makeInstallable(1),
    ...makeLoadable(),
    ...makePhysical(),
    ...makeValuable(100),
    installedItems: makeItemContainer(["itemUpgrade"], 3),
    handsReq: 0,
    modifiers: {
      secondaryWeapon: { configured: false },
    },
    type: "weapon",
  };
}

export function defaultVehicleSystem(): CprVehicleSystem {
  return {
    ...makeItemCommon(),
    ...makePhysical(),
    ...makeValuable(10000),
    installedItems: makeItemContainer(["itemUpgrade"], 3),
    sdp: 50,
    seats: 2,
    speedCombat: 20,
    speedNarrative: "",
  };
}

export function defaultNetArchSystem(): CprNetArchSystem {
  return {
    ...makeItemCommon(),
    ...makeValuable(1000),
    floors: [],
  };
}

export function createDefaultActorSystem<T extends CprActorType>(type: T): CprActorSystemMap[T] {
  switch (type) {
    case "cpr-character":
      return defaultCharacterSystem() as CprActorSystemMap[T];
    case "cpr-mook":
      return defaultMookSystem() as CprActorSystemMap[T];
    case "cpr-container":
      return defaultContainerSystem() as CprActorSystemMap[T];
    case "cpr-black-ice":
      return defaultBlackIceSystem() as CprActorSystemMap[T];
    case "cpr-demon":
      return defaultDemonSystem() as CprActorSystemMap[T];
  }
}

export function createDefaultItemSystem<T extends CprItemType>(type: T): CprItemSystemMap[T] {
  switch (type) {
    case "cpr-weapon":
      return defaultWeaponSystem() as CprItemSystemMap[T];
    case "cpr-armor":
      return defaultArmorSystem() as CprItemSystemMap[T];
    case "cpr-ammo":
      return defaultAmmoSystem() as CprItemSystemMap[T];
    case "cpr-cyberware":
      return defaultCyberwareSystem() as CprItemSystemMap[T];
    case "cpr-cyberdeck":
      return defaultCyberdeckSystem() as CprItemSystemMap[T];
    case "cpr-program":
      return defaultProgramSystem() as CprItemSystemMap[T];
    case "cpr-skill":
      return defaultSkillSystem() as CprItemSystemMap[T];
    case "cpr-role":
      return defaultRoleSystem() as CprItemSystemMap[T];
    case "cpr-critical-injury":
      return defaultCriticalInjurySystem() as CprItemSystemMap[T];
    case "cpr-drug":
      return defaultDrugSystem() as CprItemSystemMap[T];
    case "cpr-gear":
      return defaultGearSystem() as CprItemSystemMap[T];
    case "cpr-clothing":
      return defaultClothingSystem() as CprItemSystemMap[T];
    case "cpr-item-upgrade":
      return defaultItemUpgradeSystem() as CprItemSystemMap[T];
    case "cpr-vehicle":
      return defaultVehicleSystem() as CprItemSystemMap[T];
    case "cpr-netarch":
      return defaultNetArchSystem() as CprItemSystemMap[T];
  }
}
