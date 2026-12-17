function polymorfaOrigin(region) {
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
return messagingOrigin(region);
}
