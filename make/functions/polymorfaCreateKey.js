function polymorfaCreateKey(key, url, region) {

if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid webhook creation nonce.');
iml.polymorfaOrigin(region);
const seed = JSON.stringify(['polymorfa-attach-v1', 'make', region, iml.polymorfaCallback(url), null]);
return 'integration-create-' + iml.sha256(iml.sha256(seed, 'hex'), 'hex', key);
}
