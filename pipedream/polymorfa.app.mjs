import { axios } from '@pipedream/platform';
import core from './common/core.cjs';
import hooks from './common/hooks.cjs';

export default {
  type: 'app', app: 'polymorfa',
  propDefinitions: {
    connection: { type: 'string', label: 'Connection', description: 'Exact Polymorfa Connection identifier, kept as a string.' },
  },
  methods: {
    auth() { return { apiKey: this.$auth.api_key, projectId: this.$auth.project_id, region: this.$auth.region }; },
    transport($) {
      return async request => {
        const result = await axios($, { url: request.url, method: request.method, headers: request.headers, params: request.query, data: request.body, maxRedirects: 0, validateStatus: () => true, returnFullResponse: true, timeout: 25000 });
        return { status: result.status, headers: result.headers, body: result.data };
      };
    },
    execute($, action, input) { return core.execute(action, input, this.auth(), this.transport($), 'pipedream'); },
    // store: the source's $.service.db view of this activation's pending creation nonce.
    activate($, url, group, key, store) { return hooks.activate(this.auth(), url, group, key, this.transport($), 'pipedream', store); },
    unsubscribe($, owned) { return hooks.unsubscribe(this.auth(), owned.id, owned.url, owned.group, owned.subscriptionKey, this.transport($), 'pipedream', owned.markerName, owned.region); },
    authenticate(group, key, headers) { return hooks.authenticate(this.auth(), group, key, headers); },
    verify(secret, rawBody, headers) { return hooks.verify(secret, rawBody, headers); },
    envelope(body, group) { return hooks.envelope(body, group); },
  },
};
