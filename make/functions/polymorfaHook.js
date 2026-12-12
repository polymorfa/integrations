function polymorfaHook(auth, group, subscriptionKey) {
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
function required(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new IntegrationError(`invalid_${name}`);
  return value;
}
function segment(value, name) {
  required(value, name);
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(value)) throw new IntegrationError(`invalid_${name}`);
  return value;
}
const events = {"messageReceived":{"label":"New Message","description":"Triggers when a message is received.","types":["message.received"]},"messageState":{"label":"Message State Changed","description":"Triggers when a message is sent, acknowledged, failed or updated.","types":["message.sent","message.ack","message.failed","message.update"]},"connectionState":{"label":"Connection State Changed","description":"Triggers when a Connection changes state, connects or logs out.","types":["connection.status","connection.connected","connection.logged_out"]},"callEnded":{"label":"Call Ended","description":"Triggers when a call ends.","types":["call.ended"]}};
if (!events[group]) throw new IntegrationError('invalid_event_group');
required(subscriptionKey, 'subscription_key');
if (subscriptionKey.length > 200) throw new IntegrationError('invalid_subscription_key');
const scope = JSON.stringify(['polymorfa-webhook-v1', segment(auth.projectId, 'project_id'), group, subscriptionKey]);
const derive = label => iml.sha256(label + ':' + scope, 'hex', auth.apiKey);
return { name: 'X-Polymorfa-Integration-Token-' + derive('marker').slice(0, 24), value: derive('receiver'), key: derive('create') };
}
