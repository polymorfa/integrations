// Generated from shared/catalog.cjs.
import polymorfa from '../../polymorfa.app.mjs';
import core from '../../common/core.cjs';
export default {
  key: "polymorfa-messageReceived", name: "New Message", description: "Triggers when a message is received.",
  version: '0.1.0', type: 'source', dedupe: 'unique',
  sampleEmit: {"id":"0190f2a4-6c1e-7b9d-9f3a-2e8c4d5b6a71","connection":"739182640518203","timestamp":"2026-11-01T12:00:00.000Z","event":"message.received","payload":{"id":"739182640518204","whatsapp_ids":{"linked_devices":"SYNTHETIC-EXAMPLE"},"conversation":{"id":"739182640518205","username":"example"},"fromMe":false,"timestamp":1793534400,"pushName":"Synthetic contact","isGroup":false,"type":"text","text":"Synthetic setup sample. No customer message was read."}},
  props: { polymorfa, db: '$.service.db', http: { type: '$.interface.http', customResponse: true },
    subscriptionKey: { type: 'string', label: 'Subscription Key', description: 'Unique stable label for this source. Events are project-wide.' } },
  hooks: {
    async activate() {
      const store = { get: () => this.db.get('pendingCreation'), set: value => this.db.set('pendingCreation', value || null) };
      this.db.set('signingSecret', null);
      const { owned, secret } = await this.polymorfa.activate(undefined, this.http.endpoint, "messageReceived", this.subscriptionKey, store);
      this.db.set('ownedSubscription', owned);
      this.db.set('signingSecret', secret);
    },
    async deactivate() {
      if (this.db.get('pendingCreation')) throw new core.IntegrationError('subscription_requires_reconciliation');
      const owned = this.db.get('ownedSubscription');
      if (owned) { await this.polymorfa.unsubscribe(undefined, owned); this.db.set('ownedSubscription', null); }
      this.db.set('signingSecret', null);
      this.db.set('pendingCreation', null);
    },
  },
  async run(event) {
    if (!this.polymorfa.authenticate("messageReceived", this.subscriptionKey, event.headers) || !this.polymorfa.verify(this.db.get('signingSecret'), event.bodyRaw, event.headers)) { this.http.respond({ status: 401 }); return; }
    let data;
    try { data = this.polymorfa.envelope(JSON.parse(event.bodyRaw), "messageReceived"); } catch { this.http.respond({ status: 400 }); return; }
    this.$emit(data, { id: data.id, summary: data.event, ts: Date.parse(data.timestamp) });
    this.http.respond({ status: 200 });
  },
};
