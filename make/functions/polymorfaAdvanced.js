function polymorfaAdvanced(p, auth) {
class IntegrationError extends Error {
  constructor(code, status = 0, requestId, retryAfter, write = false) {
    super(`Polymorfa ${code}${status ? ` (HTTP ${status})` : ''}${requestId ? `. Request: ${requestId}` : ''}.${iml.polymorfaRecovery(code, status, retryAfter, write)}`);
    this.name = 'IntegrationError'; this.code = code; this.status = status;
    this.requestId = requestId; this.retryAfter = retryAfter;
  }
}
function required(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new IntegrationError(`invalid_${name}`);
  return value;
}
function object(value, name) {
  let parsed = value;
  try { if (typeof value === 'string') parsed = JSON.parse(value); } catch { throw new IntegrationError(`invalid_${name}_json`); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new IntegrationError(`invalid_${name}`);
  return parsed;
}
function messagingOrigin(region) {
  if (region === 'eu') return 'https://eu.messaging.polymorfa.com';
  if (region === 'br') return 'https://br.messaging.polymorfa.com';
  throw new IntegrationError('invalid_region');
}
function advanced(p, auth) {
  const path = required(p.path, 'path');
  if (!path.startsWith('/') || path.startsWith('//') || /[%\\?#\s]/.test(path) || path.split('/').some(x => x === '.' || x === '..')) throw new IntegrationError('unsupported_path');
  const method = p.method;
  const allowed = (method === 'GET' && (path === '/platform/connections' || /^\/messaging\/projects\/[A-Za-z0-9_-]+\/templates(?:\/[A-Za-z0-9_-]+)?$/.test(path))) ||
    (method === 'POST' && /^\/messaging\/[A-Za-z0-9._-]{1,64}\/messages\/(send|react)$/.test(path));
  if (!allowed) throw new IntegrationError('unsupported_operation');
  const body = method === 'POST' ? object(p.requestBody, 'request_body') : undefined;
  if (body) {
    const keys = path.endsWith('/react') ? ['conversation', 'id', 'reaction'] : ['conversation', 'isForwarded', 'mentions', 'quotedMessage', 'content'];
    if (Object.keys(body).some(k => !keys.includes(k))) throw new IntegrationError('unsupported_request_field');
    // Request Body is a plain text field. A username key belongs in the secret field of a send action.
    if (body.conversation?.usernameKey !== undefined) throw new IntegrationError('unsupported_request_field');
  }
  return { method, url: messagingOrigin(auth.region) + path.replace(/^\/(platform|messaging)(?=\/)/, '/v1'), ...(body ? { body } : {}), ...(path === '/platform/connections' ? { query: { projectId: auth.projectId } } : {}) };
}
return advanced(p, auth);
}
