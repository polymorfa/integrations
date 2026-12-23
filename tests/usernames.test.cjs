'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const http = require('node:http');
const { readdirSync, readFileSync } = require('node:fs');
const Ajv = require('ajv'); const addFormats = require('ajv-formats');
const core = require('../shared/core.cjs');
const { actions, fields, events } = require('../shared/catalog.cjs');
const { Polymorfa } = require('../n8n/dist/nodes/Polymorfa/Polymorfa.node.js');
const zapier = require('../zapier');
const spec = require('../contracts/openapi.messaging.json');
const coverage = require('../contracts/coverage.json').operations;
const ajv = new Ajv({ strict: false, allErrors: true }); addFormats(ajv);
ajv.addSchema(require('../scripts/openapi-schema.cjs')(spec), 'messaging');
const iml = {};
for (const file of readdirSync('make/functions')) iml[file.slice(0, -3)] = vm.runInNewContext(`(${readFileSync('make/functions/' + file, 'utf8')})`, { Buffer, iml });

const auth = { region: 'eu', apiKey: 'synthetic-project-token', projectId: '11111111-1111-4111-8111-111111111111' };
const key = '4821';
const connection = '739182640518203';
const send = { connection, recipientType: 'username', recipient: 'example', usernameKey: key, text: 'Synthetic', templateName: 'order_ready', language: 'en', components: '[]', mediaType: 'image', mediaSource: 'url', media: 'https://example.com/a.png', messageId: '739182640518204', reaction: '', idempotencyKey: 'synthetic-write', writeCreatedAt: new Date().toISOString() };
const sends = ['sendText', 'sendTemplate', 'sendMedia', 'react'];
const own = { resolveUsername: {}, getUsername: {}, checkUsername: {}, setUsername: {}, removeUsername: {}, setUsernameKey: {}, removeUsernameKey: {} };
const plain = value => JSON.parse(JSON.stringify(value));
const errorOf = task => { try { task(); } catch (error) { return error; } assert.fail('expected an error'); };

test('every send accepts a username with an optional key and matches the public schema', () => {
  for (const action of sends) for (const usernameKey of [key, 'AB12CD', '', undefined, null]) {
    const { body } = core.buildRequest(action, { ...send, usernameKey }, auth);
    assert.deepEqual(body.conversation, { username: 'example', ...(usernameKey ? { usernameKey } : {}) });
    const validate = ajv.compile({ $ref: `messaging#/components/schemas/${action === 'react' ? 'ReactRequest' : 'SendMessageRequest'}` });
    assert.ok(validate(body), JSON.stringify(validate.errors));
  }
  assert.equal(core.buildRequest('sendText', { ...send, recipient: ' @example ' }, auth).body.conversation.username, 'example');
});
test('other recipient types ignore a leftover key and build the request they built before', () => {
  for (const [recipientType, recipient] of [['id', '739182640518205'], ['phoneNumber', '+15550001111'], ['bsuid', 'US.abc123']]) {
    assert.deepEqual(core.buildRequest('sendText', { ...send, recipientType, recipient }, auth).body.conversation, { [recipientType]: recipient });
  }
});
test('invalid usernames and keys are refused before a request without repeating the value', async () => {
  for (const usernameKey of ['ab12cd', '123', '12345', 'AB12CDE', '4821\n', 4821, ' 4821']) for (const [action, p, name] of [['sendText', send, 'usernameKey'], ['setUsernameKey', { connection }, 'newUsernameKey']]) {
    await assert.rejects(core.execute(action, { ...p, [name]: usernameKey }, auth, () => assert.fail('no request expected')), e => e.code === 'invalid_username_key' && !e.message.includes(String(usernameKey).trim()));
  }
  assert.throws(() => core.buildRequest('setUsernameKey', { connection, newUsernameKey: '' }, auth), { code: 'invalid_username_key' });
  for (const username of ['ab', 'a'.repeat(36), 'two words', '@@example', '', undefined]) for (const action of ['resolveUsername', 'checkUsername', 'setUsername']) assert.throws(() => core.buildRequest(action, { connection, username }, auth), { code: 'invalid_username' });
});
test('username actions use the covered method, path and body, and carry no idempotency key', () => {
  for (const action of Object.keys(own)) {
    const request = core.buildRequest(action, { connection, username: '@example', newUsernameKey: key }, auth);
    const operation = coverage[actions[action].operation];
    assert.equal(request.method, operation.method);
    assert.equal(request.url, 'https://eu.messaging.polymorfa.com' + operation.path.replace('/messaging/{connection}', `/v1/${connection}`));
    assert.equal(request.headers['Idempotency-Key'], undefined);
    const definition = spec.paths[operation.path][operation.method.toLowerCase()];
    if (definition.requestBody) {
      const validate = ajv.compile({ $ref: 'messaging' + definition.requestBody.content['application/json'].schema.$ref });
      assert.ok(validate(request.body), JSON.stringify(validate.errors));
    } else assert.equal(request.body, undefined);
    for (const name of Object.keys(request.query || {})) assert.ok(definition.parameters.some(p => p.in === 'query' && p.name === name));
    assert.ok(!request.url.includes(key) && !JSON.stringify(request.query || {}).includes(key));
    const validate = ajv.compile({ $ref: 'messaging' + definition.responses[200].content['application/json'].schema.$ref });
    assert.ok(validate(actions[action].sample), JSON.stringify(validate.errors));
  }
});
test('username errors explain the next step and never carry the key', async () => {
  const cases = { username_not_available: [409, /taken/], username_change_limit: [429, /limits how often/], username_change_blocked: [403, /does not allow this Connection/], username_not_found: [404, /No WhatsApp account/], username_key_required: [400, /Enter the correct Username Key/], username_key_rate_limited: [429, /limited attempts/], operation_not_supported: [501, /Linked Devices/] };
  for (const [code, [status, text]] of Object.entries(cases)) {
    const transport = async () => ({ status, headers: {}, body: { error: { code, message: key } } });
    for (const [action, p] of [['sendText', send], ['setUsernameKey', { connection, newUsernameKey: key }]]) {
      const error = await core.execute(action, p, auth, transport).then(() => assert.fail('expected an error'), e => e);
      assert.equal(error.code, code); assert.match(error.message, text); assert.ok(!error.message.includes(key)); assert.doesNotMatch(error.message, /Reconcile/);
      if (/not_found|key_/.test(code)) assert.equal(/Nothing was sent/.test(error.message), action === 'sendText');
    }
    const make = iml.polymorfaError(status, {}, { error: { code, message: key } }, 'POST');
    assert.match(make, text); assert.ok(!make.includes(key));
  }
});
test('an uncertain username change says to read the username, not to keep a key it never had', async () => {
  for (const transport of [async () => { throw new Error(key); }, async () => ({ status: 503, headers: {}, body: { error: { code: 'internal_error' } } })]) {
    await assert.rejects(core.execute('setUsernameKey', { connection, newUsernameKey: key }, auth, transport), e => /Get the username/.test(e.message) && !/start time/.test(e.message) && !e.message.includes(key));
    await assert.rejects(core.execute('sendText', send, auth, transport), e => /Keep its key and start time/.test(e.message));
  }
  assert.match(iml.polymorfaError(503, {}, { error: { code: 'internal_error' } }, 'PUT', true), /Get the username/);
});
test('the generic API call refuses a username key in its plain text body', () => {
  const request = conversation => core.buildRequest('apiRequest', { ...send, method: 'POST', path: `/messaging/${connection}/messages/send`, requestBody: { conversation, content: { text: 'Synthetic' } } }, auth);
  assert.deepEqual(request({ username: 'example' }).body.conversation, { username: 'example' });
  assert.throws(() => request({ username: 'example', usernameKey: key }), { code: 'unsupported_request_field' });
});
test('each platform keeps username keys in its secret field type', async () => {
  const secrets = Object.keys(fields).filter(name => fields[name].secret); assert.deepEqual(secrets, ['usernameKey', 'newUsernameKey']);
  const node = new Polymorfa().description.properties;
  for (const name of secrets) assert.equal(node.find(p => p.name === name).typeOptions.password, true);
  assert.deepEqual(node.find(p => p.name === 'usernameKey').displayOptions.show, { operation: sends, recipientType: ['username'] });
  for (const [action, { fields: names }] of Object.entries(actions)) for (const name of names.filter(n => secrets.includes(n))) {
    const required = name === 'newUsernameKey';
    const zap = zapier.creates[action].operation.inputFields.find(f => f.key === name);
    assert.equal(zap.type, 'password'); assert.equal(zap.required, required);
    const make = JSON.parse(readFileSync(`make/modules/${action}/parameters.json`)).find(f => f.name === name);
    assert.equal(make.type, 'password'); assert.equal(make.required, required);
    const { sanitize } = JSON.parse(readFileSync(`make/modules/${action}/communication.json`)).log;
    assert.ok(sanitize.includes(required ? 'request.body.key' : 'request.body.conversation.usernameKey'));
    const { default: component } = await import(`../pipedream/actions/${action}/${action}.mjs`);
    assert.equal(component.props[name].secret, true); assert.equal(component.props[name].optional, !required);
  }
});
test('Make builds the same username requests as the shared code', () => {
  const p = { connection, username: '@example', newUsernameKey: key };
  for (const [action, input] of [...sends.map(a => [a, send]), ...Object.keys(own).map(a => [a, p])]) assert.deepEqual(plain(iml.polymorfaRequest(action, input, auth)), plain(core.buildRequest(action, input, auth, 'make')));
  assert.equal(errorOf(() => iml.polymorfaRequest('setUsernameKey', { connection, newUsernameKey: 'bad' }, auth)).code, 'invalid_username_key');
});
test('the compiled n8n node sends to a username and returns no key', async () => {
  let sent; let response = { statusCode: 200, headers: {}, body: { success: true, data: { id: '1', conversation: { id: '2', username: 'example' } } } };
  const values = { ...send, operation: 'sendText' };
  const context = { getCredentials: async () => auth, getInputData: () => [{ json: {} }], continueOnFail: () => true, getNodeParameter: (k, i, f) => values[k] ?? f, getNode: () => ({ name: 'test', typeVersion: 1 }), helpers: { httpRequest: async r => { sent = r; return response; } } };
  const [[item]] = await new Polymorfa().execute.call(context);
  assert.equal(sent.body.conversation.usernameKey, key); assert.equal(item.json.data.conversation.username, 'example'); assert.ok(!JSON.stringify(item).includes(key));
  response = { statusCode: 400, headers: {}, body: { error: { code: 'username_key_required', message: key } } };
  const [[failed]] = await new Polymorfa().execute.call(context);
  assert.equal(failed.json.code, 'username_key_required'); assert.ok(!JSON.stringify(failed).includes(key));
});
test('Zapier sends a 4-digit key through its real HTTP client without logging it', async t => {
  const createClient = require('zapier-platform-core/src/tools/create-app-request-client');
  const createLogger = require('zapier-platform-core/src/tools/create-logger');
  const received = []; const logged = [];
  const server = http.createServer((request, response) => {
    let body = ''; request.on('data', c => { body += c; }).on('end', () => { received.push({ headers: request.headers, body }); response.setHeader('content-type', 'application/json'); response.end('{"success":true}'); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  const inputs = { sendText: send, setUsernameKey: { connection, newUsernameKey: key } };
  for (const [action, inputData] of Object.entries(inputs)) {
    const bundle = { authData: auth, inputData };
    const event = { bundle, customLogger: (message, data) => logged.push({ message, data }) };
    const client = createClient({ bundle, _zapier: { app: zapier, event, logger: createLogger(event, {}), whatHappened: [] } });
    const z = { request: options => client({ ...options, url: options.url.replace('https://eu.messaging.polymorfa.com', `http://127.0.0.1:${server.address().port}`) }) };
    assert.deepEqual(await zapier.creates[action].operation.perform(z, bundle), { success: true });
  }
  assert.equal(JSON.parse(received[0].body).conversation.usernameKey, key); assert.deepEqual(JSON.parse(received[1].body), { key });
  for (const r of received) { assert.equal(r.headers['content-length'], String(Buffer.byteLength(r.body))); assert.equal(r.headers['content-type'], 'application/json'); }
  assert.equal(logged.length, 2);
  for (const { data } of logged) assert.equal(data.request_data, '<streaming data>');
});
test('Zapier does not replay a username limit but still replays an ordinary rate limit', async () => {
  const z = code => ({ errors: require('zapier-platform-core/src/errors'), request: async () => ({ status: 429, headers: { 'retry-after': '5' }, content: JSON.stringify({ error: { code } }) }) });
  for (const code of ['username_change_limit', 'username_key_rate_limited']) await assert.rejects(zapier.creates.setUsername.operation.perform(z(code), { authData: auth, inputData: { connection, username: 'example' } }), e => e.code === code && /Wait at least 5 seconds\./.test(e.message));
  await assert.rejects(zapier.creates.setUsername.operation.perform(z('rate_limited'), { authData: auth, inputData: { connection, username: 'example' } }), { name: 'ThrottledError' });
});
test('username events have a trigger, a sample and output fields on each platform', async () => {
  const samples = require('../fixtures/events.json');
  const at = (value, path) => path.split('__').reduce((v, k) => v?.[k], value);
  for (const [group, type] of [['contactUsernameUpdated', 'contact.username_updated'], ['profileUsernameUpdated', 'profile.username_updated']]) {
    assert.deepEqual(events[group].types, [type]);
    assert.ok(zapier.triggers[group].operation.outputFields.some(f => f.key === 'payload__username'));
    const make = JSON.parse(readFileSync(`make/modules/${group}/interface.json`)); assert.ok(make.find(f => f.name === 'payload').spec.some(f => f.name === 'username'));
    const { default: source } = await import(`../pipedream/sources/${group}/${group}.mjs`); assert.deepEqual(source.sampleEmit, samples[group]);
  }
  for (const [group, path] of [['messageReceived', 'payload__conversation__username'], ['messageState', 'payload__conversation__username'], ['callEnded', 'payload__from__username']]) {
    assert.ok(zapier.triggers[group].operation.outputFields.some(f => f.key === path)); assert.equal(at(samples[group], path), 'example');
  }
  const { envelope } = require('../shared/hooks.cjs');
  const removed = { ...samples.contactUsernameUpdated, payload: { id: '739182640518205', username: null } };
  assert.equal(envelope(removed, 'contactUsernameUpdated').payload.username, null);
});
test('Zapier output fields name properties that the public contract returns', () => {
  const has = (schema, path) => {
    if (!schema) return false;
    if (schema.$ref) return has(spec.components.schemas[schema.$ref.split('/').at(-1)], path);
    if (!path.length) return true;
    return [schema.properties?.[path[0]]].some(s => s && has(s, path.slice(1))) || ['allOf', 'oneOf', 'anyOf'].some(k => schema[k]?.some(s => has(s, path)));
  };
  for (const [name, action] of Object.entries(zapier.creates)) for (const f of action.operation.outputFields || []) {
    const operation = coverage[actions[name].operation];
    assert.ok(has(spec.paths[operation.path][operation.method.toLowerCase()].responses[200].content['application/json'].schema, f.key.split('__')), `${name} ${f.key}`);
  }
  for (const [name, trigger] of Object.entries(zapier.triggers)) {
    const schemas = Object.values(spec.components.schemas).filter(s => s.properties?.event?.enum?.some(type => events[name].types.includes(type)));
    for (const f of trigger.operation.outputFields) assert.ok(schemas.some(s => has(s, f.key.split('__'))), `${name} ${f.key}`);
  }
});
