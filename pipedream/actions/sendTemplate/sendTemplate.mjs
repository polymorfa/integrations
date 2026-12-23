// Generated from shared/catalog.cjs.
import polymorfa from '../../polymorfa.app.mjs';
export default {
  key: "polymorfa-sendTemplate", name: "Send Template", description: "Sends a template with its approved name and language.",
  version: '0.1.0', type: 'action',
  props: { polymorfa, ...{
  "connection": {
    "type": "string",
    "label": "Connection",
    "optional": false,
    "description": "The exact Connection identifier from Polymorfa. Keep it as a string."
  },
  "recipientType": {
    "type": "string",
    "label": "Recipient Type",
    "optional": false,
    "default": "phoneNumber",
    "options": [
      {
        "value": "phoneNumber",
        "label": "Phone Number"
      },
      {
        "value": "id",
        "label": "Conversation ID"
      },
      {
        "value": "bsuid",
        "label": "Business-scoped User ID"
      },
      {
        "value": "username",
        "label": "WhatsApp Username"
      }
    ]
  },
  "recipient": {
    "type": "string",
    "label": "Recipient",
    "optional": false,
    "description": "Use an international phone number including +, a conversation ID, a business-scoped user ID, or a WhatsApp username. A username needs a Linked Devices Connection. Save the conversation ID from the result for later messages, because usernames can change."
  },
  "usernameKey": {
    "type": "string",
    "label": "Username Key",
    "optional": true,
    "secret": true,
    "description": "Only for a WhatsApp username that its owner protects with a key: 4 digits, or 6 uppercase letters and digits. Ignored for other recipient types."
  },
  "templateName": {
    "type": "string",
    "label": "Template Name",
    "optional": false
  },
  "language": {
    "type": "string",
    "label": "Template Language",
    "optional": false,
    "description": "The exact language code for the selected template."
  },
  "components": {
    "type": "string",
    "label": "Template Components",
    "optional": true,
    "description": "JSON array matching the template definition.",
    "default": "[]"
  },
  "idempotencyKey": {
    "type": "string",
    "label": "Idempotency Key",
    "optional": false,
    "description": "Required for writes. Map a stable business key unique to this write. Preserve it across retries."
  },
  "writeCreatedAt": {
    "type": "string",
    "label": "Write Started At",
    "optional": false,
    "description": "Required for writes. ISO timestamp saved when this logical write first began. Preserve it across retries; writes at least 55 minutes old require reconciliation."
  }
} },
  async run({ $ }) {
    const input = Object.fromEntries(["connection","recipientType","recipient","usernameKey","templateName","language","components","idempotencyKey","writeCreatedAt"].map(key => [key, this[key]]));
    return this.polymorfa.execute($, "sendTemplate", input);
  },
};
