import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
const require = createRequire(import.meta.url);
const openApi3 = require('./openapi-schema.cjs');
const { buildRequest } = require('../shared/core.cjs');
const source = JSON.parse(readFileSync('contracts/source.json'));
const { operations } = JSON.parse(readFileSync('contracts/coverage.json'));
const pending = [];
const ajv = new Ajv({ strict: false, allErrors: true }); addFormats(ajv);
for (const kind of ['messaging', 'platform']) {
  const response = await fetch(`https://raw.githubusercontent.com/${source.sdk.repository}/${source.sdk.source}/${source.specs[kind].sdkSnapshotPath}`, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  assert.ok(response.ok, `SDK ${kind} snapshot HTTP ${response.status}`);
  const sdk = await response.json();
  // A repin to an SDK with these operations must also clear their pending mark.
  for (const o of Object.values(operations).filter(o => o.contract === kind)) {
    const present = !!sdk.paths?.[o.path]?.[o.method.toLowerCase()];
    assert.equal(present, !o.sdkPending, `${o.sdkOperation}: ${present ? 'remove sdkPending' : 'missing from the pinned SDK'}`);
    if (o.sdkPending) pending.push(o.sdkOperation);
  }
  ajv.addSchema(openApi3(sdk), kind);
}
const auth = { region: 'eu', apiKey: 'synthetic-project-token', projectId: '11111111-1111-4111-8111-111111111111' };
const input = { connection: '739182640518203', recipientType: 'id', recipient: '9007199254740993123', text: 'Synthetic', idempotencyKey: 'synthetic-write', writeCreatedAt: new Date().toISOString() };
const cases = [['sendText', {}], ['sendTemplate', { templateName: 'order_ready', language: 'en', components: '[]' }], ['react', { messageId: '739182640518204', reaction: '' }], ...['image', 'video', 'file', 'voice'].flatMap(mediaType => ['url', 'base64'].map(mediaSource => ['sendMedia', { mediaType, mediaSource, media: mediaSource === 'url' ? 'https://example.com/media' : 'AAECAw==' }]))];
// The SDK that adds username operations also accepts a username as the recipient.
if (!pending.includes('getProfileUsername')) cases.push(['sendText', { recipientType: 'username', recipient: 'example', usernameKey: 'AB12CD' }]);
for (const [action, extra] of cases) {
  const request = buildRequest(action, { ...input, ...extra }, auth);
  const validate = ajv.compile({ $ref: `messaging#/components/schemas/${action === 'react' ? 'ReactRequest' : 'SendMessageRequest'}` });
  assert.ok(validate(request.body), `${action}: ${JSON.stringify(validate.errors)}`);
}
const webhook = { url: 'https://example.com/synthetic', eventTypes: ['message.received'], enabled: true, format: 'native', headers: [{ name: 'X-Polymorfa-Integration-test', value: 'synthetic-receiver-secret' }] };
const validate = ajv.compile({ $ref: 'platform#/components/schemas/CreateProjectWebhookInput' });
assert.ok(validate(webhook), JSON.stringify(validate.errors));
console.log(`${cases.length} action request cases and webhook registration match SDK ${source.sdk.source}. No SDK-only field or operation is exposed.${pending.length ? ` Not in this SDK yet: ${pending.join(', ')}, and a username as the recipient.` : ''}`);
