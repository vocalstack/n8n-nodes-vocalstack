import type { Icon, ICredentialType, INodeProperties } from 'n8n-workflow';

export class VocalStackOAuth2Api implements ICredentialType {
	name = 'vocalStackOAuth2Api';

	extends = ['oAuth2Api'];

	displayName = 'VocalStack OAuth2 API';

	icon: Icon = { light: 'file:../icons/vocalstack.svg', dark: 'file:../icons/vocalstack.dark.svg' };

	documentationUrl = 'https://github.com/vocalstack/n8n-nodes-vocalstack#credentials';

	properties: INodeProperties[] = [
		{ displayName: 'Grant Type', name: 'grantType', type: 'hidden', default: 'pkce' },
		{
			displayName: 'Authorization URL',
			name: 'authUrl',
			type: 'hidden',
			default: 'https://app.vocalstack.com/connect',
		},
		{
			displayName: 'Access Token URL',
			name: 'accessTokenUrl',
			type: 'hidden',
			default: 'https://api.vocalstack.com/v1/connect/token',
		},
		{ displayName: 'Client ID', name: 'clientId', type: 'hidden', default: 'n8n' },
		{
			displayName: 'Client Secret',
			name: 'clientSecret',
			type: 'hidden',
			typeOptions: { password: true },
			default: '',
		},
		{ displayName: 'Scope', name: 'scope', type: 'hidden', default: 'read write' },
		{
			displayName: 'Auth URI Query Parameters',
			name: 'authQueryParameters',
			type: 'hidden',
			default: 'client_name=n8n&reach=account',
		},
		{ displayName: 'Authentication', name: 'authentication', type: 'hidden', default: 'body' },
	];
}
