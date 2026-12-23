import { BOOK_KINDS, FEATURE_KINDS } from "./constants.js";

/**
 * Which state each GM action moves a Feature out of and into. A `to` of null deletes the Feature.
 * `refund` says whose XP comes back: "paid" refunds payers, "paidUnlessFree" refunds payers of non-free Features.
 */
const TRANSITIONS = {
  complete: { from: ["installing"], to: "active" },
  cancel: { from: ["installing"], to: null, refund: "paid" },
  damage: { from: ["active"], to: "damaged" },
  repair: { from: ["damaged"], to: "active" },
  destroy: { from: ["installing", "active", "damaged"], to: "destroyed", refund: "paidUnlessFree" }
};

const fail = reason => ({ ok: false, reason });
const payersOf = feature => (feature.paidBy ?? []).map(p => ({ actorUuid: p.actorUuid, xp: p.xp }));

/** Uuids of at-creation contributors who haven't used their free Feature yet. */
export function eligibleFreeFor(contributors, features) {
  const used = new Set(features.filter(f => f.free).map(f => f.freeFor));
  return contributors.filter(c => c.atCreation && !used.has(c.actorUuid)).map(c => c.actorUuid);
}

/** Free Features still available; negative when more free Features exist than at-creation contributors. */
export function freeSlots(contributors, features) {
  return contributors.filter(c => c.atCreation).length - features.filter(f => f.free).length;
}

export function validateAddFeature(request, { contributors, features }) {
  if (!FEATURE_KINDS.includes(request.kind)) return fail("HTVHQ.Error.UnknownKind");
  if (BOOK_KINDS.includes(request.kind) && features.some(f => f.kind === request.kind && f.status !== "destroyed")) {
    return fail("HTVHQ.Error.KindExists");
  }
  if (request.free) {
    if (!eligibleFreeFor(contributors, features).includes(request.freeFor)) return fail("HTVHQ.Error.NoFreeSlot");
  } else if (features.some(f => f.status === "installing")) {
    return fail("HTVHQ.Error.InstallInProgress");
  }
  return { ok: true };
}

export function initialStatus(request) {
  return request.free ? "active" : "installing";
}

export function applyAction(feature, op) {
  const transition = TRANSITIONS[op];
  if (!transition || !transition.from.includes(feature.status)) return fail("HTVHQ.Error.InvalidTransition");
  const refundPayers = transition.refund === "paid" || (transition.refund === "paidUnlessFree" && !feature.free);
  return { ok: true, status: transition.to, refunds: refundPayers ? payersOf(feature) : [] };
}

/** The GM actions a Feature in its current state allows, in display order. */
export function availableActions(feature) {
  return Object.keys(TRANSITIONS).filter(op => TRANSITIONS[op].from.includes(feature.status));
}

/** Destroy every Feature not already destroyed, refunding the payers of paid ones. */
export function loseAll(features) {
  const statusUpdates = [];
  const refunds = [];
  for (const feature of features) {
    const result = applyAction(feature, "destroy");
    if (!result.ok) continue;
    statusUpdates.push({ id: feature.id, status: "destroyed" });
    for (const r of result.refunds) refunds.push({ featureId: feature.id, ...r });
  }
  return { statusUpdates, refunds };
}

export function givesBonus(feature) {
  return feature.status === "active";
}
