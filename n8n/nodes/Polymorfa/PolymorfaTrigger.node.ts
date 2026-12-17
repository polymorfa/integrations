import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import type { IHookFunctions, IWebhookFunctions, INodeType, INodeTypeDescription, IWebhookResponseData } from 'n8n-workflow';
import { events } from '../../shared/catalog';
import { activate, unsubscribe, authenticate, verify, validSecret, envelope, find, identity, callback } from '../../shared/hooks';
import { transport } from './transport';

type Subscription = { id: string; url: string; group: string; subscriptionKey: string; markerName: string; region?: unknown };

export class PolymorfaTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Polymorfa Trigger', name: 'polymorfaTrigger', icon: { light: 'file:polymorfa.light.svg', dark: 'file:polymorfa.dark.svg' }, group: ['trigger'], version: 1,
    subtitle: '={{$parameter["eventGroup"]}}',
    description: 'Receive authenticated project events from Polymorfa', defaults: { name: 'Polymorfa Trigger' },
    inputs: [], outputs: [NodeConnectionTypes.Main], credentials: [{ name: 'polymorfaApi', required: true }],
    webhooks: [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' }],
    properties: [
      { displayName: 'Event', name: 'eventGroup', type: 'options', default: 'messageReceived', options: Object.entries(events).map(([value, event]) => ({ name: event.label, value, description: event.description })) },
      { displayName: 'Subscription Key', name: 'subscriptionKey', type: 'string', required: true, default: '', description: 'A unique stable label for this trigger. Keep it on reactivation; use a different value for another trigger.' },
      { displayName: 'Events are project-wide. Filtering after receipt does not limit which Connections disclose events to n8n.', name: 'scopeNotice', type: 'notice', default: '' },
    ],
  };
  webhookMethods = { default: {
    async checkExists(this: IHookFunctions) {
      const auth = await this.getCredentials('polymorfaApi');
      const url = this.getNodeWebhookUrl('default')!, group = this.getNodeParameter('eventGroup') as string, subscriptionKey = this.getNodeParameter('subscriptionKey') as string;
      const found = await find(auth, url, group, subscriptionKey, transport(this), 'n8n');
      const data = this.getWorkflowStaticData('node');
      const saved = data.subscription as Subscription | undefined;
      return !!found && !!saved && validSecret(data.signingSecret) && saved.id === found.id &&
        saved.url === callback(url) && saved.group === group && saved.subscriptionKey === subscriptionKey &&
        saved.markerName === identity(auth, group, subscriptionKey).name && saved.region === auth.region;
    },
    async create(this: IHookFunctions) {
      const auth = await this.getCredentials('polymorfaApi');
      const data = this.getWorkflowStaticData('node');
      delete data.signingSecret;
      // Node static data keeps this activation's creation nonce private to n8n.
      const store = { get: () => data.pendingCreation, set: (value: unknown) => { if (value) data.pendingCreation = value; else delete data.pendingCreation; } };
      const { owned: hook, secret } = await activate(auth, this.getNodeWebhookUrl('default')!, this.getNodeParameter('eventGroup') as string, this.getNodeParameter('subscriptionKey') as string, transport(this), 'n8n', store);
      data.subscription = hook; data.signingSecret = secret; return true;
    },
    async delete(this: IHookFunctions) {
      const data = this.getWorkflowStaticData('node');
      const owned = data.subscription as Subscription | undefined;
      if (owned) {
        const auth = await this.getCredentials('polymorfaApi');
        await unsubscribe(auth, owned.id, owned.url, owned.group, owned.subscriptionKey, transport(this), 'n8n', owned.markerName, owned.region);
        delete data.subscription;
      }
      delete data.signingSecret;
      // Keep unresolved create state so the next activation can reconcile the same operation.
      return true;
    },
  } };
  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const group = this.getNodeParameter('eventGroup') as string;
    const auth = await this.getCredentials('polymorfaApi');
    // Verify the exact raw bytes n8n received, before consuming the event. No secret or no raw body fails closed.
    const secret = this.getWorkflowStaticData('node').signingSecret;
    const headers = this.getHeaderData();
    if (!authenticate(auth, group, this.getNodeParameter('subscriptionKey') as string, headers) || !verify(secret, this.getRequestObject().rawBody, headers)) {
      this.getResponseObject().status(401).end(); return { noWebhookResponse: true };
    }
    try {
      const event = envelope(JSON.parse(this.getRequestObject().rawBody.toString()), group);
      return { workflowData: [this.helpers.returnJsonArray(event)] };
    } catch (error) { throw new NodeOperationError(this.getNode(), error as Error); }
  }
}
