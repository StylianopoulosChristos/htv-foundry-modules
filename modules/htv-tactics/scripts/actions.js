/** What the card's buttons do. Everything Foundry-specific comes in through `deps` (see main.js), so the flow can be tested. */
import { rolesOf, rewards } from "./rules.js";
import { cardState } from "./card.js";

const ok = { ok: true };
const fail = reason => ({ ok: false, reason: `HTVTAC.Error.${reason}` });
const finishing = new Set();

const stateOf = (cardId, deps) => {
  const card = Array.from(deps.messages).find(m => m.id === cardId);
  return card ? cardState(card, deps.messages) : null;
};

export async function startTactic(actor, item, deps) {
  const { leader, helpers } = rolesOf(item.system.dicepools_primary);
  if (!leader.length) return fail("NoLeaderPool");
  const willpower = actor.system.willpower.value;
  if (willpower < 1) return fail("NoWillpower");
  await deps.postCard({ tactic: item.name, leader: { uuid: actor.uuid, name: actor.name }, leaderPools: leader, helpers });
  await actor.update({ "system.willpower.value": willpower - 1 });
  return ok;
}

/** Who this user can send into a role: players their own hunters, the Storyteller anyone. The user's character comes first. */
export function candidatesFor(role, state, user, { actors, hasTraits }) {
  return Array.from(actors)
    .filter(a => (user.isGM || a.isOwner) && !state.used.includes(a.uuid) && role.pools.some(p => hasTraits(a, p.attributes)))
    .sort((a, b) => (b === user.character) - (a === user.character));
}

export async function joinRole(cardId, roleKey, user, deps) {
  const state = stateOf(cardId, deps);
  if (!state) return fail("CardGone");
  if (state.outcome) return fail("Finished");
  if (state.leaderRoll) return fail("LeaderRolled");
  const role = state.roles.find(r => r.key === roleKey);
  const actors = candidatesFor(role, state, user, deps);
  if (!actors.length) return fail("NoHunter");
  return openFor(state, { key: roleKey, label: role.label, pools: role.pools, actors, bonus: 0 }, deps, actor => {
    const now = stateOf(cardId, deps);
    if (!now) return "CardGone";
    if (now.leaderRoll) return "LeaderRolled";
    return now.used.includes(actor.uuid) ? "AlreadyRolled" : null;
  });
}

export async function rollLeader(cardId, user, deps) {
  const state = stateOf(cardId, deps);
  if (!state) return fail("CardGone");
  if (state.outcome) return fail("Finished");
  if (state.leaderRoll) return fail("LeaderRolled");
  const { actor, error } = leaderOf(state, user, deps);
  if (error) return error;
  const { bonus } = state;
  return openFor(state, { key: null, label: state.tactic, pools: state.leaderPools, actors: [actor], bonus }, deps, () => {
    const now = stateOf(cardId, deps);
    if (!now) return "CardGone";
    if (now.leaderRoll) return "LeaderRolled";
    return now.bonus === bonus ? null : "BonusChanged";
  }, () => rollLeader(cardId, user, deps));
}

function leaderOf(state, user, deps) {
  const actor = deps.resolve(state.leader.uuid);
  if (!actor) return { error: fail("LeaderGone") };
  return user.isGM || actor.isOwner ? { actor } : { error: fail("NotLeader") };
}

/** `problem` is asked again when the dice are rolled, because the window can stay open while others roll. */
async function openFor(state, { key, label, pools, actors, bonus }, deps, problem, reopen) {
  const choice = actors.length > 1 || pools.length > 1 ? await deps.choose({ title: label, actors, pools }) : { actor: actors[0], pool: pools[0] };
  if (!choice) return ok;
  const { actor, pool } = choice;
  await deps.openRoll({
    actor, pool, bonus, reopen,
    title: key === null ? label : `${state.tactic}: ${label}`,
    stamp: { card: state.id, role: key, actorUuid: actor.uuid, name: actor.name },
    check: () => {
      const reason = problem(actor);
      return reason && fail(reason).reason;
    }
  });
  return ok;
}

export async function finishTactic(cardId, worked, user, deps) {
  const state = stateOf(cardId, deps);
  if (!state) return fail("CardGone");
  if (state.outcome || finishing.has(cardId)) return fail("Finished");
  const { actor, error } = leaderOf(state, user, deps);
  if (error) return error;
  if (!state.leaderRoll || (worked && state.leaderRoll.successes < 1)) return fail("CantFinish");
  finishing.add(cardId);
  try {
    const before = actor.system.willpower;
    const { beats, willpower } = rewards(worked, before);
    // The outcome goes first: it closes the card for everyone, so the rewards can't be given twice.
    await deps.postOutcome({ card: cardId, worked }, { tactic: state.tactic, name: actor.name, beats, willpower });
    await actor.addProgress(state.tactic, beats);
    if (willpower !== before.value) await actor.update({ "system.willpower.value": willpower });
  } finally {
    finishing.delete(cardId);
  }
  return ok;
}
