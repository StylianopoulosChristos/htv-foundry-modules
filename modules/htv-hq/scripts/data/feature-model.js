import { FEATURE_KINDS, STATUSES } from "../rules/constants.js";

const { StringField, HTMLField, ArrayField, DocumentUUIDField, BooleanField, NumberField, SchemaField } = foundry.data.fields;

/** System data of a Feature item embedded in an HQ. */
export class FeatureModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      kind: new StringField({ required: true, choices: FEATURE_KINDS, initial: "custom" }),
      status: new StringField({ required: true, choices: STATUSES, initial: "installing" }),
      free: new BooleanField({ initial: false }),
      freeFor: new DocumentUUIDField({ type: "Actor", nullable: true, initial: null }),
      paidBy: new ArrayField(new SchemaField({
        actorUuid: new DocumentUUIDField({ type: "Actor" }),
        xp: new NumberField({ required: true, integer: true, min: 1, max: 2, initial: 2 })
      })),
      startedAt: new NumberField({ nullable: true, initial: null }),
      options: new SchemaField({
        dreadPower: new StringField({ required: true, blank: true, initial: "" }),
        hatchLocation: new StringField({ required: true, blank: true, initial: "" }),
        rollBonus: new SchemaField({
          label: new StringField({ required: true, blank: true, initial: "" }),
          value: new NumberField({ required: true, integer: true, initial: 0 })
        })
      }),
      description: new HTMLField({ required: true, blank: true, initial: "" }),
      pageRef: new StringField({ required: true, blank: true, initial: "" })
    };
  }
}
