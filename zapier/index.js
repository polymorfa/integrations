'use strict';
const { Readable } = require('node:stream');
const { createCipheriv, createDecipheriv, createHmac, randomBytes } = require('node:crypto');
const { version: platformVersion } = require('zapier-platform-core');
const { actions, fields, events } = require('./shared/catalog.cjs');
const core = require('./shared/core.cjs');
const hooks = require('./shared/hooks.cjs');

// Zapier includes subscribeData in diagnostic context. Store authenticated
// ciphertext there, bound to the project, region, event group and trigger.
function signingKey(auth, group, subscriptionKey) {
  return createHmac('sha256', core.required(auth.apiKey, 'project_token'))
    .update(JSON.stringify(['polymorfa-zapier-signing-v1', auth.projectId, auth.region, group, subscriptionKey]))
    .digest();
}
function protectSecret(secret, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}
function restoreSecret(box, key) {
  if (typeof box !== 'string' || !/^[A-Za-z0-9_-]{59,720}$/.test(box)) return undefined;
  const bytes = Buffer.from(box, 'base64url');
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
  } catch {
    return undefined;
  }
}

function transport(z) {
  return async r => {
    // Zapier logs buffered HTTP responses. The streaming option keeps the
    // one-time signing secret out of that logger before we read the receipt.
    const raw = r.method === 'POST' && /\/webhooks$/.test(r.url);
    // Zapier logs request bodies and does not mask values under six characters, such as
    // a 4-digit username key. It logs a stream as '<streaming data>'.
    let { body, headers: requestHeaders } = r;
    if (body?.key !== undefined || body?.conversation?.usernameKey !== undefined) {
      const text = JSON.stringify(body);
      body = Readable.from([text]);
      requestHeaders = { ...requestHeaders, 'Content-Length': String(Buffer.byteLength(text)) };
    }
    const response = await z.request({ ...(raw ? { raw: true } : {}), method: r.method, url: r.url, headers: requestHeaders, params: r.query, body, redirect: 'manual', skipThrowForStatus: true, throwForThrottlingEarly: false });
    const headers = typeof response.headers?.entries === 'function' ? Object.fromEntries(response.headers.entries()) : response.headers;
    return { status: response.status, headers, body: raw ? await response.text() : response.content };
  };
}
async function withThrottling(z, task) {
  try { return await task(); }
  catch (error) {
    // Zapier replays a throttled step by itself. A username limit needs the user instead.
    if (error.status === 429 && !/^username_/.test(error.code) && z.errors?.ThrottledError) throw new z.errors.ThrottledError(error.message, error.retryAfter);
    throw error;
  }
}
function field(name) {
  const f = fields[name];
  return { key: name, label: f.label, type: f.secret ? 'password' : 'string', required: !!f.required, helpText: f.help, ...(f.options ? { choices: f.options } : {}), ...(f.default ? { default: f.default } : {}) };
}
const output = (path, label, type = 'string') => ({ key: path.replaceAll('.', '__'), label, type });
const person = (path, label) => [output(`${path}.id`, `${label} ID`), output(`${path}.phoneNumber`, `${label} Phone Number`), output(`${path}.username`, `${label} Username`)];
const ownUsername = path => [output(`${path}.username`, 'Username'), output(`${path}.state`, 'Username State'), output(`${path}.hasKey`, 'Has Username Key', 'boolean')];
const actionOutputs = {
  ...Object.fromEntries(['sendText', 'sendTemplate', 'sendMedia'].map(key => [key, [output('data.id', 'Message ID'), ...person('data.conversation', 'Conversation')]])),
  resolveUsername: [...person('data', 'Person'), output('data.keyRequired', 'Username Key Required', 'boolean')],
  getUsername: ownUsername('data'),
  checkUsername: [output('data.available', 'Available', 'boolean'), { ...output('data.suggestions', 'Suggestions'), list: true }],
};
const conversationOutputs = [...person('payload.conversation', 'Conversation'), ...person('payload.conversation.sender', 'Sender')];
const eventOutputs = {
  messageReceived: conversationOutputs,
  messageState: [...conversationOutputs, ...person('payload.to', 'Recipient')],
  callEnded: person('payload.from', 'Caller'),
  contactUsernameUpdated: person('payload', 'Contact'),
  profileUsernameUpdated: [...ownUsername('payload'), output('payload.revoked', 'Revoked by WhatsApp', 'boolean')],
};
const creates = Object.fromEntries(Object.entries(actions).map(([key, action]) => [key, {
  key, noun: 'Result', display: { label: action.label, description: action.description },
  operation: {
    inputFields: action.fields.map(name => ({ ...field(name), ...(key !== 'apiRequest' && ['idempotencyKey', 'writeCreatedAt'].includes(name) ? { required: true } : {}) })),
    async perform(z, bundle) { return withThrottling(z, () => core.execute(key, bundle.inputData, bundle.authData, transport(z), 'zapier')); },
    sample: action.sample || { data: { id: '739182640518203' } },
    ...(actionOutputs[key] ? { outputFields: actionOutputs[key] } : {}),
  },
}]));
const triggers = Object.fromEntries(Object.entries(events).map(([key, event]) => [key, {
  key, noun: 'Event', display: { label: event.label, description: event.description },
  operation: {
    type: 'hook', canPaginate: false,
    inputFields: [
      { key: 'subscriptionKey', label: 'Subscription Key', type: 'string', required: true, helpText: 'A unique stable key for this Zap trigger. Project-wide events are sent to Zapier. Use a different key for another trigger.' },
    ],
    async performSubscribe(z, bundle) {
      // Zapier's logger scrubs authData values before its HTTP logs run.
      // Register the derived receiver secret before the registration request.
      bundle.authData.webhookVerificationSecret = hooks.identity(bundle.authData, key, bundle.inputData.subscriptionKey).value;
      // Zapier keeps no private state before performSubscribe returns, so each call is one activation
      // with its own creation nonce. Its result is stored by Zapier as subscribeData.
      let pending;
      const store = { get: () => pending, set: value => { pending = value || undefined; } };
      const { owned, secret } = await withThrottling(z, () => hooks.activate(bundle.authData, bundle.targetUrl, key, bundle.inputData.subscriptionKey, transport(z), 'zapier', store));
      // Store only ciphertext in Zapier’s subscription data.
      return { ...owned, signingSecretBox: protectSecret(secret, signingKey(bundle.authData, key, bundle.inputData.subscriptionKey)) };
    },
    async performUnsubscribe(z, bundle) {
      const owned = bundle.subscribeData;
      await withThrottling(z, () => hooks.unsubscribe(bundle.authData, owned.id, owned.url, owned.group, owned.subscriptionKey, transport(z), 'zapier', owned.markerName, owned.region)); return {};
    },
    async perform(z, bundle) {
      // Zapier documents bundle.rawRequest headers as Camel-Case with an Http- prefix
      // (except Content-Type and Content-Length). Accept that form and the plain name, once.
      const incoming = bundle.rawRequest?.headers;
      if (!hooks.authenticate(bundle.authData, key, bundle.inputData.subscriptionKey, incoming, ['', 'http-'])) throw new z.errors.Error('Webhook authentication failed.', 'WebhookAuthentication', 401);
      // Verify the exact raw bytes before parsing. A missing secret (subscribed before verification
      // existed) or a missing raw body fails closed; reconcile or recreate the owned webhook before enabling the Zap.
      const raw = bundle.rawRequest?.content;
      const secret = restoreSecret(bundle.subscribeData?.signingSecretBox, signingKey(bundle.authData, key, bundle.inputData.subscriptionKey));
      if (typeof raw !== 'string' || !hooks.verify(secret, raw, incoming, ['', 'http-'])) throw new z.errors.Error('Webhook authentication failed.', 'WebhookAuthentication', 401);
      let body;
      try { body = JSON.parse(raw); } catch { throw new z.errors.Error('Invalid webhook body.', 'InvalidEvent', 400); }
      try { return [hooks.envelope(body, key)]; }
      catch { throw new z.errors.Error('Invalid webhook event.', 'InvalidEvent', 400); }
    },
    async performList() { return [require('./shared/samples.json')[key]]; },
    sample: require('./shared/samples.json')[key],
    outputFields: [{ key: 'id', type: 'string' }, { key: 'connection', type: 'string' }, { key: 'externalId', type: 'string' }, { key: 'timestamp', type: 'datetime' }, { key: 'event', type: 'string' }, ...(eventOutputs[key] || [])],
  },
}]));
module.exports = {
  version: require('./package.json').version, platformVersion,
  authentication: {
    type: 'custom', connectionLabel: '{{projectId}}',
    fields: [
      { key: 'apiKey', label: 'Project Token', type: 'password', required: true, helpText: 'A restricted project token. Connection testing requires connections:read.' },
      { key: 'projectId', label: 'Project ID', type: 'string', required: true },
      { key: 'region', label: 'Project Region', type: 'string', required: true, choices: { eu: 'Europe', br: 'Brazil' } },
    ],
    async test(z, bundle) { await withThrottling(z, () => core.execute('listConnections', {}, bundle.authData, transport(z), 'zapier')); return { projectId: bundle.authData.projectId }; },
  },
  creates, triggers,
};
