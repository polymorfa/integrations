function polymorfaOrigin(region) {
class IntegrationError extends Error {
  constructor(code, status = 0, requestId, retryAfter, write = false) {
    super(`Polymorfa ${code}${status ? ` (HTTP ${status})` : ''}${requestId ? `. Request: ${requestId}` : ''}.${iml.polymorfaRecovery(code, status, retryAfter, write)}`);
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
