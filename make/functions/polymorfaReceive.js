function polymorfaReceive(expectedName, expectedValue, group, headers, body) {
const types = {"messageReceived":["message.received"],"messageState":["message.sent","message.ack","message.failed","message.update"],"connectionState":["connection.status","connection.connected","connection.logged_out"],"callEnded":["call.ended"],"contactUsernameUpdated":["contact.username_updated"],"profileUsernameUpdated":["profile.username_updated"]};
const entries = Object.entries(headers || {}).filter(([key]) => key.toLowerCase() === String(expectedName).toLowerCase());
if (!expectedValue || entries.length !== 1 || entries[0][1] !== expectedValue) return false;
return !!(body && typeof body.id === 'string' && body.id && typeof body.connection === 'string' && body.connection && types[group] && types[group].includes(body.event) && typeof body.timestamp === 'string' && Number.isFinite(Date.parse(body.timestamp)) && body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload));
}
