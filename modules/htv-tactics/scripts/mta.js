/** Everything that depends on the Chronicles of Darkness 2e (mta) system's internals. Globals are only read inside functions. */
import { MODULE_ID } from "./rules.js";

const DICE_ROLLER_PATH = "../../../systems/mta/module/dialogue-diceRoller.js";
const loadDiceRoller = async () => (await import(DICE_ROLLER_PATH)).DiceRollerDialogue;

const windows = new WeakSet();
export const isTacticRoll = app => windows.has(app);

/** Tactic rolls being made right now on this client. With hand-entered dice, one can wait a long time. */
const pending = new Set();

export async function available() {
  try {
    return typeof (await loadDiceRoller()).prototype._executeRoll === "function"
      && typeof CONFIG.Actor.documentClass.prototype.assembleDicePool === "function";
  } catch {
    return false;
  }
}

export const hasTraits = (actor, traits) =>
  traits.every(path => path.split(".").reduce((node, key) => node?.[key], actor.system) !== undefined);

/** Open the system's own dice window, set up to roll once and tag the result with `stamp`. */
export async function openRoll({ actor, pool, bonus, title, stamp, check, reopen }, load = loadDiceRoller) {
  const DiceRollerDialogue = await load();
  const { dicePool, flavor, specialties, extendedRollsMax } = actor.assembleDicePool({ traits: pool.attributes, diceBonus: pool.value + bonus });
  const heading = `${title}: ${flavor}`;
  const app = new DiceRollerDialogue({ dicePool, flavor: heading, title: heading, actorOverride: actor, specialties, extendedRollsMax });
  windows.add(app);
  const execute = app._executeRoll;
  let running = false;
  const stop = async problem => {
    ui.notifications.warn(game.i18n.localize(problem));
    await app.close();
    if (problem === "HTVTAC.Error.BonusChanged") await reopen();
  };
  app._executeRoll = async (...args) => {
    if (running) return;
    const early = check();
    if (early) return stop(early);
    running = true;
    const roll = { stamp, check, heading, actorId: actor.id, problem: null };
    pending.add(roll);
    try {
      await execute.apply(app, args);
    } finally {
      pending.delete(roll);
      running = false;
    }
    if (roll.problem) return stop(roll.problem);
    await app.close();
  };
  app.render(true);
  return app;
}

/** preCreateChatMessage: tag a pending Tactic roll, unless it came too late. mta marks a dramatic failure only in the message's HTML. */
export function stampRoll(message) {
  if (!message.rolls?.length) return;
  const roll = [...pending].find(p => p.actorId === message.speaker?.actor && message.flavor?.startsWith(p.heading));
  if (!roll) return;
  pending.delete(roll);
  roll.problem = roll.check();
  if (roll.problem) return;
  message.updateSource({ [`flags.${MODULE_ID}.roll`]: { ...roll.stamp, dramatic: message.content.includes("dramaticFailure") } });
}
