function polymorfaUsername(action, p) {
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
function username(value) {
  // People write a username with or without a leading @. WhatsApp's own form has none.
  const name = required(value, 'username').trim().replace(/^@/, '');
  if (name.length < 3 || name.length > 35 || /[\s@]/.test(name)) throw new IntegrationError('invalid_username');
  return name;
}
function usernameKey(value) {
  if (typeof value !== 'string' || !/^(?:[0-9]{4}|[A-Z0-9]{6})$/.test(value)) throw new IntegrationError('invalid_username_key');
  return value;
}
function usernameRequest(action, p) {
  const path = 'profile/username';
  // A lookup cannot carry a key here: the API takes it in the URL, which platforms log.
  if (action === 'resolveUsername') return { method: 'GET', path: 'identities/resolve', query: { username: username(p.username) } };
  if (action === 'getUsername') return { method: 'GET', path };
  if (action === 'checkUsername') return { method: 'GET', path: path + '/availability', query: { username: username(p.username) } };
  if (action === 'setUsername') return { method: 'PUT', path, body: { username: username(p.username) } };
  if (action === 'removeUsername') return { method: 'DELETE', path };
  if (action === 'setUsernameKey') return { method: 'PUT', path: path + '/key', body: { key: usernameKey(p.newUsernameKey) } };
  if (action === 'removeUsernameKey') return { method: 'DELETE', path: path + '/key' };
  throw new IntegrationError('unknown_action');
}
return usernameRequest(action, p);
}
