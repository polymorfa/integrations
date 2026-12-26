# Polymorfa for Zapier

The native integration source passes local schema validation. No Zapier app has
been registered, uploaded, promoted or listed by this repository.

Use a restricted project token and its project UUID. Connection testing requires
`connections:read`. Sends/reactions require `messages:write`, template lookup
`templates:read`, and REST Hook lifecycle `webhooks:read` plus `webhooks:manage`.

Actions preserve the public Polymorfa response envelope. A 202 response is an
admission receipt, not a delivered-message receipt. Map opaque IDs as strings.
Keep the same business idempotency key and saved write-start timestamp on retry.
No automatic replacement write is made after completion or an unknown outcome.

REST Hooks register their own project-wide endpoint and delete only that endpoint.
Use a unique subscription key for each Zap. The editor sample is labelled
synthetic and reads no hosted customer history. Test the real subscription,
samples, delivery, dedupe, cleanup, rotation and provider log redaction before
requesting public review. Provider acceptance of the synthetic sample path is
still required.

The receiver reads `bundle.rawRequest.headers`. Zapier's bundle documentation
says those headers, other than Content-Type and Content-Length, arrive with an
`Http-` prefix in Camel-Case. The receiver accepts that form or the plain name,
exactly once. Confirm it on a real REST Hook delivery before review.

Select the project's region, Europe or Brazil, in the connection. The adapter
sends requests to that region's Messaging API under `/v1`.

The trigger checks its marker header and verifies `X-Webhook-Signature`, the
HMAC-SHA256 of the original JSON body. It uses the verified bytes for the event
and rejects deliveries with missing or invalid verification data. The trigger
saves the one-time signing secret from webhook creation as authenticated ciphertext in Zapier subscription data. The adapter uses the
project token to protect the secret because Zapier may include the subscription
record in diagnostics.

Keep the same subscription key for a trigger, including when you retry its
activation. The adapter derives a repeatable create key from the callback,
project, region, event group, provider and subscription key, using the
connection's project token. If the create response is lost and the new webhook
is not listed yet, a retry with the same values sends the same key. Within the
API's 24-hour idempotency period, that replays the original request instead of
creating another webhook.

If a replay returns a webhook owned by this trigger and a direct lookup confirms
it was deleted, the adapter derives a new key from the deleted webhook's ID and
registers a new webhook. It follows a limited number of deleted webhooks, then
stops for reconciliation.

Zapier needs the one-time signing secret from the create response. If a live
webhook exists without its saved secret, activation stops. Check the project,
region, callback and event filters in Polymorfa before removing the owned
webhook, then activate the trigger again. This also applies to existing triggers
after a signing-secret rotation.

The signature is checked against `bundle.rawRequest.content`. If Zapier does not
provide the raw body, or does not pass `subscribeData` to `perform`, every delivery
is rejected. Confirm both on a real REST Hook delivery before review.

Validate without contacting Zapier's style service:

```sh
npm run validate:zapier
```

Public listing needs a Polymorfa-controlled publisher, a company-domain admin,
public setup docs, native test Zaps and an authorized support test account.
Record the approved Beta/Public status and actual directory URL. Do not submit a
duplicate app or promote a version merely because local validation passes.

Zapier has its own execution, retention and billing. Its processing location is
separate from the Polymorfa region selected for a Connection.
