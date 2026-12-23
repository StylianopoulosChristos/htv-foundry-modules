/**
 * Contributors who count as being at the HQ: their token is on the active scene and that scene
 * is linked to the HQ, or someone marked them present by hand.
 * @returns {string[]} present contributor uuids, in contributor order
 */
export function computePresence({ contributorUuids, linkedScenes, activeSceneUuid, tokenActorUuids, manualPresent }) {
  const onHQScene = activeSceneUuid != null && linkedScenes.includes(activeSceneUuid);
  return contributorUuids.filter(uuid => (onHQScene && tokenActorUuids.includes(uuid)) || manualPresent.includes(uuid));
}

/**
 * What to change so exactly the present contributors carry one "At HQ" Condition, called `name` and worth `rating`.
 * Nobody keeps one while the HQ is lost or has no rating.
 */
export function diffConditions({ present, rating, lost, existing, name }) {
  const wanted = lost || rating === 0 ? new Set() : new Set(present);
  const kept = new Map();
  const diff = { create: [], update: [], remove: [] };
  for (const condition of existing) {
    if (!wanted.has(condition.actorUuid) || kept.has(condition.actorUuid)) {
      diff.remove.push({ actorUuid: condition.actorUuid, itemId: condition.itemId });
      continue;
    }
    kept.set(condition.actorUuid, condition);
    if (condition.value !== rating || condition.name !== name) {
      diff.update.push({ actorUuid: condition.actorUuid, itemId: condition.itemId, value: rating, name });
    }
  }
  for (const actorUuid of wanted) {
    if (!kept.has(actorUuid)) diff.create.push({ actorUuid, value: rating });
  }
  return diff;
}
