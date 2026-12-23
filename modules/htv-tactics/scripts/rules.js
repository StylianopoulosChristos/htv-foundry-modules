/** The Tactic rules (H:tV 2e pp. 136–137 and 155–156). No Foundry imports. */
export const MODULE_ID = "htv-tactics";

const LIMITS = /\s*\((\d+)\/(\d+)([^)]*)\)\s*$/;

/** An mta Tactic's dice pools as leader pools and helper roles. Pools with the same description are one role with a choice. */
export function rolesOf(dicepools) {
  const leader = [];
  const roles = new Map();
  for (const { description = "", attributes = [], value, primary, noDice } of dicepools ?? []) {
    const pool = { attributes, value: value ?? 0 };
    // mta lets a pool have no traits. There is nothing to roll then, so its role is listed but nobody can join it.
    const pools = attributes.length || pool.value ? [pool] : [];
    if (primary) {
      leader.push(...pools);
      continue;
    }
    if (!roles.has(description)) roles.set(description, { ...readRole(description), pools: [] });
    const role = roles.get(description);
    role.pools.push(...pools);
    role.noDice ||= !!noDice;
  }
  return { leader, helpers: [...roles.values()] };
}

function readRole(key) {
  const match = key.match(LIMITS);
  if (!match) return { key, label: key, limits: "", min: 0, max: null, conditional: false, noDice: false };
  const [text, min, max, rest] = match;
  return {
    key,
    label: key.slice(0, match.index),
    limits: text.trim().slice(1, -1),
    min: Number(min),
    max: Number(max),
    conditional: /\bor 0\//.test(rest),
    noDice: /\bND\b/.test(rest)
  };
}

/** What the helpers' rolls, in chat order, add to the leader's pool. */
export function tally(helpers, rolls) {
  const roles = helpers.map(role => {
    const mine = rolls.filter(r => r.role === role.key).map((r, index) => {
      const full = role.max !== null && index >= role.max;
      return { ...r, dice: r.dramatic ? -4 : role.noDice || full ? 0 : r.successes };
    });
    return { ...role, rolls: mine, missing: role.conditional || !role.pools.length ? 0 : Math.max(0, role.min - mine.length) };
  });
  return { roles, bonus: roles.flatMap(r => r.rolls).reduce((sum, r) => sum + r.dice, 0) };
}

/** What the leader gets for the Willpower they risked. */
export function rewards(worked, { value, max }) {
  return worked ? { beats: 1, willpower: Math.min(max, value + 2) } : { beats: 2, willpower: value };
}
