import type { IAuthenticateGeneric, ICredentialTestRequest, ICredentialType, INodeProperties } from 'n8n-workflow';

export class PolymorfaApi implements ICredentialType {
  name = 'polymorfaApi';
  displayName = 'Polymorfa API';
  documentationUrl = 'https://docs.polymorfa.com';
  icon: ICredentialType['icon'] = { light: 'file:../nodes/Polymorfa/polymorfa.light.svg', dark: 'file:../nodes/Polymorfa/polymorfa.dark.svg' };
  properties: INodeProperties[] = [
    { displayName: 'Project Token', name: 'apiKey', type: 'string', typeOptions: { password: true }, default: '', required: true },
    { displayName: 'Project ID', name: 'projectId', type: 'string', default: '', required: true, description: 'The project UUID for the token. The token needs connections:read to test the connection.' },
    { displayName: 'Project Region', name: 'region', type: 'options', options: [{ name: 'Europe', value: 'eu' }, { name: 'Brazil', value: 'br' }], default: '', required: true },
  ];
  authenticate: IAuthenticateGeneric = { type: 'generic', properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey}}', 'Polymorfa-Version': '2026-09-22' } } };
  test: ICredentialTestRequest = { request: { baseURL: '={{$credentials.region === "eu" ? "https://eu.messaging.polymorfa.com" : $credentials.region === "br" ? "https://br.messaging.polymorfa.com" : ""}}', url: '/v1/connections', disableFollowRedirect: true, qs: { projectId: '={{$credentials.projectId}}' } } };
}
