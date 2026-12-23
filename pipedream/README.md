# Polymorfa for Pipedream

Connect-compatible component source for a dedicated Polymorfa app record. No app
record has been requested and no registry PR has been submitted. The app slug
`polymorfa` is the requested identifier; its actual assignment is provider-owned.

The requested custom authentication fields are `api_key` (a secret project token)
`project_id` (its project UUID), and `region` (`eu` or `br`). Verify credentials through
`GET /v1/connections?projectId=...` with the accepted `Polymorfa-Version`.
This needs `connections:read`. Restrict each connection's remaining scopes to its
actions and hooks: `contacts:read` for username lookup, `profile:read` and
`profile:write` for the username of a Connection. Username keys are secret props. Never use dashboard cookies or client-token impersonation.

Each native action uses `polymorfa.app.mjs` and the provider's Axios helper with
redirects disabled. Each source owns its hook ID, authenticates the per-source
verifier and emits the public event envelope with `id` as its native dedupe key.
Confirm lifecycle, log redaction, Connect actions/events and MCP tools on the real
assigned app record before acceptance.

Select the project's region, Europe or Brazil, in the connection. The adapter
sends requests to that region's Messaging API under `/v1`.

The trigger checks its marker header and verifies `X-Webhook-Signature`, the
HMAC-SHA256 of the original JSON body. It uses the verified bytes for the event
and rejects deliveries with missing or invalid verification data. The trigger
saves the one-time signing secret from webhook creation in the source’s private service database.

If a webhook exists but its signing secret is unavailable, activation stops.
Check the project, region, callback and event filters in Polymorfa before
removing the owned endpoint, then activate the trigger to create a new one.
This also applies to existing triggers after a signing-secret rotation.
For an uncertain create with no confirmed endpoint, reconcile it before
starting over.

The signature is checked against `event.bodyRaw`. A delivery without it is
rejected. This field name comes from Pipedream's HTTP source documentation and is
not in the installed `@pipedream/platform` types; confirm it on a real source.

After the provider creates the app directory, prepare the contribution under its
registry conventions, retain MIT attribution and submit the components for review.
An unmerged contribution is not marketplace or Connect availability. No purchase
or embedding of Pipedream Connect is implied by listing Polymorfa as an app.

Examples target Connect action/tool/event use. Do not create recipes around the
Workflows builder scheduled to retire on March 31, 2027.

Pipedream processing has its own residency and retention. Do not imply that a
Polymorfa EU/Brazil Connection places external component execution in that region.
