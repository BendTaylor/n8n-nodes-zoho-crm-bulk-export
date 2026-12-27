import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import nodeModule from '../dist/nodes/ZohoCrmBulkExport/ZohoCrmBulkExport.node.js';

const zip = readFileSync(new URL('./fixtures/contacts.zip', import.meta.url));
const created = { data: [{ status: 'success', details: { id: '42' } }] };
const state = (name, result) => ({ data: [{ state: name, result }] });
const completed = (more_records = false) =>
	state('COMPLETED', { count: 2, download_url: '/crm/bulk/v8/read/42/result', more_records });

/** Runs the node with a fake n8n context that answers each request with the next response. */
async function run(
	responses,
	{ options = { pollInterval: 0.01 }, continueOnFail = false, ...changes } = {},
) {
	const requests = [];
	const hints = [];
	const parameters = {
		module: 'Contacts',
		fields: ['Last_Name', 'Email'],
		dateFilter: 'none',
		combine: 'AND',
		options,
		...changes,
	};
	const context = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, _item, fallback) => parameters[name] ?? fallback,
		getTimezone: () => 'Europe/Amsterdam',
		getNode: () => ({ name: 'Test', type: 'test', typeVersion: 1, parameters: {} }),
		getCredentials: async () => ({ oauthTokenData: { api_domain: 'https://zoho.test' } }),
		getExecutionCancelSignal: () => undefined,
		continueOnFail: () => continueOnFail,
		addExecutionHints: (hint) => hints.push(hint),
		helpers: {
			async httpRequestWithAuthentication(_credential, request) {
				requests.push(request);
				return responses.length > 1 ? responses.shift() : responses[0];
			},
		},
	};
	const output = await new nodeModule.ZohoCrmBulkExport().execute.call(context);
	return { output: output[0], requests, hints };
}

test('creates a job, polls until it is ready, downloads and returns rows', async () => {
	const { output, requests, hints } = await run([
		created, state('ADDED'), state('IN PROGRESS'), completed(), zip,
	]);
	assert.deepEqual(requests.map((r) => `${r.method} ${r.url}`), [
		'POST https://zoho.test/crm/bulk/v8/read',
		'GET https://zoho.test/crm/bulk/v8/read/42',
		'GET https://zoho.test/crm/bulk/v8/read/42',
		'GET https://zoho.test/crm/bulk/v8/read/42',
		'GET https://zoho.test/crm/bulk/v8/read/42/result',
	]);
	assert.deepEqual(requests[0].body.query, {
		module: { api_name: 'Contacts' },
		fields: ['Last_Name', 'Email'],
	});
	assert.equal(output.length, 2);
	assert.equal(output[0].json.Last_Name, 'Example, PhD');
	assert.equal(output[1].json.Phone, null);
	assert.deepEqual(output[1].pairedItem, { item: 0 });
	assert.equal(hints.length, 0);
});

test('warns when Zoho has more records than one job returns', async () => {
	const { hints } = await run([created, completed(true), zip]);
	assert.match(hints[0].message, /more than 200,000/);
});

test('fails clearly when Zoho rejects the job, the job fails, or it takes too long', async () => {
	await assert.rejects(run([{ data: [{ status: 'error', message: 'bad field' }] }]), /bad field/);
	await assert.rejects(run([created, state('FAILURE')]), /job 42 failed/);
	await assert.rejects(
		run([created, state('QUEUED')], { options: { maxWait: 0.05, pollInterval: 0.01 } }),
		/not ready after/,
	);
});

test('returns the error as data when the node is set to continue on error', async () => {
	const { output } = await run([created, state('FAILURE')], { continueOnFail: true });
	assert.match(output[0].json.error, /failed/);
});

test('exports all fields when none are chosen, and refuses more than 200', async () => {
	const { requests } = await run([created, completed(), zip], { fields: [] });
	assert.deepEqual(requests[0].body.query, { module: { api_name: 'Contacts' } });

	const tooMany = Array.from({ length: 201 }, (_, n) => `Field_${n}`);
	await assert.rejects(run([created], { fields: tooMany }), /at most 200 fields/);
});

/** Calls one of the functions that fill a list in the editor. */
async function load(method, response) {
	const requests = [];
	const context = {
		getCurrentNodeParameter: () => 'Leads',
		getCredentials: async () => ({ oauthTokenData: { api_domain: 'https://zoho.test' } }),
		helpers: {
			async httpRequestWithAuthentication(_credential, request) {
				requests.push(request);
				return response;
			},
		},
	};
	const node = new nodeModule.ZohoCrmBulkExport();
	return { list: await node.methods.loadOptions[method].call(context), requests };
}

test('lists only modules that can be exported, sorted by name', async () => {
	const { list } = await load('getModules', {
		modules: [
			{ api_name: 'Events', plural_label: 'Meetings', api_supported: true },
			{ api_name: 'Leads', plural_label: 'Leads', api_supported: true },
			{ api_name: 'Notes', plural_label: 'Notes', api_supported: true },
			{ api_name: 'Home', plural_label: 'Home', api_supported: false },
		],
	});
	assert.deepEqual(list, [
		{ name: 'Leads', value: 'Leads' },
		{ name: 'Meetings (Events)', value: 'Events' },
	]);
});

test('lists the fields of the chosen module', async () => {
	const { list, requests } = await load('getFields', {
		fields: [{ api_name: 'Last_Name', field_label: 'Last Name' }],
	});
	assert.deepEqual(list, [{ name: 'Last Name (Last_Name)', value: 'Last_Name' }]);
	assert.deepEqual(requests[0].qs, { module: 'Leads' });
});

test('sends the filters to Zoho', async () => {
	const { requests } = await run([created, completed(), zip], {
		dateFilter: 'modified',
		after: '2026-01-01T00:00:00',
	});
	assert.deepEqual(requests[0].body.query.criteria, {
		field: { api_name: 'Modified_Time' },
		comparator: 'greater_equal',
		value: '2026-01-01T00:00:00+01:00',
	});
});
