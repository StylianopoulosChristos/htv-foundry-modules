import { HQ_TYPE } from "./constants.js";

/** Number the labels that appear more than once, so same-named entries in a list can be told apart. */
export function numberDuplicates(entries) {
  const totals = new Map();
  for (const { label } of entries) totals.set(label, (totals.get(label) ?? 0) + 1);
  const used = new Map();
  return entries.map(entry => {
    if (totals.get(entry.label) === 1) return entry;
    const n = (used.get(entry.label) ?? 0) + 1;
    used.set(entry.label, n);
    return { ...entry, label: `${entry.label} (${n})` };
  });
}

/**
 * The monsters a GM can pick: selected tokens, then the scene's other tokens, then the sidebar's actors.
 * An unlinked token hides its sidebar actor, because what happens to that actor reaches every copy of it.
 */
export function monsterChoices({ selected, tokens, actors }, selectedLabel) {
  const seen = new Set();
  const entries = [];
  const add = (actor, label) => {
    if (!actor || actor.type === HQ_TYPE || seen.has(actor.uuid)) return;
    seen.add(actor.uuid);
    entries.push({ value: actor.uuid, label });
  };
  for (const token of selected) add(token.actor, selectedLabel(token.name));
  for (const token of tokens) add(token.actor, token.name);
  for (const token of [...selected, ...tokens]) seen.add(`Actor.${token.actorId}`);
  for (const actor of actors) add(actor, actor.name);
  return numberDuplicates(entries);
}
