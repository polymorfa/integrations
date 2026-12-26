'use strict';
const { test } = require('node:test'); const assert = require('node:assert/strict');
const { Polymorfa } = require('../n8n/dist/nodes/Polymorfa/Polymorfa.node.js');
const { PolymorfaTrigger } = require('../n8n/dist/nodes/Polymorfa/PolymorfaTrigger.node.js');
const { createHmac } = require('node:crypto');
const zapier = require('../zapier');
const hooks = require('../shared/hooks.cjs');
const fake = require('./fake-webhooks.cjs');
const auth = { region: 'eu', apiKey: 'synthetic-project-token', projectId: '11111111-1111-4111-8111-111111111111' };
const input = { operation: 'sendText', connection: '739182640518203', recipientType: 'id', recipient: '9007199254740993123', text: 'Synthetic', idempotencyKey: 'synthetic-write-1', writeCreatedAt: new Date().toISOString() };
test('compiled n8n node uses native request helpers, preserved input pairing and disabled redirects', async () => {
  const calls = [];
  const context = {
    getCredentials: async () => auth, getInputData: () => [{ json: {} }], getNodeParameter: (key, i, fallback) => input[key] ?? fallback, getNode: () => ({ name: 'test', typeVersion: 1 }),
    helpers: { httpRequest: async request => { calls.push(request); return { statusCode: 200, body: { success: true, data: { id: '9007199254740993124' } }, headers: {} }; } },
  };
  const result = await new Polymorfa().execute.call(context);
  assert.equal(calls.length, 1); assert.equal(calls[0].disableFollowRedirect, true); assert.equal(calls[0].ignoreHttpStatusErrors, true);
  assert.deepEqual(result[0][0].pairedItem, { item: 0 }); assert.equal(result[0][0].json.data.id, '9007199254740993124');
});
test('compiled n8n native binary input maps bytes through the existing base64 request contract', async () => {
  let sent;
  const values = { ...input, operation: 'sendMedia', mediaType: 'file', mediaSource: 'binary', binaryProperty: 'attachment' };
  const context = { getCredentials: async () => auth, getInputData: () => [{ json: {}, binary: { attachment: { mimeType: 'application/octet-stream' } } }], getNodeParameter: (k, i, f) => values[k] ?? f, getNode: () => ({ name: 'test' }), helpers: { getBinaryDataBuffer: async () => Buffer.from([0, 1, 2]), httpRequest: async r => { sent = r; return { statusCode: 200, body: { data: { id: '739182640518204' } } }; } } };
  await new Polymorfa().execute.call(context);
  assert.deepEqual(sent.body.content.file, { base64: 'AAEC', mimeType: 'application/octet-stream' });
});
test('compiled n8n trigger rejects unauthenticated input and keeps event identity on valid input', async () => {
  const marker = hooks.identity(auth, 'messageReceived', 'synthetic-trigger');
  const sample = require('../fixtures/events.json').messageReceived; const secret = 'synthetic-signing-secret-for-tests';
  const raw = Buffer.from(JSON.stringify(sample)); const sig = createHmac('sha256', secret).update(raw).digest('hex');
  let incoming = {}; let status; let rawBody = raw; let stored = secret;
  const context = { getCredentials: async () => auth, getNodeParameter: k => k === 'eventGroup' ? 'messageReceived' : 'synthetic-trigger', getHeaderData: () => incoming, getBodyData: () => sample, getRequestObject: () => ({ rawBody }), getWorkflowStaticData: () => ({ signingSecret: stored }), getResponseObject: () => ({ status(v) { status = v; return this; }, end() {} }), helpers: { returnJsonArray: value => [{ json: value }] } };
  const trigger = new PolymorfaTrigger();
  const rejected = async () => { status = undefined; assert.deepEqual(await trigger.webhook.call(context), { noWebhookResponse: true }); assert.equal(status, 401); };
  await rejected();
  incoming = { [marker.name]: marker.value }; await rejected(); // marker alone is not enough
  incoming = { [marker.name]: marker.value, 'x-webhook-signature': sig };
  const valid = await trigger.webhook.call(context); assert.equal(valid.workflowData[0][0].json.id, sample.id);
  assert.ok(!JSON.stringify(valid).includes(secret));
  rawBody = Buffer.from(JSON.stringify(sample) + ' '); await rejected(); // tampered body
  rawBody = undefined; await rejected(); // no raw body
  rawBody = raw; stored = undefined; await rejected(); // subscription saved before verification existed
  stored = 'another-synthetic-signing-secret'; await rejected(); // wrong secret
  stored = secret; incoming = { [marker.name]: marker.value, 'x-webhook-signature': sig.toUpperCase() }; await rejected();
  incoming = { 'x-webhook-signature': sig }; await rejected(); // signature alone is not enough
});
test('Zapier native action returns the real API envelope and never follows redirects', async () => {
  let request;
  const z = { request: async r => { request = r; return { status: 202, content: JSON.stringify({ success: true, data: { requestId: '11111111-1111-4111-8111-111111111111' } }), headers: {} }; } };
  const result = await zapier.creates.sendText.operation.perform(z, { authData: auth, inputData: input });
  assert.equal(result.data.requestId, '11111111-1111-4111-8111-111111111111'); assert.equal(request.redirect, 'manual');
});
test('Zapier native hook uses stable event IDs and synthetic setup samples without HMS reads', async () => {
  const marker = hooks.identity(auth, 'messageReceived', 'synthetic-trigger'); const sample = require('../fixtures/events.json').messageReceived;
  const operation = zapier.triggers.messageReceived.operation;
  const s = fake.server(auth);
  const z = zapierZ(s);
  const inputData = { subscriptionKey: 'synthetic-trigger' };
  const subscribeData = await operation.performSubscribe(z, { authData: { ...auth }, inputData, targetUrl: 'https://hooks.zapier.com/synthetic/' });
  const secret = s.secrets.get(subscribeData.id);
  const content = JSON.stringify(sample);
  const headers = { [marker.name]: marker.value, 'x-webhook-signature': createHmac('sha256', secret).update(content).digest('hex') };
  const bundle = { authData: auth, inputData, subscribeData, rawRequest: { headers, content } };
  const requests = s.calls.length;
  assert.deepEqual(await operation.perform(z, bundle), [sample]);
  // The parsed request alone cannot be verified, so it is refused.
  await assert.rejects(operation.perform(z, { ...bundle, rawRequest: undefined, cleanedRequest: { headers, content: sample } }));
  assert.equal((await operation.performList(z, bundle))[0].id, sample.id); assert.equal(s.calls.length, requests);
  await assert.rejects(operation.perform(z, { ...bundle, rawRequest: { ...bundle.rawRequest, headers: {} } }));
});

test('n8n continue-on-fail retains successful write results and continues later items', async () => {
  let requests = 0;
  const items = [{ json: {} }, { json: {} }, { json: {} }];
  const context = { getCredentials: async () => auth, getInputData: () => items, continueOnFail: () => true,
    getNodeParameter: (key, i, fallback) => key === 'recipient' && i === 1 ? 'invalid-conversation-id' : input[key] ?? fallback,
    getNode: () => ({ name: 'test', typeVersion: 1 }),
    helpers: { httpRequest: async () => ({ statusCode: 200, headers: {}, body: { data: { id: String(++requests) } } }) } };
  const [result] = await new Polymorfa().execute.call(context);
  assert.equal(requests, 2); assert.equal(result.length, 3);
  assert.equal(result[0].json.data.id, '1'); assert.equal(result[2].json.data.id, '2');
  assert.match(result[1].json.error, /invalid_conversation_id/); assert.equal(result[1].json.code, 'invalid_conversation_id'); assert.deepEqual(result[1].pairedItem, { item: 1 });
  context.continueOnFail = () => false;
  await assert.rejects(new Polymorfa().execute.call(context));
});

test('Zapier consumes native Headers and requires write identity in its editor', async () => {
  const z = { request: async () => ({ status: 429, headers: new Headers({ 'Retry-After': '12', 'X-Request-ID': 'safe-request' }), content: '{}' }) };
  await assert.rejects(zapier.creates.sendText.operation.perform(z, { authData: auth, inputData: input }), e => e.retryAfter === 12 && e.requestId === 'safe-request');
  for (const key of ['sendText', 'sendTemplate', 'sendMedia', 'react']) for (const name of ['idempotencyKey', 'writeCreatedAt']) {
    assert.equal(zapier.creates[key].operation.inputFields.find(f => f.key === name).required, true);
  }
  assert.equal(zapier.creates.apiRequest.operation.inputFields.find(f => f.key === 'idempotencyKey').required, false);
});

test('Zapier routes real throttling middleware through shared parsing and its native retry error', async () => {
  const middleware = require('zapier-platform-core/src/http-middlewares/after/throw-for-throttling');
  const errors = require('zapier-platform-core/src/errors');
  const response = request => ({ request, status: 429, headers: new Headers({ 'Retry-After': '12' }), content: '{"error":{"code":"rate_limited"}}' });
  assert.throws(() => middleware(response({})), e => e.name === 'ThrottledError');
  const z = { errors, request: async request => middleware(response(request)) };
  for (const [action, inputData] of [['sendText', input], ['listConnections', {}]]) {
    await assert.rejects(zapier.creates[action].operation.perform(z, { authData: auth, inputData }), e => e.name === 'ThrottledError' && JSON.parse(e.message).delay === 12 && JSON.parse(e.message).message.includes('rate_limited'));
  }
});

test('Zapier editor permits removal and sends an explicit empty reaction when the field is omitted', async () => {
  assert.equal(zapier.creates.react.operation.inputFields.find(f => f.key === 'reaction').required, false);
  let body;
  await zapier.creates.react.operation.perform({ request: async r => { body = r.body; return { status: 200, content: '{"data":{}}', headers: {} }; } }, { authData: auth, inputData: { ...input, messageId: '739182640518205' } });
  assert.equal(body.reaction, '');
  for (const trigger of Object.values(zapier.triggers)) assert.deepEqual(trigger.operation.inputFields.map(f => f.key), ['subscriptionKey']);
});

test('n8n continue-on-fail items carry code, status, request ID and retry delay without secrets', async () => {
  const context = { getCredentials: async () => auth, getInputData: () => [{ json: {} }], continueOnFail: () => true,
    getNodeParameter: (key, i, fallback) => input[key] ?? fallback, getNode: () => ({ name: 'test', typeVersion: 1 }),
    helpers: { httpRequest: async () => ({ statusCode: 429, headers: { 'retry-after': '9', 'x-request-id': 'safe-request' }, body: { error: { code: 'rate_limited', message: auth.apiKey } } }) } };
  const [[item]] = await new Polymorfa().execute.call(context);
  assert.equal(item.json.code, 'rate_limited'); assert.equal(item.json.status, 429);
  assert.equal(item.json.requestId, 'safe-request'); assert.equal(item.json.retryAfter, 9);
  assert.ok(!JSON.stringify(item.json).includes(auth.apiKey));
  assert.deepEqual(Object.keys(item.json).sort(), ['code', 'error', 'requestId', 'retryAfter', 'status']);
  context.helpers.httpRequest = async () => ({ statusCode: 400, headers: {}, body: { error: { code: 'invalid_request' } } });
  const [[plain]] = await new Polymorfa().execute.call(context);
  assert.deepEqual(Object.keys(plain.json).sort(), ['code', 'error', 'status']);
});

function n8nHookContext(s, staticData, params) {
  return { getCredentials: async () => fake.auth, getNodeWebhookUrl: () => params.url, getNodeParameter: k => params[k], getWorkflowStaticData: () => staticData,
    helpers: { httpRequest: async r => { const res = await s.request({ method: r.method, url: r.url, headers: r.headers, query: r.qs, body: r.body }); return { statusCode: res.status, headers: res.headers, body: res.body }; } } };
}
test('compiled n8n trigger survives test listen, activation, deactivation and reactivation', async () => {
  const s = fake.server(); const staticData = {}; const methods = new PolymorfaTrigger().webhookMethods.default;
  const params = { eventGroup: 'messageReceived', subscriptionKey: 'synthetic-trigger', url: 'https://n8n.example/webhook-test/abc/webhook' };
  const run = async () => {
    const context = n8nHookContext(s, staticData, params);
    if (!(await methods.checkExists.call(context))) await methods.create.call(context);
    assert.equal(staticData.pendingCreation, undefined); assert.equal(s.rows.length, 1); assert.equal(staticData.subscription.id, s.rows[0].id);
    assert.equal(typeof staticData.signingSecret, 'string'); assert.ok(!JSON.stringify(staticData.subscription).includes(staticData.signingSecret));
    assert.equal(await methods.checkExists.call(context), true);
    await methods.delete.call(context); assert.equal(s.rows.length, 0); assert.equal(staticData.subscription, undefined); assert.equal(staticData.signingSecret, undefined);
  };
  await run(); await run();
  params.url = 'https://n8n.example/webhook/abc/webhook';
  await run(); await run();
  assert.equal(s.posts().length, 4); assert.equal(new Set(s.posts().map(r => r.headers['Idempotency-Key'])).size, 4);
  assert.deepEqual(new PolymorfaTrigger().description.properties.map(p => p.name), ['eventGroup', 'subscriptionKey', 'scopeNotice']);
});
test('compiled n8n trigger refuses a replacement endpoint and clears its stale secret on failure', async () => {
  const s = fake.server(); const methods = new PolymorfaTrigger().webhookMethods.default; const state = {};
  const params = { eventGroup: 'messageReceived', subscriptionKey: 'synthetic-trigger', url: 'https://n8n.example/webhook/abc/webhook' };
  const context = n8nHookContext(s, state, params);
  await methods.create.call(context);
  const original = state.subscription;
  s.rows[0].id = 'replacement';
  assert.equal(await methods.checkExists.call(context), false);
  assert.equal(state.subscription, original);
  await assert.rejects(methods.create.call(context), { code: 'signing_secret_unavailable' });
  assert.equal(state.signingSecret, undefined);
  assert.equal(state.subscription, original);
});
test('compiled n8n trigger keeps an uncertain activation nonce in node static data for its retry', async () => {
  const s = fake.server(); const staticData = {}; const methods = new PolymorfaTrigger().webhookMethods.default;
  const context = n8nHookContext(s, staticData, { eventGroup: 'messageReceived', subscriptionKey: 'synthetic-trigger', url: 'https://n8n.example/webhook/abc/webhook' });
  s.loseNextCreate(); s.hideNewest(2);
  await assert.rejects(methods.create.call(context), e => e.code === 'subscription_requires_reconciliation');
  assert.ok(staticData.pendingCreation.nonce); s.hideNewest(1);
  await assert.rejects(methods.create.call(context), { code: 'signing_secret_unavailable' });
  assert.equal(s.rows.length, 1); assert.equal(s.posts()[0].headers['Idempotency-Key'], s.posts()[1].headers['Idempotency-Key']);
  assert.equal(staticData.pendingCreation, undefined);
});

function zapierZ(s) {
  return { request: async r => { const res = await s.request({ method: r.method, url: r.url, headers: r.headers, query: r.params, body: r.body }); return { status: res.status, headers: res.headers, ...(r.raw ? { text: async () => JSON.stringify(res.body) } : { content: JSON.stringify(res.body) }) }; }, errors: { Error } };
}
function zapierFixture() {
  const s = fake.server(); const z = zapierZ(s); const operation = zapier.triggers.messageReceived.operation;
  const bundle = () => ({ authData: { ...fake.auth }, inputData: { subscriptionKey: 'synthetic-trigger' }, targetUrl: 'https://hooks.zapier.com/hooks/standard/1/abc/' });
  return { s, z, operation, bundle, attach: () => operation.performSubscribe(z, bundle()) };
}

test('Zapier replays one create across independent subscriptions after response loss and delayed inventory', async () => {
  const { s, attach } = zapierFixture();
  s.loseNextCreate(); s.hideNewest(3);
  await assert.rejects(attach(), { code: 'subscription_requires_reconciliation' });
  await assert.rejects(attach(), { code: 'signing_secret_unavailable' });
  assert.equal(s.rows.length, 1);
  assert.equal(s.posts().length, 2);
  assert.equal(s.posts()[0].headers['Idempotency-Key'], s.posts()[1].headers['Idempotency-Key']);
});

test('Zapier never advances the creation key on an ambiguous receipt or lookup', async () => {
  for (const fault of ['gateway', 'fresh', 'wrong-key', 'unowned', 'unavailable']) {
    const { s, attach } = zapierFixture();
    await attach(); s.rows.length = 0;
    const request = s.request.bind(s);
    s.request = async r => {
      const res = await request(r);
      if (r.method === 'POST') {
        if (fault === 'fresh') res.body.data.idempotency.replayed = false;
        if (fault === 'wrong-key') res.body.data.idempotency.key = 'other';
        if (fault === 'unowned') res.body.data.webhook.projectId = 'other';
      } else if (res.status === 404) {
        if (fault === 'gateway') res.body = {};
        if (fault === 'unavailable') res.status = 503;
      }
      return res;
    };
    await assert.rejects(attach(), { code: fault === 'unowned' ? 'invalid_subscription_receipt' : 'subscription_receipt_requires_reconciliation' }, fault);
    assert.equal(s.posts().length, 2, fault);
    assert.equal(s.rows.length, 0, fault);
  }
});

test('Zapier stops at four deleted receipts without creating another hook', async () => {
  const { s, attach } = zapierFixture();
  for (let i = 0; i < 4; i++) { await attach(); s.rows.length = 0; }
  const before = s.posts().length;
  await assert.rejects(attach(), { code: 'subscription_deletion_limit' });
  assert.equal(s.posts().length - before, 4);
  assert.equal(s.rows.length, 0);
});

test('Zapier REST hook turns off and on again with a fresh activation each time', async () => {
  const { s, z, operation, bundle } = zapierFixture();
  for (let i = 0; i < 3; i++) {
    const subscribeData = await operation.performSubscribe(z, bundle());
    assert.equal(s.rows.length, 1); assert.equal(subscribeData.id, s.rows[0].id);
    assert.ok(subscribeData.signingSecretBox);
    assert.ok(!JSON.stringify(subscribeData).includes(s.secrets.get(s.rows[0].id)));
    await operation.performUnsubscribe(z, { ...bundle(), subscribeData }); assert.equal(s.rows.length, 0);
  }
  assert.equal(new Set(s.posts().map(r => r.headers['Idempotency-Key'])).size, 3);
});
test('Zapier accepts the documented rawRequest shape with Http- prefixed Camel-Case headers and verifies the raw body', async () => {
  const marker = hooks.identity(auth, 'messageReceived', 'synthetic-trigger'); const sample = require('../fixtures/events.json').messageReceived;
  const operation = zapier.triggers.messageReceived.operation;
  const s = fake.server(auth);
  const z = zapierZ(s);
  const inputData = { subscriptionKey: 'synthetic-trigger' };
  const subscribeData = await operation.performSubscribe(z, { authData: { ...auth }, inputData, targetUrl: 'https://hooks.zapier.com/synthetic/' });
  const secret = s.secrets.get(subscribeData.id);
  const content = JSON.stringify({ ...sample, ignored: 'Olá' }, null, 2);
  const sig = createHmac('sha256', secret).update(content).digest('hex');
  // Zapier docs (Bundle object, bundle.rawRequest): headers other than Content-Length and Content-Type
  // are prefixed with Http- and written in Camel-Case, for example X-Time-GMT becomes Http-X-Time-Gmt.
  const camel = name => ('Http-' + name).split('-').map(w => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('-');
  const headers = { 'Content-Type': 'application/json', [camel(marker.name)]: marker.value, [camel('x-webhook-signature')]: sig, 'Http-User-Agent': 'polymorfa-webhooks' };
  const rawRequest = { method: 'POST', querystring: '', headers, content };
  const bundle = { authData: auth, inputData: { subscriptionKey: 'synthetic-trigger' }, rawRequest, cleanedRequest: sample, subscribeData };
  assert.deepEqual(await operation.perform(z, bundle), [sample]);
  const { 'Http-X-Webhook-Signature': _drop, ...unsigned } = headers;
  for (const [name, change] of Object.entries({
    'no marker': { rawRequest: { ...rawRequest, headers: { 'Content-Type': 'application/json' } } },
    'duplicate marker': { rawRequest: { ...rawRequest, headers: { ...headers, [marker.name]: marker.value } } },
    'wrong marker': { rawRequest: { ...rawRequest, headers: { ...headers, [camel(marker.name)]: '0'.repeat(64) } } },
    'marker without signature': { rawRequest: { ...rawRequest, headers: unsigned } },
    'tampered body': { rawRequest: { ...rawRequest, content: content + ' ' } },
    'missing raw body': { rawRequest: { ...rawRequest, content: undefined } },
    'no stored secret': { subscribeData: {} },
    'no subscribe data': { subscribeData: undefined },
    'wrong secret box': { subscribeData: { signingSecretBox: (subscribeData.signingSecretBox[0] === 'A' ? 'B' : 'A') + subscribeData.signingSecretBox.slice(1) } },
    'other region': { authData: { ...auth, region: 'br' } },
  })) {
    await assert.rejects(operation.perform(z, { ...bundle, ...change }), e => !JSON.stringify(e.message).includes(secret), name);
  }
});
