function polymorfaRecovery(code, status, retryAfter, write) {
function recovery(code, status, retryAfter, write) {
  const advice = {
    signing_secret_unavailable: ' Review the matching webhook in Polymorfa. After confirming it belongs to this trigger, remove it and activate the trigger again.',
    invalid_region: ' Select Europe or Brazil for the project connection.',
    idempotency_completed: ' The original write completed. Recover its original result; do not send again with a new key.',
    subscription_receipt_deleted: ' The webhook created by this activation was deleted. Activate the trigger again to register a new one.',
    invalid_username: ' Use 3 to 35 characters.',
    invalid_username_key: ' Use 4 digits, or 6 uppercase letters and digits, as text.',
    username_not_available: ' This username is taken or WhatsApp does not allow it. Check another username.',
    username_change_limit: ' WhatsApp limits how often a Connection can change its username. Wait before trying again.',
    username_change_blocked: ' WhatsApp does not allow this Connection to change its username.',
    username_not_found: ' No WhatsApp account has this username.',
    username_key_required: ' This person protects their username with a key. Enter the correct Username Key.',
    username_key_rate_limited: ' WhatsApp limited attempts to use this username key. Wait before trying again.',
    operation_not_supported: ' This Connection does not support the operation. Usernames need a Linked Devices Connection.',
  };
  const keyed = write !== 'repeatable';
  const wait = retryAfter === undefined ? '' : ` Wait at least ${retryAfter} seconds${keyed ? '; preserve the same key and start time' : ''}.`;
  // These answers come before a send, so its idempotency key stays usable.
  const unsent = write === true && /^username_(not_found|key_required|key_rate_limited)$/.test(code) ? ' Nothing was sent.' : '';
  if (advice[code]) return advice[code] + unsent + (code.includes('username') ? wait : '');
  // A write that ended in a server error or is still running has an uncertain outcome, whatever its code.
  if (!/unknown|reconciliation/.test(code) && code !== 'idempotency_in_progress' && !(write && status >= 500)) return wait;
  return (keyed ? ' Reconcile the original write before retrying. Keep its key and start time.' : ' The change may have been applied. Get the username of the Connection before trying again.') + wait;
}
return recovery(code, status, retryAfter, write);
}
