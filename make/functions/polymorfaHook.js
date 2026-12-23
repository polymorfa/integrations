function polymorfaHook(auth, group, subscriptionKey) {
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
function segment(value, name) {
  required(value, name);
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(value)) throw new IntegrationError(`invalid_${name}`);
  return value;
}
const events = {"messageReceived":{"label":"New Message","description":"Triggers when a message is received.","types":["message.received"]},"messageState":{"label":"Message State Changed","description":"Triggers when a message is sent, acknowledged, failed or updated.","types":["message.sent","message.ack","message.failed","message.update"]},"connectionState":{"label":"Connection State Changed","description":"Triggers when a Connection changes state, connects or logs out.","types":["connection.status","connection.connected","connection.logged_out"]},"callEnded":{"label":"Call Ended","description":"Triggers when a call ends.","types":["call.ended"]},"contactUsernameUpdated":{"label":"Contact Username Changed","description":"Triggers when a person sets, changes or removes their WhatsApp username.","types":["contact.username_updated"]},"profileUsernameUpdated":{"label":"Connection Username Changed","description":"Triggers when WhatsApp reports a change to the username of a Connection.","types":["profile.username_updated"]}};
if (!events[group]) throw new IntegrationError('invalid_event_group');
required(subscriptionKey, 'subscription_key');
if (subscriptionKey.length > 200) throw new IntegrationError('invalid_subscription_key');
const scope = JSON.stringify(['polymorfa-webhook-v1', segment(auth.projectId, 'project_id'), group, subscriptionKey]);
const derive = label => iml.sha256(label + ':' + scope, 'hex', auth.apiKey);
return { name: 'X-Polymorfa-Integration-Token-' + derive('marker').slice(0, 24), value: derive('receiver'), key: derive('create') };
}
