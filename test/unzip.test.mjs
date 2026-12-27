import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import unzip from '../dist/nodes/ZohoCrmBulkExport/unzip.js';

const zip = readFileSync(new URL('./fixtures/contacts.zip', import.meta.url));

test('extracts the CSV from a zip whose local header has no sizes', async () => {
	const csv = await unzip.extractCsv(zip);
	assert.match(csv.toString('utf8'), /Zoë,Tester,zoe@example\.com/);
});

test('rejects data that is not a zip', async () => {
	await assert.rejects(unzip.extractCsv(Buffer.from('<html>error</html>'.repeat(5))), /not a valid zip/);
	await assert.rejects(unzip.extractCsv(Buffer.alloc(0)), /not a valid zip/);
});
