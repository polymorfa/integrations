// Generated from shared/. Run npm run generate.
'use strict';

const { createHmac, timingSafeEqual, randomUUID } = require('node:crypto');
const { events } = require('./catalog.cjs');
const { messagingOrigin, headers, segment, required, parseResponse, IntegrationError } = require('./core.cjs');
function identity(auth, group, subscriptionKey) {
  if (!events[group]) throw new IntegrationError('invalid_event_group');
  required(subscriptionKey, 'subscription_key');
  if (subscriptionKey.length > 200) throw new IntegrationError('invalid_subscription_key');
  const scope = JSON.stringify(['polymorfa-webhook-v1', segment(auth.projectId, 'project_id'), group, subscriptionKey]);
  const derive = label => createHmac('sha256', required(auth.apiKey, 'project_token')).update(`${label}:${scope}`).digest('hex');
  return { name: `X-Polymorfa-Integration-Token-${derive('marker').slice(0, 24)}`, value: derive('receiver'), key: derive('create') };
}
function callback(url) {
  let u; try { u = new URL(url); } catch { throw new IntegrationError('invalid_callback'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.hash) throw new IntegrationError('invalid_callback');
  return u.href;
}
function sameCallback(a, b) {
  try { return callback(a) === callback(b); } catch { return false; }
}
const NONCE = /^[A-Za-z0-9_-]{16,128}$/;
function creationKey(markerKey, nonce) {
  if (typeof nonce !== 'string' || !NONCE.test(nonce)) throw new IntegrationError('invalid_creation_nonce');
  return 'integration-create-' + createHmac('sha256', markerKey).update(nonce).digest('hex');
}
function owns(hook, auth, url, group, subscriptionKey, recordedMarker, cleanupTypes) {
  const marker = (recordedMarker || identity(auth, group, subscriptionKey).name).toLowerCase();
  const types = cleanupTypes || events[group]?.types;
  return types && hook && hook.owner === 'project' && hook.projectId === auth.projectId && sameCallback(hook.url, url) && hook.format === 'native' && hook.enabled === true &&
    Array.isArray(hook.headers) && hook.headers.some(h => h.name.toLowerCase() === marker) && Array.isArray(hook.eventTypes) &&
    hook.eventTypes.length === types.length && types.every(t => hook.eventTypes.includes(t));
}
async function call(auth, transport, provider, method, path, body, key, query) {
  const origin = messagingOrigin(auth.region);
  let response;
  try { response = await transport({ method, url: origin + path, headers: { ...headers(auth, provider), ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body ? { body } : {}), ...(query ? { query } : {}) }); }
  catch { throw new IntegrationError(method === 'GET' ? 'network_error' : 'subscription_outcome_unknown'); }
  return parseResponse({ ...response, method });
}
async function find(auth, url, group, subscriptionKey, transport, provider) {
  let cursor; const seen = new Set(); const matches = [];
  for (let i = 0; i < 100; i++) {
    const r = await call(auth, transport, provider, 'GET', `/v1/projects/${segment(auth.projectId, 'project_id')}/webhooks`, undefined, undefined, { limit: 100, ...(cursor ? { cursor } : {}) });
    if (!Array.isArray(r.data)) throw new IntegrationError('invalid_subscription_response');
    const marker = identity(auth, group, subscriptionKey).name.toLowerCase();
    if (r.data.some(h => !sameCallback(h.url, url) && h.headers?.some(v => v.name.toLowerCase() === marker))) throw new IntegrationError('subscription_key_already_in_use');
    for (const hook of r.data) {
      const marked = hook.headers?.some(v => v.name.toLowerCase() === marker);
      if ((marked || sameCallback(hook.url, url)) && !owns(hook, auth, url, group, subscriptionKey)) throw new IntegrationError('subscription_changed_requires_reconciliation');
      if (owns(hook, auth, url, group, subscriptionKey)) matches.push(hook);
    }
    if (!r.page?.hasMore) {
      if (matches.length > 1) throw new IntegrationError('duplicate_owned_subscriptions');
      return matches[0];
    }
    if (typeof r.page.nextCursor !== 'string' || seen.has(r.page.nextCursor)) throw new IntegrationError('invalid_subscription_pagination');
    cursor = r.page.nextCursor; seen.add(cursor);
  }
  throw new IntegrationError('subscription_inventory_requires_reconciliation');
}
// A fresh create returns the signing secret once. An inventory or replay does not.
const SECRET = /^[\x21-\x7e]{16,512}$/;
function validSecret(value) { return typeof value === 'string' && SECRET.test(value); }
async function subscribe(auth, url, group, subscriptionKey, transport, provider, nonce) {
  url = callback(url);
  const marker = identity(auth, group, subscriptionKey);
  const createKey = creationKey(marker.key, nonce);
  const record = hook => ({ id: hook.id, url, group, subscriptionKey, markerName: marker.name, region: auth.region });
  // Returns { owned, secret }. `secret` goes to provider-private state only.
  const existing = await find(auth, url, group, subscriptionKey, transport, provider);
  if (existing) throw new IntegrationError('signing_secret_unavailable');
  let r;
  try {
    // The adapter persists or derives the same creation identity across retries.
    r = await call(auth, transport, provider, 'POST', `/v1/projects/${segment(auth.projectId, 'project_id')}/webhooks`, { url, eventTypes: events[group].types, format: 'native', enabled: true, headers: [{ name: marker.name, value: marker.value }] }, createKey);
  } catch (error) {
    if (error instanceof IntegrationError && error.status >= 400 && error.status < 500) throw error;
    // A lost response may follow a successful create. Reconcile; never blindly create again.
    const recovered = await find(auth, url, group, subscriptionKey, transport, provider);
    if (recovered) throw new IntegrationError('signing_secret_unavailable');
    throw new IntegrationError('subscription_requires_reconciliation');
  }
  if (!owns(r.data?.webhook, auth, url, group, subscriptionKey)) throw new IntegrationError('invalid_subscription_receipt');
  // An idempotency receipt may outlive its deleted webhook. Verify live ownership.
  const live = await find(auth, url, group, subscriptionKey, transport, provider);
  if (live && live.id === r.data.webhook.id) {
    if (r.data.idempotency?.replayed || !validSecret(r.data.secret)) throw new IntegrationError('signing_secret_unavailable');
    return { owned: record(live), secret: r.data.secret };
  }
  if (!live) {
    try { await call(auth, transport, provider, 'GET', `/v1/projects/${segment(auth.projectId, 'project_id')}/webhooks/${segment(r.data.webhook.id, 'webhook_id')}`); }
    catch (error) {
      // A stale inventory, a fresh write or a generic proxy 404 cannot prove deletion.
      if (error.status === 404 && error.code === 'resource_not_found' &&
          r.data.idempotency?.replayed === true && r.data.idempotency.key === createKey) {
        const deleted = new IntegrationError('subscription_receipt_deleted');
        deleted.deletedWebhookId = r.data.webhook.id;
        throw deleted;
      }
    }
  }
  throw new IntegrationError('subscription_receipt_requires_reconciliation');
}
function creation(url, group, subscriptionKey, region) {
  return { nonce: randomUUID(), url: callback(url), group, subscriptionKey, region, startedAt: new Date().toISOString() };
}
// Store: provider-private { get(), set(value) } for this trigger's pending creation.
// Returns { owned, secret }; the caller stores `secret` in provider-private state.
async function activate(auth, url, group, subscriptionKey, transport, provider, store) {
  messagingOrigin(auth.region);
  const target = callback(url);
  let pending = await store.get();
  if (pending && (pending.url !== target || pending.region !== auth.region || pending.group !== group || pending.subscriptionKey !== subscriptionKey || typeof pending.nonce !== 'string' || !NONCE.test(pending.nonce) || typeof pending.startedAt !== 'string' || !Number.isFinite(Date.parse(pending.startedAt)) || Date.parse(pending.startedAt) > Date.now() + 60_000)) throw new IntegrationError('subscription_requires_reconciliation');
  if (pending && Date.now() - Date.parse(pending.startedAt) >= 23 * 60 * 60 * 1000) {
    // Expiry forbids another create, but a read may prove the original effect.
    // Missing, changed or ambiguous inventory never clears an uncertain nonce.
    const existing = await find(auth, target, group, subscriptionKey, transport, provider);
    if (!existing) throw new IntegrationError('subscription_requires_reconciliation');
    await store.set(null);
    throw new IntegrationError('signing_secret_unavailable');
  }
  if (!pending) pending = creation(target, group, subscriptionKey, auth.region);
  // Save before the create so an uncertain retry of this activation sends the same key.
  await store.set(pending);
  let result;
  try { result = await subscribe(auth, target, group, subscriptionKey, transport, provider, pending.nonce); }
  catch (error) {
    // Clear a spent nonce only when the previous create target is established.
    if (error.code === 'subscription_receipt_deleted' || error.code === 'signing_secret_unavailable') await store.set(null);
    throw error;
  }
  await store.set(null);
  return result;
}
async function unsubscribe(auth, id, url, group, subscriptionKey, transport, provider, recordedMarker, recordedRegion) {
  if (recordedRegion !== undefined && recordedRegion !== auth.region) throw new IntegrationError('subscription_ownership_mismatch');
  // Cleanup only: the accepted pre-rename trigger stored this exact group and
  // filter set. It never enters registration, authentication or event emission.
  let cleanupTypes;
  if (group === 'numberState') {
    required(subscriptionKey, 'subscription_key');
    if (subscriptionKey.length > 200) throw new IntegrationError('subscription_ownership_mismatch');
    // Like current-group cleanup, ownership comes from the private receipt and
    // the live project/callback/filter/header checks, even after token rotation.
    if (typeof recordedMarker !== 'string' || !/^X-Polymorfa-Integration-Token-[a-f0-9]{24}$/i.test(recordedMarker)) throw new IntegrationError('subscription_ownership_mismatch');
    cleanupTypes = ['session.status', 'session.connected', 'session.logged_out'];
  } else if (!events[group]) throw new IntegrationError('invalid_event_group');
  const path = `/v1/projects/${segment(auth.projectId, 'project_id')}/webhooks/${segment(id, 'webhook_id')}`;
  let hook;
  try { hook = (await call(auth, transport, provider, 'GET', path)).data; }
  catch (error) { if (error.status === 404) return; throw error; }
  // Disabled hooks remain owned and may be deleted; all other ownership checks still apply.
  if (!owns({ ...hook, enabled: true }, auth, url, group, subscriptionKey, recordedMarker, cleanupTypes)) throw new IntegrationError('subscription_ownership_mismatch');
  await call(auth, transport, provider, 'DELETE', path, undefined, `integration-delete-${id}`);
}
function authenticate(auth, group, subscriptionKey, incomingHeaders, prefixes = ['']) {
  const expected = identity(auth, group, subscriptionKey);
  const names = prefixes.map(p => (p + expected.name).toLowerCase());
  const entries = Object.entries(incomingHeaders || {}).filter(([k]) => names.includes(k.toLowerCase()));
  if (entries.length !== 1 || typeof entries[0][1] !== 'string' || !/^[a-f0-9]{64}$/.test(entries[0][1])) return false;
  return timingSafeEqual(Buffer.from(entries[0][1]), Buffer.from(expected.value));
}
// Verifies X-Webhook-Signature: lowercase hex HMAC-SHA256 of the exact raw body bytes. Fails closed.
function verify(secret, rawBody, incomingHeaders, prefixes = ['']) {
  if (!validSecret(secret) || !(Buffer.isBuffer(rawBody) || typeof rawBody === 'string')) return false;
  const names = prefixes.map(p => (p + 'x-webhook-signature').toLowerCase());
  const entries = Object.entries(incomingHeaders || {}).filter(([k]) => names.includes(k.toLowerCase()));
  if (entries.length !== 1 || typeof entries[0][1] !== 'string' || !/^[a-f0-9]{64}$/.test(entries[0][1])) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  return timingSafeEqual(Buffer.from(entries[0][1]), Buffer.from(expected));
}
function envelope(body, group) {
  if (!events[group] || !body || typeof body !== 'object' || Array.isArray(body) || typeof body.id !== 'string' || !body.id || typeof body.connection !== 'string' || !body.connection || typeof body.timestamp !== 'string' || !Number.isFinite(Date.parse(body.timestamp)) || !events[group].types.includes(body.event) || !body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload)) throw new IntegrationError('invalid_event');
  // Copy the defined envelope only. Never export arbitrary top-level transport fields.
  return { id: body.id, connection: body.connection, ...(typeof body.externalId === 'string' ? { externalId: body.externalId } : {}), timestamp: body.timestamp, event: body.event, payload: body.payload };
}
module.exports = { identity, callback, sameCallback, creationKey, creation, owns, find, subscribe, activate, unsubscribe, authenticate, verify, validSecret, envelope };
