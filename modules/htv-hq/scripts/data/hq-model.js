const { StringField, HTMLField, ArrayField, DocumentUUIDField, BooleanField } = foundry.data.fields;

/** System data of an HQ actor. Contributions live on the hunters' Safe Place merits, not here. */
export class HQModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      location: new StringField({ required: true, blank: true, initial: "" }),
      notes: new HTMLField({ required: true, blank: true, initial: "" }),
      linkedScenes: new ArrayField(new DocumentUUIDField({ type: "Scene" })),
      manualPresent: new ArrayField(new DocumentUUIDField({ type: "Actor" })),
      lost: new BooleanField({ initial: false })
    };
  }
}
