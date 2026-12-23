import { MODULE_ID, HQ_TYPE, FEATURE_TYPE, HQ_ICON } from "./rules/constants.js";
import { HQModel } from "./data/hq-model.js";
import { FeatureModel } from "./data/feature-model.js";
import { HQSheet } from "./sheets/hq-sheet.js";
import { FeatureSheet } from "./sheets/feature-sheet.js";
import { checkCapabilities } from "./integration/mta.js";
import { registerPresenceSync, requestSync, cleanupMissingHQs, isWriter } from "./presence-sync.js";

Hooks.once("init", () => {
  Object.assign(CONFIG.Actor.dataModels, { [HQ_TYPE]: HQModel });
  Object.assign(CONFIG.Item.dataModels, { [FEATURE_TYPE]: FeatureModel });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, HQSheet, {
    types: [HQ_TYPE], makeDefault: true, label: "HTVHQ.Sheet.HQ"
  });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, MODULE_ID, FeatureSheet, {
    types: [FEATURE_TYPE], makeDefault: true, label: "HTVHQ.Sheet.Feature"
  });
});

Hooks.once("ready", async () => {
  const capabilities = await checkCapabilities();
  game.modules.get(MODULE_ID).api = { automation: capabilities.ok };
  if (!capabilities.ok && game.user.isGM) {
    ui.notifications.warn(game.i18n.format("HTVHQ.Warn.AutomationOff", { missing: capabilities.missing.join(", ") }), { permanent: true });
  }
  registerPresenceSync();
  requestSync();
  if (isWriter()) await cleanupMissingHQs();
});

Hooks.on("preCreateActor", (actor, data) => {
  if (actor.type === HQ_TYPE && (!data.img || data.img === CONST.DEFAULT_TOKEN)) actor.updateSource({ img: HQ_ICON });
});
