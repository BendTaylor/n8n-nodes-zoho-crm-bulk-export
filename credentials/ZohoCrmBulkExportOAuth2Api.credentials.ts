import type { Icon, ICredentialType, INodeProperties } from 'n8n-workflow';

export class ZohoCrmBulkExportOAuth2Api implements ICredentialType {
	name = 'zohoCrmBulkExportOAuth2Api';

	displayName = 'Zoho CRM Bulk Export OAuth2 API';

	// Inherit n8n's generic OAuth2 flow: client ID/secret fields, the Connect
	// button, encrypted token storage and automatic token refresh.
	extends = ['oAuth2Api'];

	icon: Icon = {
		light: 'file:../nodes/ZohoCrmBulkExport/zohoCrmBulkExport.svg',
		dark: 'file:../nodes/ZohoCrmBulkExport/zohoCrmBulkExport.dark.svg',
	};

	documentationUrl =
		'https://github.com/BendTaylor/n8n-nodes-zoho-crm-bulk-export#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Data Center',
			name: 'accountsUrl',
			type: 'options',
			options: [
				{ name: 'Australia (zoho.com.au)', value: 'https://accounts.zoho.com.au' },
				{ name: 'Canada (zohocloud.ca)', value: 'https://accounts.zohocloud.ca' },
				{ name: 'China (zoho.com.cn)', value: 'https://accounts.zoho.com.cn' },
				{ name: 'Europe (zoho.eu)', value: 'https://accounts.zoho.eu' },
				{ name: 'India (zoho.in)', value: 'https://accounts.zoho.in' },
				{ name: 'Japan (zoho.jp)', value: 'https://accounts.zoho.jp' },
				{ name: 'United States (zoho.com)', value: 'https://accounts.zoho.com' },
			],
			default: 'https://accounts.zoho.eu',
			description: 'The region your Zoho account lives in. Check the domain you log in on.',
		},
		// The hidden fields below fill in values the parent oAuth2Api type expects.
		{
			displayName: 'Grant Type',
			name: 'grantType',
			type: 'hidden',
			default: 'authorizationCode',
		},
		{
			displayName: 'Authorization URL',
			name: 'authUrl',
			type: 'hidden',
			default: '={{$self["accountsUrl"]}}/oauth/v2/auth',
		},
		{
			displayName: 'Access Token URL',
			name: 'accessTokenUrl',
			type: 'hidden',
			default: '={{$self["accountsUrl"]}}/oauth/v2/token',
		},
		{
			displayName: 'Scope',
			name: 'scope',
			type: 'hidden',
			// Read-only: run bulk read jobs, read records, and list modules and fields.
			default:
				'ZohoCRM.bulk.read,ZohoCRM.modules.READ,ZohoCRM.settings.modules.READ,ZohoCRM.settings.fields.READ',
		},
		{
			displayName: 'Auth URI Query Parameters',
			name: 'authQueryParameters',
			type: 'hidden',
			// offline = also give us a refresh token; consent = do so on every reconnect.
			default: 'access_type=offline&prompt=consent',
		},
		{
			displayName: 'Authentication',
			name: 'authentication',
			type: 'hidden',
			// Zoho reads the client ID and secret from the request body, not a header.
			default: 'body',
		},
	];
}
