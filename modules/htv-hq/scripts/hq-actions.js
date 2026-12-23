/**
 * What the HQ sheet's buttons and drops do. Every action returns a Result ({ok: true} or {ok: false, reason})
 * and takes a trailing `deps` so it can run against plain fakes in tests.
 */
import { MODULE_ID, BEATS_PER_XP, FEATURE_TYPE, FEATURE_ICONS, PAGE_REFS } from "./rules/constants.js";
import { validateAddFeature, initialStatus, applyAction, loseAll } from "./rules/features.js";
import { validatePayment, paymentBeats, refundBeats } from "./rules/payments.js";
import { linkHunter, unlinkHunter, setMeritAtCreation, readContributors, xpOf, applyBeats, readManagedConditions, applyConditionDiff }
  from "./integration/mta.js";
import { featureData } from "./hq-summary.js";

const ok = { ok: true };
const fail = reason => ({ ok: false, reason });
const defaultDeps = () => ({ actors: game.actors, resolve: globalThis.fromUuidSync });
const featureItems = hq => Array.from(hq.items ?? []).filter(i => i.type === FEATURE_TYPE);
const automationOn = deps => deps.automation ?? game.modules?.get(MODULE_ID)?.api?.automation ?? true;

/** Write progress-log entries, or, with automation off, tell the table to record them by hand. */
async function writeBeats(entries, name, deps) {
  if (!entries.length) return;
  if (!automationOn(deps)) {
    ui.notifications.warn(game.i18n.localize("HTVHQ.Warn.RecordXpManually"));
    return;
  }
  return applyBeats(entries, name, deps.resolve);
}

/** Give payers their XP back, and say so when some of it has nobody to go to. */
async function writeRefund(refunds, feature, op, deps) {
  const entries = refundBeats(refunds);
  const reason = game.i18n.localize(`HTVHQ.Reason.${op}`);
  const result = await writeBeats(entries, game.i18n.format("HTVHQ.Progress.Refund", { feature, reason }), deps);
  const lost = entries.filter(e => result?.skipped.includes(e.actorUuid)).reduce((sum, e) => sum + e.beats, 0);
  if (lost) ui.notifications.warn(game.i18n.format("HTVHQ.Warn.RefundSkipped", { xp: lost / BEATS_PER_XP, feature }));
}

/** Charge every payer. If one can't be charged, the ones already charged are paid back and the error is passed on. */
async function chargePayers(paidBy, feature, deps) {
  const name = game.i18n.format("HTVHQ.Progress.Install", { feature });
  if (!automationOn(deps)) return writeBeats(paymentBeats(paidBy), name, deps);
  const charged = [];
  try {
    for (const share of paidBy) {
      const { skipped } = await writeBeats(paymentBeats([share]), name, deps);
      if (skipped.length) throw new Error(`${share.actorUuid} couldn't be charged`);
      charged.push(share);
    }
  } catch (error) {
    await writeRefund(charged, feature, "failed", deps);
    throw error;
  }
}

/** Whisper to an actor's owning players and the GMs. */
function whisperOwners(actor, text) {
  const recipients = game.users.filter(u => u.isGM || actor.testUserPermission(u, "OWNER")).map(u => u.id);
  return ChatMessage.create({ content: `<p>${foundry.utils.escapeHTML(text)}</p>`, whisper: recipients });
}

export function linkContributor(hq, actor, { atCreation }, user = game.user, deps = defaultDeps()) {
  return linkHunter(actor, hq.uuid, { atCreation, user });
}

export async function unlinkContributor(hq, actorUuid, user = game.user, deps = defaultDeps()) {
  const actor = deps.resolve(actorUuid);
  if (actor && !user.isGM && !actor.isOwner) return fail("HTVHQ.Error.NotOwner");
  if (actor) await unlinkHunter(actor, hq.uuid);
  const manual = hq.system.manualPresent ?? [];
  if (manual.includes(actorUuid)) await hq.update({ "system.manualPresent": manual.filter(u => u !== actorUuid) });
  return ok;
}

export async function setAtCreation(hq, actorUuid, value, user = game.user, deps = defaultDeps()) {
  if (!user.isGM) return fail("HTVHQ.Error.GMOnly");
  const actor = deps.resolve(actorUuid);
  if (actor) await setMeritAtCreation(actor, hq.uuid, value);
  return ok;
}

export async function setManualPresent(hq, actorUuid, present, user = game.user, deps = defaultDeps()) {
  if (!user.isGM && !deps.resolve(actorUuid)?.isOwner) return fail("HTVHQ.Error.NotOwner");
  const manual = hq.system.manualPresent ?? [];
  if (present === manual.includes(actorUuid)) return ok;
  await hq.update({ "system.manualPresent": present ? [...manual, actorUuid] : manual.filter(u => u !== actorUuid) });
  return ok;
}

export async function linkScene(hq, sceneUuid) {
  const scenes = hq.system.linkedScenes ?? [];
  if (!scenes.includes(sceneUuid)) await hq.update({ "system.linkedScenes": [...scenes, sceneUuid] });
  return ok;
}

export async function unlinkScene(hq, sceneUuid) {
  const scenes = hq.system.linkedScenes ?? [];
  if (scenes.includes(sceneUuid)) await hq.update({ "system.linkedScenes": scenes.filter(u => u !== sceneUuid) });
  return ok;
}

/** Add a Feature: a free one is active at once, a paid one charges its payers and starts installing. */
export async function addFeature(hq, request, user = game.user, deps = defaultDeps()) {
  if (hq.system.lost) return fail("HTVHQ.Error.Lost");
  const contributors = readContributors(hq.uuid, deps.actors);
  const features = featureItems(hq).map(featureData);
  const valid = validateAddFeature(request, { contributors, features });
  if (!valid.ok) return valid;
  const ownedUuids = user.isGM ? null : contributors.filter(c => c.actor.isOwner).map(c => c.actorUuid);
  if (request.free && ownedUuids && !ownedUuids.includes(request.freeFor)) return fail("HTVHQ.Error.NotOwner");

  const name = request.name || game.i18n.localize(`HTVHQ.Kind.${request.kind}`);
  const paidBy = request.free ? [] : request.paidBy ?? [];
  if (!request.free) {
    const xpByActor = Object.fromEntries(paidBy.map(p => [p.actorUuid, deps.resolve(p.actorUuid) ? xpOf(deps.resolve(p.actorUuid)) : 0]));
    const payment = validatePayment(paidBy, { xpByActor, ownedUuids });
    if (!payment.ok) return payment;
  }

  const options = { ...request.options };
  if (options.rollBonus && !user.isGM) options.rollBonus = { ...options.rollBonus, value: 0 };
  const [created] = await hq.createEmbeddedDocuments("Item", [{
    type: FEATURE_TYPE,
    name,
    img: FEATURE_ICONS[request.kind],
    system: {
      kind: request.kind,
      status: initialStatus(request),
      free: !!request.free,
      freeFor: request.free ? request.freeFor : null,
      paidBy,
      startedAt: request.free ? null : Date.now(),
      pageRef: PAGE_REFS[request.kind],
      options
    }
  }]);
  if (!created) return fail("HTVHQ.Error.ChargeFailed");
  // Charge last, so a Feature that fails to appear costs nothing.
  try {
    await chargePayers(paidBy, name, deps);
  } catch (error) {
    console.error(`${MODULE_ID} | charging for ${name} failed`, error);
    await hq.deleteEmbeddedDocuments("Item", [created.id]);
    return fail("HTVHQ.Error.ChargeFailed");
  }
  return ok;
}

/** Features with a GM action still being written; a second click on the same Feature is ignored meanwhile. */
const featuresInFlight = new Set();

/** GM-only Feature state changes, with XP refunds where the rules give them. */
export async function featureAction(hq, featureId, op, user = game.user, deps = defaultDeps()) {
  if (!user.isGM) return fail("HTVHQ.Error.GMOnly");
  const key = `${hq.uuid}.${featureId}`;
  if (featuresInFlight.has(key)) return ok;
  featuresInFlight.add(key);
  try {
    const item = featureItems(hq).find(i => i.id === featureId);
    if (!item) return fail("HTVHQ.Error.InvalidTransition");
    const result = applyAction(featureData(item), op);
    if (!result.ok) return result;

    // Write the new state first, so the refund can't be repeated from a stale state.
    if (result.status === null) await hq.deleteEmbeddedDocuments("Item", [featureId]);
    else await hq.updateEmbeddedDocuments("Item", [{ _id: featureId, "system.status": result.status }]);
    await writeRefund(result.refunds, item.name, op, deps);
    return ok;
  } finally {
    featuresInFlight.delete(key);
  }
}

/**
 * The HQ is lost: every Feature is destroyed (paid ones refunded), every "At HQ" Condition goes,
 * and each contributor's players hear that Sanctity of Merits lets them reassign their dots.
 */
export async function markLost(hq, user = game.user, deps = defaultDeps()) {
  if (!user.isGM) return fail("HTVHQ.Error.GMOnly");
  const items = featureItems(hq);
  const { statusUpdates, refunds } = loseAll(items.map(featureData));
  if (statusUpdates.length) {
    await hq.updateEmbeddedDocuments("Item", statusUpdates.map(u => ({ _id: u.id, "system.status": u.status })));
  }
  for (const item of items) await writeRefund(refunds.filter(r => r.featureId === item.id), item.name, "lost", deps);
  await hq.update({ "system.lost": true });
  const conditions = readManagedConditions(hq.uuid, deps.actors);
  await applyConditionDiff({ create: [], update: [], remove: conditions }, hq, deps.resolve);
  const whisper = deps.whisper ?? whisperOwners;
  for (const c of readContributors(hq.uuid, deps.actors)) {
    await whisper(c.actor, game.i18n.format("HTVHQ.Chat.Lost", { hq: hq.name, name: c.actor.name, dots: c.dots }));
  }
  return ok;
}

export async function rebuild(hq, user = game.user, deps = defaultDeps()) {
  if (!user.isGM) return fail("HTVHQ.Error.GMOnly");
  await hq.update({ "system.lost": false });
  return ok;
}

/** Turn the Add Feature dialog's form data into an addFeature request. */
export function featureRequestFromForm(data) {
  const free = data.mode === "free";
  const paidBy = free ? [] : data.split === "1+1"
    ? [{ actorUuid: data.payer1, xp: 1 }, { actorUuid: data.payer2, xp: 1 }]
    : [{ actorUuid: data.payer1, xp: 2 }];
  return {
    kind: data.kind,
    name: data.name?.trim() || undefined,
    free,
    freeFor: free ? data.freeFor : null,
    paidBy,
    options: {
      dreadPower: data.dreadPower ?? "",
      hatchLocation: data.hatchLocation ?? "",
      rollBonus: { label: data.rollBonus?.label ?? "", value: Number(data.rollBonus?.value) || 0 }
    }
  };
}
