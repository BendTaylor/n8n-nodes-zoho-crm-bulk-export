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
async function run(responses, { options = { pollInterval: 0.01 }, continueOnFail = false } = {}) {
	const requests = [];
	const hints = [];
	const parameters = { module: 'Contacts', fields: 'Last_Name, Email', options };
	const context = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name) => parameters[name],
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
