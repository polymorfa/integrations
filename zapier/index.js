'use strict';
const { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } = require('node:crypto');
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
    const response = await z.request({ ...(raw ? { raw: true } : {}), method: r.method, url: r.url, headers: r.headers, params: r.query, body: r.body, redirect: 'manual', skipThrowForStatus: true, throwForThrottlingEarly: false });
    const headers = typeof response.headers?.entries === 'function' ? Object.fromEntries(response.headers.entries()) : response.headers;
    return { status: response.status, headers, body: raw ? await response.text() : response.content };
  };
}
async function withThrottling(z, task) {
  try { return await task(); }
  catch (error) {
    if (error.status === 429 && z.errors?.ThrottledError) throw new z.errors.ThrottledError(error.message, error.retryAfter);
    throw error;
  }
}
function field(name) {
  const f = fields[name];
  return { key: name, label: f.label, type: 'string', required: !!f.required, helpText: f.help, ...(f.options ? { choices: f.options } : {}), ...(f.default ? { default: f.default } : {}) };
}
const creates = Object.fromEntries(Object.entries(actions).map(([key, action]) => [key, {
  key, noun: 'Result', display: { label: action.label, description: action.description },
  operation: {
    inputFields: action.fields.map(name => ({ ...field(name), ...(key !== 'apiRequest' && ['idempotencyKey', 'writeCreatedAt'].includes(name) ? { required: true } : {}) })),
    async perform(z, bundle) { return withThrottling(z, () => core.execute(key, bundle.inputData, bundle.authData, transport(z), 'zapier')); },
    sample: { data: { id: '739182640518203' } },
  },
}]));
// Zapier persists subscribeData only on success. Rebuild the same identity on
// every invocation, advancing only past an owned, replayed and deleted endpoint.
async function subscribe(z, bundle, group) {
  const { authData, targetUrl, inputData: { subscriptionKey } } = bundle;
  const url = hooks.callback(targetUrl);
  let previousId = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const seed = JSON.stringify(['polymorfa-attach-v1', 'zapier', authData.region, url, previousId]);
    const nonce = createHash('sha256').update(seed).digest('hex');
    try {
      return await hooks.subscribe(authData, url, group, subscriptionKey, transport(z), 'zapier', nonce);
    } catch (error) {
      if (error.code !== 'subscription_receipt_deleted' || !error.deletedWebhookId) throw error;
      previousId = error.deletedWebhookId;
    }
  }
  const error = new core.IntegrationError('subscription_deletion_limit');
  error.message = "Activation stopped because too many webhooks for this trigger were created and then deleted. Check the project's webhooks in Polymorfa and find out what is removing them. Wait 24 hours before activating the trigger again with the same subscription key.";
  throw error;
}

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
      const { owned, secret } = await withThrottling(z, () => subscribe(z, bundle, key));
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
    outputFields: [{ key: 'id', type: 'string' }, { key: 'connection', type: 'string' }, { key: 'externalId', type: 'string' }, { key: 'timestamp', type: 'datetime' }, { key: 'event', type: 'string' }],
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
