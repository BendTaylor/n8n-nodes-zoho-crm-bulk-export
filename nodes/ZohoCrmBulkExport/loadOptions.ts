import type { ILoadOptionsFunctions, INodePropertyOptions } from 'n8n-workflow';

import { zohoRequest } from './zohoApi';

// Zoho's bulk read documentation excludes these modules.
const UNSUPPORTED_MODULES = ['Notes', 'Attachments', 'Emails'];

interface ZohoModule {
	api_name: string;
	plural_label: string;
	api_supported: boolean;
}

interface ZohoField {
	api_name: string;
	field_label: string;
}

/** Fills the Module list with the modules of the connected Zoho account. */
export async function getModules(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const response = await zohoRequest.call(this, '/crm/v8/settings/modules');
	const modules = (response?.modules ?? []) as ZohoModule[];

	return modules
		.filter((module) => module.api_supported && !UNSUPPORTED_MODULES.includes(module.api_name))
		.map((module) => toOption(module.plural_label, module.api_name))
		.sort(byName);
}

/** Fills the Fields list with the fields of the chosen module. */
export async function getFields(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const moduleName = this.getCurrentNodeParameter('module') as string;
	if (!moduleName) return [];

	const response = await zohoRequest.call(this, '/crm/v8/settings/fields', {
		qs: { module: moduleName },
	});
	const fields = (response?.fields ?? []) as ZohoField[];

	return fields.map((field) => toOption(field.field_label, field.api_name)).sort(byName);
}

/** Shows the API name too, because labels can be translated, renamed or used twice. */
function toOption(label: string, apiName: string): INodePropertyOptions {
	return { name: label === apiName ? label : `${label} (${apiName})`, value: apiName };
}

function byName(a: INodePropertyOptions, b: INodePropertyOptions): number {
	return a.name.localeCompare(b.name);
}
