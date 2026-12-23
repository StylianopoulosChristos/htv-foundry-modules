import { BEATS_PER_XP, FEATURE_COST_XP } from "./constants.js";

const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });

/**
 * Experiences a hunter can spend, computed the way the CofD sheet does:
 * progress-log beats plus loose beats plus starting experience, in whole Experiences.
 */
export function availableXp({ progress = [], beats = 0, experience = 0 }) {
  const logged = (progress ?? []).reduce((sum, entry) => sum + (+entry?.beats || 0), 0);
  return Math.floor((logged + (+beats || 0) + BEATS_PER_XP * (+experience || 0)) / BEATS_PER_XP);
}

/**
 * Check who pays for a Feature. `ownedUuids` lists the hunters the paying user owns; null means the GM pays.
 * @returns {{ok: true} | {ok: false, reason: string, actorUuid?: string}}
 */
export function validatePayment(paidBy, { xpByActor, ownedUuids }) {
  if (paidBy.some(p => !p.actorUuid)) return fail("HTVHQ.Error.MissingPayer");
  const payers = paidBy.map(p => p.actorUuid);
  const wholeShares = paidBy.every(p => Number.isInteger(p.xp) && p.xp >= 1);
  if (!wholeShares || new Set(payers).size !== payers.length) return fail("HTVHQ.Error.PaymentShares");
  if (paidBy.reduce((sum, p) => sum + p.xp, 0) !== FEATURE_COST_XP) return fail("HTVHQ.Error.PaymentTotal");
  if (ownedUuids && payers.some(uuid => !ownedUuids.includes(uuid))) return fail("HTVHQ.Error.NotOwner");
  const short = paidBy.find(p => (xpByActor[p.actorUuid] ?? 0) < p.xp);
  if (short) return fail("HTVHQ.Error.NotEnoughXp", { actorUuid: short.actorUuid });
  return { ok: true };
}

/** Progress-log entries that charge each payer. */
export function paymentBeats(paidBy) {
  return paidBy.map(p => ({ actorUuid: p.actorUuid, beats: -BEATS_PER_XP * p.xp }));
}

/** Progress-log entries that give XP back, one per actor in first-seen order. */
export function refundBeats(refunds) {
  const byActor = new Map();
  for (const r of refunds) byActor.set(r.actorUuid, (byActor.get(r.actorUuid) ?? 0) + BEATS_PER_XP * r.xp);
  return [...byActor].map(([actorUuid, beats]) => ({ actorUuid, beats }));
}
