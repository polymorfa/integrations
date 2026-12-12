function polymorfaRequest(action, p, auth) {
class IntegrationError extends Error {
  constructor(code, status = 0, requestId, retryAfter, write = false) {
    // A write that ended in a server error or is still running has an uncertain outcome, whatever its code.
    const uncertain = /unknown|reconciliation/.test(code) || code === 'idempotency_in_progress' || (write && status >= 500);
    const wait = retryAfter !== undefined ? ` Wait at least ${retryAfter} seconds; preserve the same key and start time.` : '';
    const recovery = code === 'signing_secret_unavailable' ? ' Review the matching webhook in Polymorfa. After confirming it belongs to this trigger, remove it and activate the trigger again.' : code === 'invalid_region' ? ' Select Europe or Brazil for the project connection.' : code === 'idempotency_completed' ? ' The original write completed. Recover its original result; do not send again with a new key.' : code === 'subscription_receipt_deleted' ? ' The webhook created by this activation was deleted. Activate the trigger again to register a new one.' : uncertain ? ' Reconcile the original write before retrying. Keep its key and start time.' + wait : wait;
    super(`Polymorfa ${code}${status ? ` (HTTP ${status})` : ''}${requestId ? `. Request: ${requestId}` : ''}.${recovery}`);
    this.name = 'IntegrationError'; this.code = code; this.status = status;
    this.requestId = requestId; this.retryAfter = retryAfter;
  }
}
function messagingOrigin(region) {
  if (region === 'eu') return 'https://eu.messaging.polymorfa.com';
  if (region === 'br') return 'https://br.messaging.polymorfa.com';
  throw new IntegrationError('invalid_region');
}
const VERSION = '2026-09-22', MAX_WRITE_AGE = 3300000;
function required(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new IntegrationError(`invalid_${name}`);
  return value;
}
function segment(value, name) {
  required(value, name);
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(value)) throw new IntegrationError(`invalid_${name}`);
  return value;
}
function connectionSegment(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(value) || value === '.' || value === '..') throw new IntegrationError('invalid_connection');
  return encodeURIComponent(value);
}
function headers(auth, provider) {
  const token = required(auth.apiKey, 'project_token');
  if (/[\r\n]/.test(token)) throw new IntegrationError('invalid_project_token');
  segment(auth.projectId, 'project_id');
  return { Authorization: `Bearer ${token}`, 'Polymorfa-Version': VERSION, 'Content-Type': 'application/json', 'User-Agent': `polymorfa-${provider}/0.1.0` };
}
function writeHeaders(p, now = Date.now()) {
  const key = required(p.idempotencyKey, 'idempotency_key');
  if (Buffer.byteLength(key, 'utf8') > 255 || /[\x00-\x1f\x7f]/.test(key)) throw new IntegrationError('invalid_idempotency_key');
  const created = Date.parse(required(p.writeCreatedAt, 'write_started_at'));
  if (!Number.isFinite(created) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(p.writeCreatedAt) || created > now + 60000 || now - created >= MAX_WRITE_AGE) throw new IntegrationError('write_requires_reconciliation');
  return { 'Idempotency-Key': key };
}
function buildRequest(action, p, auth, provider = 'integration', now) {
  const origin = messagingOrigin(auth.region);
  let r;
  if (['sendText', 'sendTemplate', 'sendMedia', 'react'].includes(action)) r = { method: 'POST', url: `${origin}/v1/${connectionSegment(p.connection)}/messages/${action === 'react' ? 'react' : 'send'}`, body: iml.polymorfaBody(action, p) };
  else if (action === 'listConnections') r = { method: 'GET', url: origin + '/v1/connections', query: { projectId: auth.projectId } };
  else if (action === 'listTemplates') r = { method: 'GET', url: `${origin}/v1/projects/${segment(p.projectSlug, 'project_slug')}/templates` };
  else if (action === 'apiRequest') r = iml.polymorfaAdvanced(p, auth);
  else throw new IntegrationError('unknown_action');
  r.headers = { ...headers(auth, provider), ...(r.method === 'POST' ? writeHeaders(p, now) : {}) };
  return r;
}
return buildRequest(action, p, auth, 'make');
}
