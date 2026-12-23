// Generated from shared/catalog.cjs.
import polymorfa from '../../polymorfa.app.mjs';
export default {
  key: "polymorfa-checkUsername", name: "Check Username Availability", description: "Checks whether a Connection can use a username and lists available alternatives.",
  version: '0.1.0', type: 'action',
  props: { polymorfa, ...{
  "connection": {
    "type": "string",
    "label": "Connection",
    "optional": false,
    "description": "The exact Connection identifier from Polymorfa. Keep it as a string."
  },
  "username": {
    "type": "string",
    "label": "Username",
    "optional": false,
    "description": "A WhatsApp username, 3 to 35 characters."
  }
} },
  async run({ $ }) {
    const input = Object.fromEntries(["connection","username"].map(key => [key, this[key]]));
    return this.polymorfa.execute($, "checkUsername", input);
  },
};
