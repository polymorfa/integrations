function polymorfaResult(status, headers, body, method, repeatable) {
class IntegrationError extends Error {
  constructor(code, status = 0, requestId, retryAfter, write = false) {
    super(`Polymorfa ${code}${status ? ` (HTTP ${status})` : ''}${requestId ? `. Request: ${requestId}` : ''}.${iml.polymorfaRecovery(code, status, retryAfter, write)}`);
    this.name = 'IntegrationError'; this.code = code; this.status = status;
    this.requestId = requestId; this.retryAfter = retryAfter;
  }
}
function safeCode(v, fallback) { return typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v) ? v : fallback; }
function parseResponse(response) {
  const status = response.status;
  let body = response.body;
  try { if (typeof body === 'string') body = JSON.parse(body); } catch {
    if (status >= 200 && status < 300) throw new IntegrationError('invalid_response', status);
    body = undefined;
  }
  if (status < 200 || status >= 300) {
    const code = safeCode(body?.error?.code, status >= 500 ? 'outcome_unknown' : status >= 300 && status < 400 ? 'redirect_refused' : 'request_failed');
    const h = Object.fromEntries(Object.entries(response.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    const retry = /^\d+$/.test(h['retry-after'] || '') ? Number(h['retry-after']) : undefined;
    throw new IntegrationError(code, status, safeCode(body?.error?.request_id || h['x-request-id'], undefined), retry, typeof response.method === 'string' && response.method.toUpperCase() !== 'GET' && (response.repeatable ? 'repeatable' : true));
  }
  if (!body || typeof body !== 'object') throw new IntegrationError('invalid_response', status);
  return body;
}
return parseResponse({ status, headers, body, method, repeatable });
}
