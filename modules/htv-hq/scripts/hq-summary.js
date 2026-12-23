import { FEATURE_TYPE, STATUSES } from "./rules/constants.js";
import { summarizeRating } from "./rules/rating.js";
import { eligibleFreeFor, freeSlots } from "./rules/features.js";
import { computePresence } from "./rules/presence.js";
import { readContributors } from "./integration/mta.js";

/** The plain Feature shape every rules/ function takes. */
export function featureData(item) {
  const s = item.system;
  return { id: item.id, kind: s.kind, status: s.status, free: !!s.free, freeFor: s.freeFor ?? null, paidBy: s.paidBy ?? [], options: s.options ?? {} };
}

/** Everything the sheet, presence sync and rolls need to know about an HQ right now. */
export function summarizeHQ(hq, { actors = game.actors, activeScene = game.scenes?.active ?? null } = {}) {
  const contributors = readContributors(hq.uuid, actors);
  const featureItems = Array.from(hq.items ?? []).filter(i => i.type === FEATURE_TYPE);
  const features = featureItems.map(featureData);
  const slots = freeSlots(contributors, features);
  const present = computePresence({
    contributorUuids: contributors.map(c => c.actorUuid),
    linkedScenes: hq.system.linkedScenes ?? [],
    activeSceneUuid: activeScene?.uuid ?? null,
    tokenActorUuids: activeScene ? Array.from(activeScene.tokens ?? [], t => `Actor.${t.actorId}`) : [],
    manualPresent: hq.system.manualPresent ?? []
  });
  const byStatus = Object.fromEntries(STATUSES.map(status => [status, featureItems.filter(i => i.system.status === status)]));
  return {
    contributors,
    ...summarizeRating(contributors),
    freeSlots: slots,
    eligibleFree: eligibleFreeFor(contributors, features),
    overAllocated: slots < 0,
    present,
    features: byStatus
  };
}
