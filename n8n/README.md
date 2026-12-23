# Polymorfa for n8n

Development source for the Polymorfa action and trigger nodes. This package has
not been published or verified by n8n. Do not treat an npm name or this source as
a marketplace listing.

The node sends text/replies, templates, image/video/file/voice media and reactions;
lists Connections/templates; finds a person by username; manages the username of
a Connection; and makes allowlisted public API calls. It is usable as
an AI tool. The trigger receives project-wide message, Connection-state, username-change and
completed call events. Functions and asynchronous operation reads are not exposed yet.

Build from this repository's root using the instructions in `MAINTAINING.md`.
Then pack the workspace for a controlled development installation:

```sh
npm pack --workspace n8n-nodes-polymorfa
```

Create a **Polymorfa API** credential with a restricted project token and project
UUID. The credential test and Connection picker need `connections:read`; sends and
reactions need `messages:write`; template lookup needs `templates:read`.
Username lookup needs `contacts:read`; reading and changing the username of a
Connection need `profile:read` and `profile:write`.
Triggers also need `webhooks:read` and `webhooks:manage`.

For every write, map a stable **Idempotency Key** and **Write Started At** ISO
timestamp from the saved business event. Preserve both during retries. The
adapter refuses writes older than 23 hours. Recover the first result or
reconcile the effect before starting a different write. `idempotency_completed`
does not contain the original message ID.

Set **Recipient Type** to **WhatsApp Username** to send to a username. The
**Username Key** field then appears. n8n masks it but saves it with the workflow,
so use an expression that reads it from a protected source if others can open or
export the workflow. Username changes take no Idempotency Key.

Media accepts HTTPS URLs, base64 or a named n8n binary input field. The connector
caps decoded bytes at 4 MiB. Provider/API bounds can be lower. IDs remain strings.

With **Continue On Fail** enabled, successful batch items keep their results and
failed items return an error paired to the original input. Later items continue.
Failed items carry `error` (a readable message), `code`, and when present
`status`, `requestId` and `retryAfter` (seconds). Branch on `code`, for example
`idempotency_completed` or `outcome_unknown`. Use the saved write identity when
handling an error; do not replay successful items with new keys.

Give each trigger a unique, stable **Subscription Key**. The node registers a
new webhook on each activation and keeps its creation state in workflow static
data, so test listening, deactivation and reactivation need no extra field.
Webhook subscriptions are project-wide. Filtering a workflow after receipt does
not prevent disclosure to n8n. Dedupe by event `id` before downstream effects;
repeated delivery is possible. Delete/disable the owned webhook before revoking its credential.

Select the project's region, Europe or Brazil, in the connection. The adapter
sends requests to that region's Messaging API under `/v1`.

The trigger checks its marker header and verifies `X-Webhook-Signature`, the
HMAC-SHA256 of the original JSON body. It uses the verified bytes for the event
and rejects deliveries with missing or invalid verification data. The trigger
saves the one-time signing secret from webhook creation in workflow static data.

If a webhook exists but its signing secret is unavailable, activation stops.
Check the project, region, callback and event filters in Polymorfa before
removing the owned endpoint, then activate the trigger to create a new one.
This also applies to existing triggers after a signing-secret rotation.
For an uncertain create with no confirmed endpoint, reconcile it before
starting over.

n8n executes your workflow under its own hosting and retention settings. Choosing
a Polymorfa EU or Brazil region does not place n8n's processing in that region.
Test with synthetic data and check the platform's logs before release.
