/** A Tactic card's state, added up from the chat messages tagged with its ID. No Foundry imports. */
import { MODULE_ID, tally } from "./rules.js";

export const flagsOf = message => message.flags?.[MODULE_ID] ?? {};

export function cardState(card, messages) {
  const { tactic, leader, leaderPools, helpers } = flagsOf(card).card;
  const tagged = Array.from(messages);
  const rolls = tagged.filter(m => flagsOf(m).roll?.card === card.id)
    .map(m => ({ ...flagsOf(m).roll, successes: m.rolls[0]?.total ?? 0 }));
  const led = rolls.find(r => r.role === null);
  const helping = rolls.filter(r => r.role !== null);
  const outcome = tagged.map(m => flagsOf(m).outcome).find(o => o?.card === card.id);
  return {
    id: card.id, tactic, leader, leaderPools,
    ...tally(helpers, helping),
    leaderRoll: led ? { successes: led.successes, dramatic: led.dramatic } : null,
    outcome: outcome ? { worked: outcome.worked } : null,
    used: [leader.uuid, ...helping.map(r => r.actorUuid)]
  };
}
