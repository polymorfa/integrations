# Polymorfa for Zapier

The native integration source passes local schema validation. No Zapier app has
been registered, uploaded, promoted or listed by this repository.

Use a restricted project token and its project UUID. Connection testing requires
`connections:read`. Sends/reactions require `messages:write`, template lookup
`templates:read`, username lookup `contacts:read`, the username of a Connection
`profile:read` and `profile:write`, and REST Hook lifecycle `webhooks:read` plus `webhooks:manage`.

Actions preserve the public Polymorfa response envelope. A 202 response is an
admission receipt, not a delivered-message receipt. Map opaque IDs as strings.
Keep the same business idempotency key and saved write-start timestamp on retry.
No automatic replacement write is made after completion or an unknown outcome.

A WhatsApp username limit fails the step with a readable error. The adapter does
not ask Zapier to replay it. Username keys use password fields and stay out of
the HTTP logs. Check how Zap history shows the field during acceptance.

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

If a webhook exists but its signing secret is unavailable, activation stops.
Check the project, region, callback and event filters in Polymorfa before
removing the owned endpoint, then activate the trigger to create a new one.
This also applies to existing triggers after a signing-secret rotation.
For an uncertain create with no confirmed endpoint, reconcile it before
starting over.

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
