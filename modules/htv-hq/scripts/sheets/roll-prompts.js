/** The Foundry dialogs and chat card behind rollFeature's `prompts`. */
import { monsterChoices } from "../rules/labels.js";
import { TRAIT_CHOICES, traitLabel } from "../integration/mta.js";

const { DialogV2 } = foundry.applications.api;
const render = (path, data) => foundry.applications.handlebars.renderTemplate(`modules/htv-hq/templates/${path}`, data);
const formData = button => foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(button.form).object);
const options = (paths, selected) => paths.map(value => ({ value, label: traitLabel(value), selected: value === selected }));

function pick(title, label, entries) {
  return render("dialogs/pick.hbs", { label, entries }).then(content => DialogV2.prompt({
    window: { title }, content, rejectClose: false,
    ok: { label: "HTVHQ.Roll.Continue", callback: (event, button) => formData(button).value }
  }));
}

export const rollPrompts = {
  chooseHunter(candidates) {
    return pick("HTVHQ.Roll.ChooseHunter", "HTVHQ.Roll.Hunter", candidates.map(c => ({ value: c.uuid, label: c.name })));
  },

  async chooseTraits(spec, actor) {
    const content = await render("dialogs/hunter-roll.hbs", {
      name: actor.name,
      bonus: spec.diceBonus < 0 ? `−${-spec.diceBonus}` : `+${spec.diceBonus}`,
      choices: spec.choices?.map((pair, index) => ({ value: index, label: pair.map(traitLabel).join(" + ") })),
      attributes: options(TRAIT_CHOICES.attributes, spec.defaultTraits?.[0]),
      skills: options(TRAIT_CHOICES.skills, spec.defaultTraits?.[1]),
      lockSkill: spec.lockSkill,
      lockedSkill: spec.lockSkill ? traitLabel(spec.defaultTraits[1]) : ""
    });
    return DialogV2.prompt({
      window: { title: "HTVHQ.Roll.ChooseTraits" }, content, rejectClose: false,
      ok: {
        label: "HTVHQ.Roll.Roll",
        callback: (event, button) => {
          const data = formData(button);
          if (spec.choices) return spec.choices[Number(data.choice)];
          return [data.attribute, spec.lockSkill ? spec.defaultTraits[1] : data.skill];
        }
      }
    });
  },

  async enterPool() {
    const content = await render("dialogs/pool-roll.hbs", {});
    return DialogV2.prompt({
      window: { title: "HTVHQ.Roll.EnterPool" }, content, rejectClose: false,
      ok: { label: "HTVHQ.Roll.Roll", callback: (event, button) => Math.max(0, Number(formData(button).pool) || 0) }
    });
  },

  async chooseMonster() {
    const entries = monsterChoices({
      selected: (canvas?.tokens?.controlled ?? []).map(token => token.document),
      tokens: game.scenes.active?.tokens.contents ?? [],
      actors: game.actors.contents
    }, name => game.i18n.format("HTVHQ.Roll.Selected", { name }));
    const uuid = await pick("HTVHQ.Roll.ChooseMonster", "HTVHQ.Roll.Monster", entries);
    return uuid ? fromUuidSync(uuid) : null;
  },

  chooseTilt() {
    return DialogV2.wait({
      window: { title: "HTVHQ.Roll.ChooseTilt" },
      content: `<p>${game.i18n.localize("HTVHQ.Roll.ChooseTiltHint")}</p>`,
      buttons: [
        { action: "immobilized", label: "HTVHQ.Tilt.immobilized", default: true },
        { action: "stunned", label: "HTVHQ.Tilt.stunned" }
      ],
      rejectClose: false
    });
  },

  async postCard(card) {
    const data = { speaker: { alias: card.hq }, content: await render("chat/feature-card.hbs", card) };
    if (card.gmRoll) ChatMessage.applyMode(data, game.settings.get("core", "messageMode"));
    return ChatMessage.create(data);
  }
};
