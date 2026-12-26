'use strict';
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const nock = require('nock');
const { auth, server } = require('./fake-webhooks.cjs');
const sample = require('../fixtures/events.json').messageReceived;
const { identity } = require('../shared/hooks.cjs');

const subscriptionKey = 'synthetic-source';
const marker = identity(auth, 'messageReceived', subscriptionKey);
const text = 'Olá, أهلاً 🇧🇷';
const content = JSON.stringify({ ...sample, payload: { text } }, null, 2) + '\n';

// Run the provider HTTP clients intact. Only the regional service is simulated.
before(() => nock.disableNetConnect());
afterEach(() => nock.cleanAll());
after(() => nock.enableNetConnect());
function regionalApi() {
  const api = server();
  const origin = 'https://eu.messaging.polymorfa.com';
  const path = '/v1/projects/' + auth.projectId + '/webhooks';
  for (const method of ['GET', 'POST', 'DELETE']) {
    nock(origin).persist().intercept(uri => uri.startsWith(path), method).reply(async function (uri, body) {
      // The Zapier client uses header arrays. Pipedream uses strings.
      const header = name => [this.req.headers[name]].flat()[0];
      const headers = { Authorization: header('authorization'), 'Idempotency-Key': header('idempotency-key') };
      const response = await api.request({ url: origin + uri, method, headers, body });
      return [response.status, response.body, { 'Content-Type': 'application/json' }];
    });
  }
  return api;
}
function deliveryHeaders(api) {
  const secret = api.secrets.get(api.rows[0].id);
  return { [marker.name]: marker.value, 'X-Webhook-Signature': createHmac('sha256', secret).update(content).digest('hex') };
}

test('Zapier app tester signs up, verifies the original bytes and reactivates after owned cleanup', async () => {
  const api = regionalApi();
  const app = require('../zapier');
  const run = require('zapier-platform-core').createAppTester(app);
  const op = app.triggers.messageReceived.operation;
  const bundle = () => ({ authData: { ...auth }, inputData: { subscriptionKey }, targetUrl: 'https://hooks.zapier.com/synthetic/' });
  for (let i = 0; i < 2; i++) {
    const subscribeData = await run(op.performSubscribe, bundle());
    assert.equal(subscribeData.id, api.rows[0].id);
    const headers = Object.fromEntries(Object.entries(deliveryHeaders(api)).map(([k, v]) => ['Http-' + k, v]));
    const deliver = raw => run(op.perform, {
      ...bundle(), subscribeData, rawRequest: { method: 'POST', headers, content: raw }, cleanedRequest: sample,
    });
    assert.equal((await deliver(content))[0].payload.text, text);
    await assert.rejects(deliver(content + ' '), error =>
      error.message.includes('Webhook authentication failed') && !error.message.includes(marker.value) &&
      !error.message.includes(api.secrets.get(subscribeData.id)));
    await run(op.performUnsubscribe, { ...bundle(), subscribeData });
    assert.equal(api.rows.length, 0);
  }
  assert.equal(api.receipts.size, 2);
});

test('Pipedream platform client registers and removes a source and emits only authenticated bodyRaw', async () => {
  const api = regionalApi();
  const { default: source } = await import('../pipedream/sources/messageReceived/messageReceived.mjs');
  const { default: app } = await import('../pipedream/polymorfa.app.mjs');
  const responses = []; const emitted = [];
  const context = {
    polymorfa: { ...app.methods, $auth: { region: auth.region, api_key: auth.apiKey, project_id: auth.projectId } },
    db: new Map(), subscriptionKey,
    http: { endpoint: 'https://synthetic.m.pipedream.net/', respond: r => responses.push(r.status) },
    $emit: data => emitted.push(data),
  };
  for (let i = 0; i < 2; i++) {
    await source.hooks.activate.call(context);
    const headers = deliveryHeaders(api);
    for (const bodyRaw of [content, content + ' ', undefined]) await source.run.call(context, { headers, bodyRaw, body: sample });
    assert.equal(emitted.at(-1).payload.text, text);
    await source.hooks.deactivate.call(context);
    assert.equal(api.rows.length, 0);
  }
  assert.deepEqual(responses, [200, 401, 401, 200, 401, 401]);
  assert.equal(emitted.length, 2);
});
