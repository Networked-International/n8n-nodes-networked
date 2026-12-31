import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class NetworkedApi implements ICredentialType {
	name = 'networkedApi';

	displayName = 'Networked API';

	icon: Icon = { light: 'file:../icons/networked.svg', dark: 'file:../icons/networked.dark.svg' };

	documentationUrl = 'https://github.com/Networked-International/n8n-nodes-networked#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'In Networked open Admin Pages > API > API keys and create a key with the write (or admin) scope',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'hidden',
			default: '',
		},
	];

	// Every call carries the key and tells Networked it came from n8n.
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'x-api-key': '={{$credentials.apiKey}}',
				'x-networked-client': 'n8n',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl || "https://backend.networked.co"}}',
			url: '/api/v1/global/api-keys/me',
		},
	};
}
