import { STATUSES } from "../rules/constants.js";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

export class FeatureSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["htv-hq", "feature-sheet"],
    position: { width: 480, height: 560 },
    window: { resizable: true },
    form: { submitOnChange: true }
  };

  static PARTS = {
    body: { template: "modules/htv-hq/templates/feature-sheet.hbs" }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = this.item;
    const kind = item.system.kind;
    return Object.assign(context, {
      item,
      system: item.system,
      isGM: game.user.isGM,
      kindLabel: game.i18n.localize(`HTVHQ.Kind.${kind}`),
      statusLabel: game.i18n.localize(`HTVHQ.Status.${item.system.status}`),
      statusOptions: Object.fromEntries(STATUSES.map(s => [s, game.i18n.localize(`HTVHQ.Status.${s}`)])),
      isAnathema: kind === "anathema",
      isEscapeHatch: kind === "escapeHatch",
      isCustom: kind === "custom",
      enrichedDescription: await foundry.applications.ux.TextEditor.implementation.enrichHTML(item.system.description, {
        relativeTo: item, secrets: item.isOwner
      })
    });
  }

  /** Status and bonus dice are the GM's to set; drop them from anyone else's submission. */
  _prepareSubmitData(event, form, formData, updateData) {
    const data = super._prepareSubmitData(event, form, formData, updateData);
    if (!game.user.isGM) {
      delete data.system?.status;
      delete data.system?.options?.rollBonus?.value;
    }
    return data;
  }
}
