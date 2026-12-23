// Generated from shared/catalog.cjs.
import polymorfa from '../../polymorfa.app.mjs';
export default {
  key: "polymorfa-getUsername", name: "Get Username", description: "Gets the username of a Connection and whether a key protects it.",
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
    return this.polymorfa.execute($, "getUsername", input);
  },
};
