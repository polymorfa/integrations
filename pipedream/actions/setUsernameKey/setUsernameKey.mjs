// Generated from shared/catalog.cjs.
import polymorfa from '../../polymorfa.app.mjs';
export default {
  key: "polymorfa-setUsernameKey", name: "Set Username Key", description: "Sets the key people need to find a Connection by its username.",
  version: '0.1.0', type: 'action',
  props: { polymorfa, ...{
  "connection": {
    "type": "string",
    "label": "Connection",
    "optional": false,
    "description": "The exact Connection identifier from Polymorfa. Keep it as a string."
  },
  "newUsernameKey": {
    "type": "string",
    "label": "New Username Key",
    "optional": false,
    "secret": true,
    "description": "4 digits, or 6 uppercase letters and digits. Keep your own copy: the key cannot be read back."
  }
} },
  async run({ $ }) {
    const input = Object.fromEntries(["connection","newUsernameKey"].map(key => [key, this[key]]));
    return this.polymorfa.execute($, "setUsernameKey", input);
  },
};
