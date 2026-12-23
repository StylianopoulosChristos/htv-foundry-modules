/**
 * Keeps each present contributor's "At HQ" Condition in step with the HQ, refreshes open HQ sheets,
 * and posts the combat reminder. Only the active GM's client writes anything.
 */
import { MODULE_ID, HQ_TYPE } from "./rules/constants.js";
import { diffConditions } from "./rules/presence.js";
import { summarizeHQ } from "./hq-summary.js";
import { readManagedConditions, applyConditionDiff, conditionName, referencedHQs, unlinkHunter, isMeritItem } from "./integration/mta.js";

const worldDeps = () => ({ actors: game.actors, activeScene: game.scenes.active ?? null, resolve: fromUuidSync });
export const isWriter = () => !!game.users.activeGM?.isSelf;
const automationOn = () => !!game.modules.get(MODULE_ID)?.api?.automation;
const hqActors = () => game.actors.filter(a => a.type === HQ_TYPE);

/** Bring one HQ's managed Conditions in line with who is present right now. */
export async function syncHQ(hq, { actors, activeScene, resolve } = worldDeps()) {
  const summary = summarizeHQ(hq, { actors, activeScene });
  const diff = diffConditions({
    present: summary.present,
    rating: summary.rating,
    lost: !!hq.system.lost,
    existing: readManagedConditions(hq.uuid, actors),
    name: conditionName(hq)
  });
  await applyConditionDiff(diff, hq, resolve);
}

/** Sync each HQ in turn; one HQ failing is logged and doesn't stop the rest. */
export async function syncHQs(hqs, deps = worldDeps()) {
  for (const hq of hqs) {
    try {
      await syncHQ(hq, deps);
    } catch (error) {
      console.error(`htv-hq | presence sync failed for ${hq.name}`, error);
    }
  }
}

/**
 * Wrap an async job so runs never overlap: a call made while a run is in flight
 * schedules exactly one more run after it, however many calls arrive meanwhile.
 */
export function serialize(job) {
  let running = null;
  let again = false;
  return () => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await job();
      } while (again);
    })().finally(() => { running = null; });
    return running;
  };
}

export const syncAllHQs = serialize(async () => {
  if (!isWriter() || !automationOn()) return;
  await syncHQs(hqActors());
});

let debouncedSync;
export function requestSync() {
  debouncedSync ??= foundry.utils.debounce(() => syncAllHQs(), 100);
  debouncedSync();
}

/** Remove what a deleted HQ left on its hunters: managed Conditions and merit tags. */
export async function cleanupDeletedHQ(hqUuid, { actors, resolve } = worldDeps()) {
  const existing = readManagedConditions(hqUuid, actors);
  await applyConditionDiff({ create: [], update: [], remove: existing }, { uuid: hqUuid, name: "" }, resolve);
  for (const actor of actors) await unlinkHunter(actor, hqUuid);
}

/** Clean up after HQs deleted while no GM was online. An HQ that is there but failed to load keeps its links. */
export async function cleanupMissingHQs(deps = worldDeps()) {
  for (const uuid of referencedHQs(deps.actors)) {
    const id = /^Actor\.(\w+)$/.exec(uuid)?.[1];
    if (!id || deps.resolve(uuid) || deps.actors.invalidDocumentIds?.has(id)) continue;
    await cleanupDeletedHQ(uuid, deps);
  }
}

/** For a combat starting on `sceneUuid`: which HQs to remind about, and who is present at each. */
export function noSurpriseNotes(sceneUuid, hqs, { actors, activeScene }) {
  const notes = [];
  for (const hq of hqs) {
    if (hq.system.lost || !(hq.system.linkedScenes ?? []).includes(sceneUuid)) continue;
    const summary = summarizeHQ(hq, { actors, activeScene });
    const names = summary.contributors.filter(c => summary.present.includes(c.actorUuid)).map(c => c.actor.name);
    if (names.length) notes.push({ hq: hq.name, names: names.join(", ") });
  }
  return notes;
}

export function noSurpriseMessage(note) {
  return { speaker: { alias: note.hq }, content: `<p>${foundry.utils.escapeHTML(game.i18n.format("HTVHQ.Chat.NoSurprise", note))}</p>` };
}

export function rerenderHQSheets() {
  for (const app of foundry.applications.instances.values()) {
    if (app.document?.type === HQ_TYPE && app.rendered) app.render();
  }
}

function refresh() {
  requestSync();
  rerenderHQSheets();
}

/** Item changes that can change who holds which "At HQ" Condition, including the managed Conditions themselves. */
export const touchesHQ = item => isMeritItem(item) || item.parent?.type === HQ_TYPE || !!item.flags?.[MODULE_ID]?.managed;

export function registerPresenceSync() {
  Hooks.on("canvasReady", refresh);
  Hooks.on("updateScene", (scene, changes) => { if ("active" in changes) refresh(); });
  Hooks.on("createToken", refresh);
  Hooks.on("deleteToken", refresh);
  Hooks.on("updateActor", actor => { if (actor.type === HQ_TYPE) refresh(); });
  for (const hook of ["createItem", "updateItem", "deleteItem"]) {
    Hooks.on(hook, item => { if (touchesHQ(item)) refresh(); });
  }
  Hooks.on("deleteActor", async actor => {
    if (actor.type === HQ_TYPE && isWriter()) await cleanupDeletedHQ(actor.uuid);
    rerenderHQSheets();
  });
  Hooks.on("combatStart", async combat => {
    if (!isWriter() || !combat.scene) return;
    for (const note of noSurpriseNotes(combat.scene.uuid, hqActors(), worldDeps())) {
      await ChatMessage.create(noSurpriseMessage(note));
    }
  });
}
