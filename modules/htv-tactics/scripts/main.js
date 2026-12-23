import { MODULE_ID } from "./rules.js";
import { cardState, flagsOf } from "./card.js";
import { startTactic, joinRole, rollLeader, finishTactic, candidatesFor } from "./actions.js";
import { available, hasTraits, isTacticRoll, openRoll, stampRoll } from "./mta.js";

const TEMPLATES = ["card", "choose"].map(name => `modules/${MODULE_ID}/templates/${name}.hbs`);
const [CARD, CHOOSE] = TEMPLATES;
const { loadTemplates, renderTemplate } = foundry.applications.handlebars;
const t = (key, data) => (data ? game.i18n.format(`HTVTAC.${key}`, data) : game.i18n.localize(`HTVTAC.${key}`));
const signed = n => (n < 0 ? `−${-n}` : `+${n}`);
const resultText = ({ successes, dramatic }) =>
  dramatic ? t("Card.Dramatic") : successes === 1 ? t("Card.Success") : t("Card.Successes", { count: successes });

const report = error => Hooks.onError(MODULE_ID, error, { msg: t("Error.Unexpected"), log: "error", notify: "error" });
let usable;
/** Whether mta's dice window still works the way this module needs. */
const canRoll = () => (usable ??= available());

const deps = () => ({ messages: game.messages, actors: game.actors, resolve: fromUuidSync, hasTraits, openRoll, postCard, postOutcome, choose });

function postCard(card) {
  return ChatMessage.create({
    speaker: { alias: card.leader.name },
    // Shown as it is only while the module is off; otherwise drawCard replaces it.
    content: `<div class="htv-tactic">${foundry.utils.escapeHTML(t("Fallback", { tactic: card.tactic }))}</div>`,
    flags: { [MODULE_ID]: { card } }
  });
}

function postOutcome(outcome, data) {
  return ChatMessage.create({
    speaker: { alias: data.name },
    content: foundry.utils.escapeHTML(t(outcome.worked ? "Outcome.Worked" : "Outcome.Failed", data)),
    flags: { [MODULE_ID]: { outcome } }
  });
}

async function choose({ title, actors, pools }) {
  const content = await renderTemplate(CHOOSE, { actors: actors.map(({ uuid, name }) => ({ uuid, name })), pools });
  return foundry.applications.api.DialogV2.prompt({
    window: { title }, content, rejectClose: false,
    ok: {
      label: "HTVTAC.Choose.Continue",
      callback: (event, { form }) => ({ actor: actors.find(a => a.uuid === form.elements.actor.value), pool: pools[form.elements.pool.value] })
    }
  });
}

/** Run an action from a button: one click at a time, and problems shown as a warning. */
async function run(button, action) {
  button.disabled = true;
  try {
    const result = await action();
    if (!result.ok) ui.notifications.warn(game.i18n.localize(result.reason));
    return result.ok;
  } catch (error) {
    report(error);
    return false;
  } finally {
    button.disabled = false;
  }
}

async function drawCard(message, html) {
  const body = html.querySelector(".htv-tactic");
  if (!body) return;
  const state = cardState(message, game.messages);
  const leader = fromUuidSync(state.leader.uuid);
  const open = !state.leaderRoll && !state.outcome && (await canRoll());
  const leads = !!leader && (game.user.isGM || leader.isOwner);
  body.innerHTML = await renderTemplate(CARD, {
    ...state,
    roles: state.roles.map(role => ({
      ...role,
      rolls: role.rolls.map(r => ({ name: r.name, result: resultText(r), signed: signed(r.dice) })),
      missingText: role.missing && !state.leaderRoll && !state.outcome ? t("Card.Missing", { count: role.missing }) : "",
      canJoin: open && candidatesFor(role, state, game.user, deps()).length > 0,
      joinLabel: t("Card.JoinRole", { role: role.label })
    })),
    signedBonus: signed(state.bonus),
    canLead: leads && open,
    leaderResult: state.leaderRoll ? resultText(state.leaderRoll) : "",
    canFinish: leads && state.leaderRoll && !state.outcome,
    outcomeText: state.outcome ? t(state.outcome.worked ? "Card.Worked" : "Card.Failed") : ""
  });
  const actions = {
    join: button => joinRole(message.id, button.dataset.role, game.user, deps()),
    lead: () => rollLeader(message.id, game.user, deps()),
    worked: () => finishTactic(message.id, true, game.user, deps()),
    failed: () => finishTactic(message.id, false, game.user, deps())
  };
  for (const button of body.querySelectorAll("[data-tactic-action]")) {
    button.addEventListener("click", () => run(button, () => actions[button.dataset.tacticAction](button)));
  }
}

/** A tagged roll or outcome came, changed or went: redraw its card where it is on screen. */
function redraw(message) {
  const { roll, outcome } = flagsOf(message);
  const card = game.messages.get((roll ?? outcome)?.card);
  if (card && document.querySelector(`.message[data-message-id="${card.id}"]`)) ui.chat.updateMessage(card);
}

Hooks.once("init", () => loadTemplates(TEMPLATES));

Hooks.on("renderChatMessageHTML", (message, html) => {
  if (flagsOf(message).card) drawCard(message, html).catch(report);
});

Hooks.once("ready", async () => {
  if (!(await canRoll())) {
    if (game.user.isGM) ui.notifications.warn(t("Warn.Unavailable"), { permanent: true });
    return;
  }
  Hooks.on("preCreateChatMessage", stampRoll);
  for (const event of ["create", "update", "delete"]) Hooks.on(`${event}ChatMessage`, redraw);

  Hooks.on("renderTacticDialogue", (app, [html]) => {
    if (!app.actor?.isOwner || html.querySelector(".htv-tactic-start")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "htv-tactic-start";
    button.textContent = t("Start");
    button.addEventListener("click", async () => {
      if (await run(button, () => startTactic(app.actor, app.item, deps()))) app.close();
    });
    html.prepend(button);
  });

  Hooks.on("renderDiceRollerDialogue", (app, [html]) => {
    if (!isTacticRoll(app)) return;
    const rote = html.querySelector("[name=rote_action]");
    if (!rote) return;
    Object.assign(rote, { checked: false, disabled: true, title: t("NoRote") });
  });
});
