import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class VocalStackApi implements ICredentialType {
	name = 'vocalStackApi';

	displayName = 'VocalStack API';

	icon: Icon = { light: 'file:../icons/vocalstack.svg', dark: 'file:../icons/vocalstack.dark.svg' };

	documentationUrl = 'https://github.com/vocalstack/n8n-nodes-vocalstack#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'Create a key at https://app.vocalstack.com under Developers → API keys',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.vocalstack.com',
			description: 'Leave as is unless VocalStack gave you another API address',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl.replace(/\\/+$/, "")}}',
			url: '/v1/me',
			method: 'GET',
		},
	};
}
