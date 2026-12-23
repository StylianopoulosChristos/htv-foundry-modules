/**
 * Everything that depends on the Chronicles of Darkness 2e (mta) system's internals lives here.
 * Foundry and mta globals are only read inside functions so the file also loads under Vitest.
 */
import { MODULE_ID, HQ_ICON } from "../rules/constants.js";
import { availableXp } from "../rules/payments.js";

export const SAFE_PLACE = "Safe Place";

const INITIATIVE_EFFECT = "derivedTraits.initiativeMod";
const DICE_ROLLER_PATH = "../../../../systems/mta/module/dialogue-diceRoller.js";

let diceRoller;
async function loadDiceRoller() {
  diceRoller ??= (await import(DICE_ROLLER_PATH)).DiceRollerDialogue;
  return diceRoller;
}

const ourFlags = doc => doc.flags?.[MODULE_ID] ?? {};
/** Roll-dialog choices: the CofD attribute and skill trait paths. */
export const TRAIT_CHOICES = {
  attributes: [
    "attributes_mental.intelligence", "attributes_mental.wits", "attributes_mental.resolve",
    "attributes_physical.strength", "attributes_physical.dexterity", "attributes_physical.stamina",
    "attributes_social.presence", "attributes_social.manipulation", "attributes_social.composure"
  ],
  skills: [
    ...["academics", "computer", "crafts", "investigation", "medicine", "occult", "politics", "science"].map(s => `skills_mental.${s}`),
    ...["athletics", "brawl", "drive", "firearms", "larceny", "stealth", "survival", "weaponry"].map(s => `skills_physical.${s}`),
    ...["animalKen", "empathy", "expression", "intimidation", "persuasion", "socialize", "streetwise", "subterfuge"].map(s => `skills_social.${s}`)
  ]
};

/** "skills_social.animalKen" → "Animal Ken". */
export function traitLabel(path) {
  const key = path.split(".").pop();
  return key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());
}

export const isMeritItem = item => item?.type === "merit";
const meritsOf = actor => Array.from(actor.items ?? []).filter(isMeritItem);
const isSafePlace = item => item.name?.trim().toLowerCase() === SAFE_PLACE.toLowerCase();

/** Which mta features the module relies on are missing. Automation turns off if any are. */
export async function checkCapabilities(load = loadDiceRoller) {
  const missing = [];
  if (!Array.isArray(CONFIG.MTA?.supportedActorTypes)) missing.push("CONFIG.MTA.supportedActorTypes");
  const actorProto = CONFIG.Actor?.documentClass?.prototype;
  if (typeof actorProto?.roll !== "function") missing.push("Actor#roll");
  if (typeof actorProto?.addProgress !== "function") missing.push("Actor#addProgress");
  if (typeof actorProto?.assembleDicePool !== "function") missing.push("Actor#assembleDicePool");
  for (const type of ["merit", "condition", "tilt"]) {
    if (!game.documentTypes?.Item?.includes(type)) missing.push(`Item type "${type}"`);
  }
  try {
    const DiceRollerDialogue = await load();
    if (typeof DiceRollerDialogue?.rollToChat !== "function") missing.push("DiceRollerDialogue.rollToChat");
    if (typeof DiceRollerDialogue?.prototype?._executeRoll !== "function") missing.push("DiceRollerDialogue#_executeRoll");
  } catch {
    missing.push("DiceRollerDialogue");
  }
  return { ok: missing.length === 0, missing };
}

/** The hunters whose Safe Place merit is tagged to this HQ, once each: with several tagged merits, the highest counts. */
export function readContributors(hqUuid, actors) {
  const contributors = [];
  for (const actor of actors) {
    const tagged = meritsOf(actor).filter(m => ourFlags(m).hq === hqUuid);
    if (!tagged.length) continue;
    const dotsOf = m => m.system?.rating ?? 0;
    const item = tagged.reduce((best, m) => (dotsOf(m) > dotsOf(best) ? m : best));
    contributors.push({ actor, item, actorUuid: actor.uuid, dots: dotsOf(item), atCreation: tagged.some(m => !!ourFlags(m).atCreation) });
  }
  return contributors;
}

/** Why this user can't link this actor to an HQ, or null when they can. */
export function linkProblem(actor, user) {
  if (actor.type !== "character") return "HTVHQ.Error.NotAHunter";
  return user.isGM || actor.isOwner ? null : "HTVHQ.Error.NotOwner";
}

/** The Safe Place merit a new link would use: one that no HQ has yet. */
export const unusedSafePlace = actor => meritsOf(actor).find(m => isSafePlace(m) && !ourFlags(m).hq);

export async function linkHunter(actor, hqUuid, { atCreation, user }) {
  const problem = linkProblem(actor, user);
  if (problem) return { ok: false, reason: problem };
  const merits = meritsOf(actor);
  if (merits.some(m => ourFlags(m).hq === hqUuid)) return { ok: true };
  const flags = { [MODULE_ID]: { hq: hqUuid, atCreation } };
  const untagged = unusedSafePlace(actor);
  if (untagged) await untagged.update({ flags });
  else await actor.createEmbeddedDocuments("Item", [{ type: "merit", name: SAFE_PLACE, system: { rating: 1 }, flags }]);
  return { ok: true };
}

export async function unlinkHunter(actor, hqUuid) {
  for (const merit of meritsOf(actor)) {
    if (ourFlags(merit).hq === hqUuid) await merit.update({ flags: { [MODULE_ID]: _del } });
  }
}

export async function setMeritAtCreation(actor, hqUuid, value) {
  for (const merit of meritsOf(actor)) {
    if (ourFlags(merit).hq === hqUuid) await merit.update({ [`flags.${MODULE_ID}.atCreation`]: value });
  }
}

export function xpOf(actor) {
  return availableXp(actor.system ?? {});
}

/** Write progress-log entries. Actors that no longer exist, or whose update Foundry refuses, are skipped, not fatal. */
export async function applyBeats(entries, name, resolve = fromUuidSync) {
  const applied = [];
  const skipped = [];
  for (const { actorUuid, beats } of entries) {
    // A refused update doesn't throw: it returns nothing.
    const written = await resolve(actorUuid)?.addProgress(name, beats);
    (written ? applied : skipped).push(actorUuid);
  }
  return { applied, skipped };
}

export function readManagedConditions(hqUuid, actors) {
  const found = [];
  for (const actor of actors) {
    for (const item of actor.items ?? []) {
      if (item.type !== "condition" || ourFlags(item).managed !== hqUuid) continue;
      found.push({ actorUuid: actor.uuid, itemId: item.id, value: item.system?.effects?.[0]?.value ?? 0, name: item.name });
    }
  }
  return found;
}

/** Every HQ that some merit tag or managed Condition points at. */
export function referencedHQs(actors) {
  const uuids = new Set();
  for (const actor of actors) {
    for (const item of actor.items ?? []) {
      const { hq, managed } = ourFlags(item);
      if (hq) uuids.add(hq);
      if (managed) uuids.add(managed);
    }
  }
  return uuids;
}

export const conditionName = hq => game.i18n.format("HTVHQ.Condition.Name", { hq: hq.name });

function groupByActor(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (!groups.has(entry.actorUuid)) groups.set(entry.actorUuid, []);
    groups.get(entry.actorUuid).push(entry);
  }
  return groups;
}

export async function applyConditionDiff(diff, hq, resolve = fromUuidSync) {
  const effects = value => [{ name: INITIATIVE_EFFECT, value }];
  for (const { actorUuid, value } of diff.create) {
    await resolve(actorUuid)?.createEmbeddedDocuments("Item", [{
      type: "condition",
      name: conditionName(hq),
      img: HQ_ICON,
      system: { effects: effects(value), effectsActive: true },
      flags: { [MODULE_ID]: { managed: hq.uuid } }
    }]);
  }
  for (const [actorUuid, updates] of groupByActor(diff.update)) {
    await resolve(actorUuid)?.updateEmbeddedDocuments("Item", updates.map(u => ({ _id: u.itemId, name: u.name, "system.effects": effects(u.value) })));
  }
  for (const [actorUuid, removals] of groupByActor(diff.remove)) {
    await resolve(actorUuid)?.deleteEmbeddedDocuments("Item", removals.map(r => r.itemId));
  }
}

/**
 * Open the system's own dice window with the Feature's bonus already in the pool. `onRoll` runs once, just before
 * the first roll. This builds the window the way Actor#roll does, because Actor#roll doesn't hand it back.
 */
export async function rollHunter(actor, traits, diceBonus, rollName, onRoll, load = loadDiceRoller) {
  const { dicePool, flavor, specialties, extendedRollsMax } = actor.assembleDicePool({ traits, diceBonus });
  const DiceRollerDialogue = await load();
  const title = `${rollName}: ${flavor}`;
  const dice = new DiceRollerDialogue({
    dicePool, title, flavor: `${foundry.utils.escapeHTML(rollName)}: ${flavor}`, actorOverride: actor, specialties, extendedRollsMax
  });
  const execute = dice._executeRoll;
  let announced = false;
  dice._executeRoll = async function (...args) {
    if (!announced) {
      announced = true;
      await onRoll();
    }
    return execute.apply(this, args);
  };
  dice.render(true);
}

/** Roll straight to chat and return the successes. mta turns pools of 0 or less into a chance die. */
export async function rollForResult({ actor = null, traits = null, dicePool = 0, diceBonus = 0, flavor }) {
  const pool = traits ? actor.roll({ traits, diceBonus, rollType: "none" }).dicePool : dicePool + diceBonus;
  const DiceRollerDialogue = await loadDiceRoller();
  const rollReturn = {};
  await DiceRollerDialogue.rollToChat({ dicePool: pool, flavor, actorOverride: actor ?? undefined, rollReturn });
  return rollReturn.roll?.total ?? 0;
}

export function hasTraits(actor, traits) {
  return traits.every(path => path.split(".").reduce((node, key) => node?.[key], actor.system) !== undefined);
}

export function traitValue(actor, path) {
  return actor.getTraitValue(path);
}

export async function addTilt(actor, name) {
  const [tilt] = await actor.createEmbeddedDocuments("Item", [{ type: "tilt", name }]);
  return tilt;
}
