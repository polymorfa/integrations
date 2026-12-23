function polymorfaError(status, headers, body, method, repeatable) {

try { iml.polymorfaResult(status, headers, body, method, repeatable); return 'Polymorfa invalid_response'; } catch (error) { return error.message; }
}
