# Polymorfa integrations

First-party integrations for n8n, Make, Zapier and Pipedream.

This repository is under development. Source availability does not mean an app
has been published, approved or listed in a provider's marketplace. Provider
release evidence is recorded in `releases/`.

The integrations follow the same public API contract as the Polymorfa SDKs.
Actions select the WhatsApp account with `connection`. Connection lookup uses
`/v1/connections` and `connections:read`; state triggers receive
`connection.status`, `connection.connected` and `connection.logged_out` in a
`connection` envelope. IDs stay strings. Credential connections in each workflow
platform still hold that platform's authentication settings.

Send actions accept a WhatsApp username as the recipient, with an optional
username key. Other actions find a person by username and manage the username of
a Connection. All of them need a Linked Devices Connection. Sending to a username
and managing one also need usernames to be available to the team. A
`permission_denied` error means the token lacks the scope or usernames are not
available.

| Action | Scope |
| --- | --- |
| Find Person by Username | `contacts:read` |
| Get Username, Check Username Availability | `profile:read` |
| Set Username, Remove Username, Set Username Key, Remove Username Key | `profile:write` |

A username can change owner. Save the conversation ID from the first result and
use it for later messages. A username key is a credential: enter it only in the
Username Key field. Find Person by Username has no key field because the API
takes that key in the URL. For a protected username it returns `keyRequired`.
Send to the username with its key instead.

They use each platform's own request and credential APIs. No integration builds
a separate workflow engine or stores your third-party app connections.

Documentation: [docs.polymorfa.com](https://docs.polymorfa.com).

Select Europe or Brazil to use `https://eu.messaging.polymorfa.com` or
`https://br.messaging.polymorfa.com` according to the project's region. The
adapter uses that Messaging origin for actions, Connection lookup, and webhook
management.

Give each trigger a stable Subscription Key. The adapter checks live ownership
before and after creating a webhook. n8n, Zapier and Pipedream need the one-time
signing secret from the create response. If it is unavailable, verify the
existing endpoint in Polymorfa before removing it and activating again.
Make receives parsed JSON and authenticates with its marker header.

n8n and Pipedream keep an unresolved creation nonce in private state. Zapier
checks inventory before a new activation because it stores subscription data
only after activation succeeds. A replay that refers to a deleted endpoint is
refused. Native provider acceptance remains pending.

Build and maintenance: [MAINTAINING.md](MAINTAINING.md).
Provider source: [n8n](n8n/README.md), [Make](make/README.md),
[Zapier](zapier/README.md), [Pipedream](pipedream/README.md).
[Recipe candidates](recipes/README.md) and [release state](releases/0.1.0.json)
record the remaining native acceptance and publication work.

License: MIT. Newly authored connector code only; no archived Titan adapter code
is included.


Connection names use the public 1-to-64-character selector format, including
names such as `sales.eu`. Messaging retries stop at 55 minutes, before the API's
one-hour receipt expires. Preserve the original write key and start time when
reconciling an uncertain result.

Trigger cleanup may remove an exactly owned pre-rename webhook. It does not
register or emit retired event names. Cleanup checks the saved marker against
the live project, callback and event filters, including after token rotation.
An unresolved activation keeps its nonce and start time. After its creation
receipt expires, activating again only looks for the existing owned webhook.
If found without a saved signing secret, verify and remove the owned endpoint
before activating again. Missing, changed or ambiguous inventory stays blocked
for reconciliation. A changed target never starts another creation. These source
changes do not establish provider publication or installed-platform acceptance.
