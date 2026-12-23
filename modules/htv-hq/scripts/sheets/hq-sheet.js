import { MODULE_ID, HQ_TYPE, MAX_RATING, STATUSES, BOOK_KINDS } from "../rules/constants.js";
import { availableActions } from "../rules/features.js";
import { rollSpec } from "../rules/modifiers.js";
import { rollFeature } from "../feature-rolls.js";
import { rollPrompts } from "./roll-prompts.js";
import { summarizeHQ, featureData } from "../hq-summary.js";
import { xpOf, linkProblem, unusedSafePlace } from "../integration/mta.js";
import { linkContributor, unlinkContributor, setAtCreation, setManualPresent, linkScene, unlinkScene, addFeature, featureAction, featureRequestFromForm,
  markLost, rebuild } from "../hq-actions.js";
import { promptAtCreation, promptAddFeature, confirmLost, report } from "./dialogs.js";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;
const TEMPLATES = "modules/htv-hq/templates/hq-sheet";

export class HQSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["htv-hq", "hq-sheet"],
    position: { width: 640, height: 620 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      unlinkHunter: HQSheet.#onUnlinkHunter,
      togglePresent: HQSheet.#onTogglePresent,
      toggleAtCreation: HQSheet.#onToggleAtCreation,
      removeScene: HQSheet.#onRemoveScene,
      addFeature: HQSheet.#onAddFeature,
      featureAction: HQSheet.#onFeatureAction,
      openFeature: HQSheet.#onOpenFeature,
      rollFeature: HQSheet.#onRollFeature,
      markLost: HQSheet.#onMarkLost,
      rebuild: HQSheet.#onRebuild
    }
  };

  static PARTS = {
    header: { template: `${TEMPLATES}/header.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    overview: { template: `${TEMPLATES}/overview.hbs`, scrollable: [""] },
    features: { template: `${TEMPLATES}/features.hbs`, scrollable: [""] },
    notes: { template: `${TEMPLATES}/notes.hbs` }
  };

  static TABS = {
    primary: {
      tabs: [{ id: "overview" }, { id: "features" }, { id: "notes" }],
      initial: "overview",
      labelPrefix: "HTVHQ.Tab"
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const summary = summarizeHQ(actor);
    const isGM = game.user.isGM;
    const manual = actor.system.manualPresent ?? [];
    const contributors = summary.contributors.map(c => ({
      uuid: c.actorUuid,
      name: c.actor.name,
      img: c.actor.img,
      dotsText: "●".repeat(Math.max(0, c.dots)),
      atCreation: c.atCreation,
      present: summary.present.includes(c.actorUuid),
      manual: manual.includes(c.actorUuid),
      canChange: isGM || c.actor.isOwner
    }));
    const presentNames = contributors.filter(c => c.present).map(c => c.name);
    return Object.assign(context, {
      actor,
      system: actor.system,
      isGM,
      summary,
      contributors,
      featureGroups: this.#featureGroups(summary, isGM),
      ratingPips: Array.from({ length: MAX_RATING }, (_, i) => i < summary.rating),
      scenes: (actor.system.linkedScenes ?? []).map(uuid => {
        const scene = fromUuidSync(uuid);
        return { uuid, name: scene?.name, missing: !scene };
      }),
      presentNow: presentNames.length && !actor.system.lost
        ? game.i18n.format(summary.rating ? "HTVHQ.PresentNow" : "HTVHQ.PresentNowNoBonus", { names: presentNames.join(", "), bonus: summary.rating })
        : game.i18n.localize("HTVHQ.NobodyPresent"),
      enrichedNotes: await foundry.applications.ux.TextEditor.implementation.enrichHTML(actor.system.notes, {
        relativeTo: actor, secrets: actor.isOwner
      })
    });
  }

  #featureGroups(summary, isGM) {
    const nameOf = uuid => fromUuidSync(uuid)?.name ?? game.i18n.localize("HTVHQ.Unknown");
    const automation = !!game.modules.get(MODULE_ID)?.api?.automation;
    const rollButton = item => {
      const spec = automation && !this.actor.system.lost ? rollSpec(featureData(item), summary.rating) : null;
      if (!spec || (spec.mode !== "hunter" && !isGM)) return null;
      return { label: game.i18n.localize(`HTVHQ.RollButton.${item.system.kind}`) };
    };
    const describe = item => {
      const s = item.system;
      return {
        roll: rollButton(item),
        id: item.id,
        name: item.name,
        img: item.img,
        kindLabel: game.i18n.localize(`HTVHQ.Kind.${s.kind}`),
        payment: s.free
          ? game.i18n.format("HTVHQ.FreeFor", { name: nameOf(s.freeFor) })
          : s.paidBy.map(p => game.i18n.format("HTVHQ.PaidBy", { xp: p.xp, name: nameOf(p.actorUuid) })).join(", "),
        since: s.status === "installing" && s.startedAt
          ? game.i18n.format("HTVHQ.Since", { date: new Date(s.startedAt).toLocaleDateString() }) : "",
        actions: isGM ? availableActions(featureData(item)).map(op => ({ op, label: game.i18n.localize(`HTVHQ.Op.${op}`) })) : []
      };
    };
    return STATUSES
      .map(status => ({ status, label: game.i18n.localize(`HTVHQ.Status.${status}`), features: summary.features[status].map(describe) }))
      .filter(group => group.features.length);
  }

  /** What the Add Feature dialog may offer this user. */
  #addFeatureChoices() {
    const summary = summarizeHQ(this.actor);
    const isGM = game.user.isGM;
    const taken = new Set([...summary.features.installing, ...summary.features.active, ...summary.features.damaged].map(i => i.system.kind));
    const mine = summary.contributors.filter(c => isGM || c.actor.isOwner);
    return {
      isGM,
      kinds: [...BOOK_KINDS.filter(k => !taken.has(k)), "custom"].map(value => ({ value, label: game.i18n.localize(`HTVHQ.Kind.${value}`) })),
      eligibleFree: mine.filter(c => summary.eligibleFree.includes(c.actorUuid)).map(c => ({ uuid: c.actorUuid, name: c.actor.name })),
      payers: mine.map(c => ({ uuid: c.actorUuid, label: game.i18n.format("HTVHQ.PayerLabel", { name: c.actor.name, xp: xpOf(c.actor) }) }))
    };
  }

  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    if (context.tabs?.[partId]) context.tab = context.tabs[partId];
    return context;
  }

  async _onDropDocument(event, document) {
    if (!this.isEditable) return null;
    if (document.documentName === "Scene") {
      await linkScene(this.actor, document.uuid);
      return document;
    }
    return super._onDropDocument(event, document);
  }

  /** Items never land on an HQ by drag-and-drop: Features come only through Add Feature, merits stay on hunters. */
  async _onDropItem(event, item) {
    return null;
  }

  async _onDropActor(event, actor) {
    if (!this.isEditable || actor.type === HQ_TYPE || actor.uuid === this.actor.uuid) return null;
    if (summarizeHQ(this.actor).contributors.some(c => c.actorUuid === actor.uuid)) return null;
    const problem = linkProblem(actor, game.user);
    if (problem) {
      report({ ok: false, reason: problem });
      return null;
    }
    const atCreation = await promptAtCreation(actor.name, unusedSafePlace(actor)?.system.rating);
    if (atCreation === null) return null;
    report(await linkContributor(this.actor, actor, { atCreation }));
    this.render();
    return actor;
  }

  static async #onUnlinkHunter(event, target) {
    report(await unlinkContributor(this.actor, target.closest("[data-actor-uuid]").dataset.actorUuid));
    this.render();
  }

  static async #onTogglePresent(event, target) {
    const uuid = target.closest("[data-actor-uuid]").dataset.actorUuid;
    report(await setManualPresent(this.actor, uuid, !(this.actor.system.manualPresent ?? []).includes(uuid)));
  }

  static async #onToggleAtCreation(event, target) {
    const row = target.closest("[data-actor-uuid]");
    report(await setAtCreation(this.actor, row.dataset.actorUuid, row.dataset.atCreation !== "true"));
    this.render();
  }

  static async #onRemoveScene(event, target) {
    await unlinkScene(this.actor, target.closest("[data-scene-uuid]").dataset.sceneUuid);
  }

  static async #onAddFeature() {
    const data = await promptAddFeature(this.#addFeatureChoices());
    if (!data) return;
    report(await addFeature(this.actor, featureRequestFromForm(data)));
  }

  static async #onFeatureAction(event, target) {
    const featureId = target.closest("[data-feature-id]").dataset.featureId;
    report(await featureAction(this.actor, featureId, target.dataset.op));
  }

  static async #onRollFeature(event, target) {
    const item = this.actor.items.get(target.closest("[data-feature-id]").dataset.featureId);
    if (item) report(await rollFeature(this.actor, item, game.user, rollPrompts));
  }

  static async #onMarkLost() {
    if (await confirmLost(this.actor.name)) report(await markLost(this.actor));
  }

  static async #onRebuild() {
    report(await rebuild(this.actor));
  }

  static #onOpenFeature(event, target) {
    this.actor.items.get(target.closest("[data-feature-id]").dataset.featureId)?.sheet.render(true);
  }
}
