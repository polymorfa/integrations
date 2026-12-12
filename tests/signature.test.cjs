'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const hooks = require('../shared/hooks.cjs');
const { auth, server } = require('./fake-webhooks.cjs');
const url = 'https://example.com/synthetic-callback';
const key = 'synthetic-trigger-1';
const NONCE = '11111111-1111-4111-8111-111111111111';
const SECRET = 'synthetic-signing-secret-for-tests';
const sign = (secret, body) => createHmac('sha256', secret).update(body).digest('hex');
const body = '{"id":"evt-1","note":"  spacing   and \\u00e9 kept  "}';
const H = 'x-webhook-signature';

test('verify accepts a valid signature over the exact raw body, string or Buffer', () => {
  assert.ok(hooks.verify(SECRET, body, { [H]: sign(SECRET, body) }));
  assert.ok(hooks.verify(SECRET, Buffer.from(body), { 'X-Webhook-Signature': sign(SECRET, body) }));
  assert.ok(hooks.verify(SECRET, body, { 'Http-X-Webhook-Signature': sign(SECRET, body) }, ['', 'http-']));
});
test('verify fails closed on every malformed or mismatched input', () => {
  const good = sign(SECRET, body);
  const cases = {
    'wrong secret': [SECRET + 'x', body, { [H]: good }],
    'tampered body': [SECRET, body + ' ', { [H]: good }],
    're-serialized body': [SECRET, JSON.stringify(JSON.parse(body)), { [H]: good }],
    'missing header': [SECRET, body, {}],
    'duplicate header': [SECRET, body, { [H]: good, 'X-Webhook-Signature': good }],
    'uppercase hex': [SECRET, body, { [H]: good.toUpperCase() }],
    'short hex': [SECRET, body, { [H]: good.slice(0, 62) }],
    'array value': [SECRET, body, { [H]: [good] }],
    'prefix not allowed': [SECRET, body, { 'Http-X-Webhook-Signature': good }],
    'missing raw body': [SECRET, undefined, { [H]: good }],
    'parsed object body': [SECRET, JSON.parse(body), { [H]: good }],
    'missing secret': [undefined, body, { [H]: good }],
    'empty secret': ['', body, { [H]: sign('', body) }],
    'short secret': ['short', body, { [H]: sign('short', body) }],
  };
  for (const [name, args] of Object.entries(cases)) assert.equal(hooks.verify(...args), false, name);
});
test('the secret from the create response is returned separately and kept out of the ownership record', async () => {
  const s = server();
  const { owned, secret } = await hooks.subscribe(auth, url, 'messageReceived', key, s.transport, 'test', NONCE);
  assert.equal(secret, 'SYNTHETIC-ONE-TIME-SIGNING-SECRET');
  assert.equal(s.posts().length, 1);
  assert.ok(!JSON.stringify(owned).includes(secret));
});
test('an existing endpoint without a saved key receives no automatic write', async () => {
  const s = server();
  await hooks.subscribe(auth, url, 'messageReceived', key, s.transport, 'test', NONCE);
  const before = s.calls.length;
  await assert.rejects(hooks.subscribe(auth, url, 'messageReceived', key, s.transport, 'test', NONCE), { code: 'signing_secret_unavailable' });
  assert.deepEqual(s.calls.slice(before).map(r => r.method), ['GET']);
});

test('regional routing uses fixed hosts for actions and the webhook lifecycle', async () => {
  const core = require('../shared/core.cjs');
  for (const region of ['eu', 'br']) {
    const credentials = { ...auth, region };
    const expected = 'https://' + region + '.messaging.polymorfa.com';
    assert.equal(core.buildRequest('listConnections', {}, credentials).url, expected + '/v1/connections');
    const s = server(credentials);
    const { owned } = await hooks.subscribe(credentials, url, 'messageReceived', key, s.transport, 'test', NONCE);
    assert.equal(owned.region, region);
    const foreignRegion = region === 'eu' ? 'br' : 'eu';
    await assert.rejects(hooks.unsubscribe({ ...credentials, region: foreignRegion }, owned.id, owned.url, owned.group,
      owned.subscriptionKey, s.transport, 'test', owned.markerName, owned.region), { code: 'subscription_ownership_mismatch' });
    await hooks.unsubscribe(credentials, owned.id, owned.url, owned.group,
      owned.subscriptionKey, s.transport, 'test', owned.markerName, owned.region);
    assert.equal(s.rows.length, 0);
    assert.ok(s.calls.every(request => request.url.startsWith(expected + '/v1/projects/')));
  }
  for (const region of [undefined, '', 'toString', 'https://example.test']) {
    const credentials = { ...auth, region };
    assert.throws(() => core.buildRequest('listConnections', {}, credentials), { code: 'invalid_region' });
    await assert.rejects(hooks.subscribe(credentials, url, 'messageReceived', key, () => assert.fail('unexpected network call'), 'test', NONCE),
      { code: 'invalid_region' });
  }
});
