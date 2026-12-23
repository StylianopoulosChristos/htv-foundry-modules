const { DialogV2 } = foundry.applications.api;

/**
 * Ask whether a hunter bought into the Safe Place at character creation.
 * `dots` is the rating of the Safe Place the link will use, when the hunter already has one.
 * @returns {Promise<boolean|null>} true/false, or null if the dialog was closed (cancel the link)
 */
export function promptAtCreation(name, dots) {
  const existing = dots === undefined ? "" : `<p>${game.i18n.format("HTVHQ.Dialog.UsesSafePlace", { dots })}</p>`;
  return DialogV2.confirm({
    window: { title: "HTVHQ.Dialog.LinkTitle" },
    content: `${existing}<p>${game.i18n.format("HTVHQ.Dialog.AtCreation", { name: foundry.utils.escapeHTML(name) })}</p>`,
    rejectClose: false
  });
}

/**
 * Ask which Feature to add and how it's paid for.
 * @returns {Promise<object|null>} the expanded form data, or null if cancelled
 */
export async function promptAddFeature({ kinds, eligibleFree, payers, isGM }) {
  const content = await foundry.applications.handlebars.renderTemplate(
    "modules/htv-hq/templates/dialogs/add-feature.hbs", { kinds, eligibleFree, payers, isGM });
  return DialogV2.prompt({
    window: { title: "HTVHQ.AddFeature.Title" },
    position: { width: 460 },
    content,
    ok: {
      label: "HTVHQ.AddFeature.Submit",
      callback: (event, button) => foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(button.form).object)
    },
    rejectClose: false
  });
}

/** Confirm before losing an HQ: it destroys every Feature. */
export function confirmLost(name) {
  return DialogV2.confirm({
    window: { title: "HTVHQ.Dialog.LostTitle" },
    content: `<p>${game.i18n.format("HTVHQ.Dialog.LostConfirm", { name: foundry.utils.escapeHTML(name) })}</p>`,
    rejectClose: false
  });
}

/** Show a failed Result as a notification. */
export function report(result) {
  if (result && !result.ok) ui.notifications.warn(game.i18n.localize(result.reason));
  return result;
}
