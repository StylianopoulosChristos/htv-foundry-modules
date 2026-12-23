/**
 * What a Feature's button does. The dialogs and the chat card come in through `prompts`
 * (see sheets/roll-prompts.js) so the flow itself can be tested without Foundry.
 */
import { rollSpec, checkHunterRoll, anathemaResult } from "./rules/modifiers.js";
import { summarizeHQ, featureData } from "./hq-summary.js";
import { rollHunter, rollForResult, hasTraits, traitValue, addTilt } from "./integration/mta.js";

const ok = { ok: true };
const cancelled = { ok: true, cancelled: true };
const fail = reason => ({ ok: false, reason });
const worldDeps = () => ({ actors: game.actors, activeScene: game.scenes.active ?? null, resolve: fromUuidSync });

const signed = n => (n < 0 ? `−${-n}` : `+${n}`);
const NOTES = {
  escapeHatch: () => game.i18n.localize("HTVHQ.Card.Note.escapeHatch"),
  infirmary: () => game.i18n.localize("HTVHQ.Card.Note.infirmary"),
  concealed: () => game.i18n.localize("HTVHQ.Card.Note.concealed"),
  homeSecurity: rating => game.i18n.format("HTVHQ.Card.Note.homeSecurity", { rating })
};

export async function rollFeature(hq, item, user = game.user, prompts, deps = worldDeps()) {
  const summary = summarizeHQ(hq, deps);
  const feature = featureData(item);
  const spec = rollSpec(feature, summary.rating);
  if (!spec) return fail("HTVHQ.Error.NoRoll");
  const card = {
    hq: hq.name,
    feature: item.name,
    img: item.img,
    modifier: signed(spec.diceBonus),
    bonusLabel: spec.label ?? "",
    note: NOTES[feature.kind]?.(summary.rating) ?? "",
    // GM rolls (searchers, intruders, monsters) are the Storyteller's secrets: their card follows the GM's roll visibility.
    gmRoll: spec.mode !== "hunter"
  };
  const flavor = foundry.utils.escapeHTML(`${hq.name}: ${item.name}`);

  if (spec.mode === "hunter") {
    const mine = summary.contributors.filter(c => user.isGM || c.actor.isOwner);
    const candidates = (user.isGM ? mine : mine.filter(c => summary.present.includes(c.actorUuid)))
      .map(c => ({ uuid: c.actorUuid, name: c.actor.name }));
    if (!candidates.length) return fail("HTVHQ.Error.NotPresent");
    const actorUuid = candidates.length === 1 ? candidates[0].uuid : await prompts.chooseHunter(candidates);
    if (!actorUuid) return cancelled;
    const actor = deps.resolve(actorUuid);
    const gate = checkHunterRoll({
      present: summary.present.includes(actorUuid),
      isGM: user.isGM,
      requiredValue: spec.requires ? traitValue(actor, spec.requires) : undefined
    });
    if (!gate.ok) return gate;
    const traits = await prompts.chooseTraits(spec, actor);
    if (!traits) return cancelled;
    await rollHunter(actor, traits, spec.diceBonus, item.name, () => prompts.postCard(card));
    return ok;
  }

  if (!user.isGM) return fail("HTVHQ.Error.GMOnly");

  if (spec.mode === "gmPool") {
    const dicePool = await prompts.enterPool();
    if (dicePool == null) return cancelled;
    await prompts.postCard(card);
    await rollForResult({ dicePool, diceBonus: spec.diceBonus, flavor });
    return ok;
  }

  // Anathema: the monster resists with Wits + Resolve, or a pool the GM enters for sheets without them.
  const monster = await prompts.chooseMonster();
  if (!monster) return cancelled;
  let successes;
  if (hasTraits(monster, spec.traits)) {
    successes = await rollForResult({ actor: monster, traits: spec.traits, diceBonus: spec.diceBonus, flavor });
  } else {
    const dicePool = await prompts.enterPool();
    if (dicePool == null) return cancelled;
    successes = await rollForResult({ actor: monster, dicePool, diceBonus: spec.diceBonus, flavor });
  }
  const anathemaCard = { ...card, monster: monster.name, dreadPower: feature.options?.dreadPower ?? "" };
  if (anathemaResult(successes) === "entered") {
    await prompts.postCard({ ...anathemaCard, outcome: game.i18n.localize("HTVHQ.Card.Entered") });
    return ok;
  }
  const tilt = await prompts.chooseTilt();
  if (!tilt) {
    await prompts.postCard({ ...anathemaCard, outcome: game.i18n.localize("HTVHQ.Card.RepelledNoTilt") });
    return ok;
  }
  const tiltName = game.i18n.localize(`HTVHQ.Tilt.${tilt}`);
  await addTilt(monster, tiltName);
  await prompts.postCard({ ...anathemaCard, outcome: game.i18n.format("HTVHQ.Card.Repelled", { tilt: tiltName }) });
  return ok;
}
