# Changelog

## Unreleased

- n8n, Zapier and Pipedream verify the webhook signature over the original
  request body. An existing endpoint without a saved signing secret requires
  reconciliation before the trigger can receive events. Make uses its marker
  check because its webhook interface provides parsed JSON.
- Select Europe or Brazil in the adapter connection to send requests to the
  project's regional Messaging API.

- Rename WhatsApp account inputs, lookups and state triggers to Connections on
  n8n, Make, Zapier and Pipedream, including recipes and generated interfaces.
- Use `connection` event envelopes, `connection.*` lifecycle events,
  `connections:read` and `/platform/connections`. Retired account names have no aliases.
- Keep opaque IDs, destination phone numbers, write idempotency and owned webhook
  cleanup unchanged. This source candidate is not provider publication or acceptance.

## Unreleased

- Separate webhook receiver secrets from public marker/idempotency metadata.
- Remove the Webhook Creation Key field from all triggers. n8n and Pipedream use
  a stored nonce for each activation. Zapier and Make derive a repeatable create
  key, so a retry can replay the original request. Zapier can register a new
  webhook after a confirmed deletion. Make stops for reconciliation when a
  replay refers to a deleted webhook under the same callback.
- Make: detach reads the recorded webhook by ID; unusual URLs on unrelated
  project webhooks no longer break attach.
- Zapier: accept the documented `Http-` prefixed raw request header form.
- n8n Continue On Fail items include `code`, `status`, `requestId` and
  `retryAfter`. Server errors on writes keep the reconcile guidance.
- The n8n inbound handoff recipe derives its subscription key from the workflow ID.
- Preserve definite subscription errors and non-JSON uncertain outcomes;
  normalize callback ownership and native Zapier response headers.
- Keep successful n8n batch items when Continue On Fail is enabled. Require
  saved notification identities before recipe sends and write identities in Zapier.
- Restrict n8n publication dispatch to main and bind its reviewed source receipt.

- First-party source for n8n, Make, Zapier and Pipedream with a common public API
  and SDK contract pin.
- Text/replies, templates, URL/base64 media, reactions, Number/template lookup
  and allowlisted API calls. n8n also maps native binary inputs.
- Owned project-webhook subscriptions for messages, message state, Number state
  and completed calls, with authenticated receivers and stable event identity.
- Explicit recovery for completed/uncertain writes and conservative retry age.
- Contract/generation checks, SDK drift detection and provider release records.

This is development source. No registry publication, provider approval or public
marketplace listing is established. Functions and message-operation lookup are
excluded until their public contracts are accepted.
