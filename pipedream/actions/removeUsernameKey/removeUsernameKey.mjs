// Generated from shared/catalog.cjs.
import polymorfa from '../../polymorfa.app.mjs';
export default {
  key: "polymorfa-removeUsernameKey", name: "Remove Username Key", description: "Removes the key that protects the username of a Connection.",
  version: '0.1.0', type: 'action',
  props: { polymorfa, ...{
  "connection": {
    "type": "string",
    "label": "Connection",
    "optional": false,
    "description": "The exact Connection identifier from Polymorfa. Keep it as a string."
  }
} },
  async run({ $ }) {
    const input = Object.fromEntries(["connection"].map(key => [key, this[key]]));
    return this.polymorfa.execute($, "removeUsernameKey", input);
  },
};
