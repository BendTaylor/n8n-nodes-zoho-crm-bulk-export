import assert from 'node:assert/strict';
import { test } from 'node:test';
import csv from '../dist/nodes/ZohoCrmBulkExport/csv.js';

test('keeps commas, line breaks and quotes inside a quoted cell', () => {
	assert.deepEqual(csv.parseCsv('a,b\r\n"x, y","say ""hi""\nbye"\r\n'), [
		['a', 'b'],
		['x, y', 'say "hi"\nbye'],
	]);
});

test('reads the last row without a final line break', () => {
	assert.deepEqual(csv.parseCsv('a,b\n1,'), [['a', 'b'], ['1', '']]);
});

test('cleans rows: no BOM, empty becomes null, blank lines dropped, IDs stay exact', () => {
	assert.deepEqual(csv.csvToObjects('\uFEFFid,Phone\n554023000000527001,\n\n2,0201\n'), [
		{ id: '554023000000527001', Phone: null },
		{ id: '2', Phone: '0201' },
	]);
});

test('returns no rows for an empty export', () => {
	assert.deepEqual(csv.csvToObjects(''), []);
	assert.deepEqual(csv.csvToObjects('id,Email\n'), []);
});
