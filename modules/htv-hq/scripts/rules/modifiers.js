import { givesBonus } from "./features.js";

const ANY_SKILL_DEFAULT = ["attributes_mental.wits", "skills_mental.crafts"];

/** How each Feature's button rolls. Mechanics only; the rules text stays in the book. */
const SPECS = {
  arsenal: () => ({ mode: "hunter", diceBonus: 2, defaultTraits: ANY_SKILL_DEFAULT, lockSkill: false }),
  infirmary: () => ({ mode: "hunter", diceBonus: 2, defaultTraits: ["attributes_mental.intelligence", "skills_mental.medicine"],
    lockSkill: true, requires: "skills_mental.medicine" }),
  escapeHatch: () => ({ mode: "hunter", diceBonus: 0,
    choices: [["attributes_physical.dexterity", "skills_physical.athletics"], ["attributes_physical.dexterity", "skills_physical.survival"]] }),
  custom: ({ options }) => {
    const bonus = options?.rollBonus;
    if (!bonus?.value) return null;
    return { mode: "hunter", diceBonus: bonus.value, label: bonus.label, defaultTraits: ANY_SKILL_DEFAULT, lockSkill: false };
  },
  concealed: () => ({ mode: "gmPool", diceBonus: -2 }),
  homeSecurity: (feature, rating) => ({ mode: "gmPool", diceBonus: -rating }),
  anathema: (feature, rating) => ({ mode: "anathema", diceBonus: -rating, traits: ["attributes_mental.wits", "attributes_mental.resolve"] })
};

/** The roll a Feature's button makes, or null when it has no button right now. */
export function rollSpec(feature, rating) {
  if (!givesBonus(feature)) return null;
  return SPECS[feature.kind]?.(feature, rating) ?? null;
}

export function checkHunterRoll({ present, isGM, requiredValue }) {
  if (!present && !isGM) return { ok: false, reason: "HTVHQ.Error.NotPresent" };
  if (requiredValue !== undefined && requiredValue < 1) return { ok: false, reason: "HTVHQ.Error.NeedsMedicine" };
  return { ok: true };
}

export function anathemaResult(successes) {
  return successes > 0 ? "entered" : "repelled";
}
