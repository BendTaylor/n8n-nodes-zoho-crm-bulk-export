import assert from 'node:assert/strict';
import { test } from 'node:test';
import filters from '../dist/nodes/ZohoCrmBulkExport/filters.js';

const build = (menu) => filters.buildCriteria(menu, 'Europe/Amsterdam');
const conditions = (...values) => ({ conditions: { values } });
const rule = (field, comparator, value) => ({ field: { api_name: field }, comparator, value });

test('sends no criteria without filters', () => {
	assert.equal(build({}), undefined);
});

test('writes dates with the right offset and without milliseconds', () => {
	const after = (value) => build({ dateField: 'created', after: value }).value;
	assert.equal(after('2026-01-01T10:00:00'), '2026-01-01T10:00:00+01:00'); // winter
	assert.equal(after('2026-07-01T10:00:00'), '2026-07-01T10:00:00+02:00'); // summer
	assert.equal(after('2026-07-01T10:00:00.123Z'), '2026-07-01T10:00:00+00:00');
	assert.throws(() => after('nonsense'), /not a valid date/);
});

test('created or modified: a period for each field, joined with OR', () => {
	const criteria = build({
		dateField: 'createdOrModified',
		after: '2026-01-01T00:00:00',
		before: '2026-02-01T00:00:00',
	});
	const period = (field) => ({
		group: [
			rule(field, 'greater_equal', '2026-01-01T00:00:00+01:00'),
			rule(field, 'less_than', '2026-02-01T00:00:00+01:00'),
		],
		group_operator: 'AND',
	});
	assert.deepEqual(criteria, {
		group: [period('Created_Time'), period('Modified_Time')],
		group_operator: 'OR',
	});
});

test('joins the date filter and the conditions with AND', () => {
	const criteria = build({
		dateField: 'created',
		after: '2026-01-01T00:00:00',
		combine: 'OR',
		...conditions(
			{ field: 'City', operator: 'equal', value: 'Utrecht' },
			{ field: 'City', operator: 'in', value: 'Delft,Leiden' },
		),
	});
	assert.deepEqual(criteria, {
		group: [
			rule('Created_Time', 'greater_equal', '2026-01-01T00:00:00+01:00'),
			{
				group: [rule('City', 'equal', 'Utrecht'), rule('City', 'in', 'Delft,Leiden')],
				group_operator: 'OR',
			},
		],
		group_operator: 'AND',
	});
});

test('translates the operators that need no value', () => {
	const one = (operator) => build(conditions({ field: 'X', operator }));
	assert.deepEqual(one('is_empty'), rule('X', 'equal', '${EMPTY}'));
	assert.deepEqual(one('is_not_empty'), rule('X', 'not_equal', '${EMPTY}'));
	assert.deepEqual(one('is_true'), rule('X', 'equal', true));
	assert.deepEqual(one('is_false'), rule('X', 'equal', false));
});

test('refuses incomplete filters and more than 25 conditions', () => {
	assert.throws(() => build({ dateField: 'created' }), /needs a date/);
	assert.throws(() => build(conditions({ field: 'X', operator: 'equal' })), /needs a value/);
	assert.throws(() => build(conditions({ field: '', operator: 'is_true' })), /needs a field/);
	const many = Array(24).fill({ field: 'X', operator: 'is_true' });
	assert.throws(
		() => build({ after: '2026-01-01', ...conditions(...many) }),
		/at most 25 conditions, but there are 26/,
	);
});

test('looks at created or modified when no date field is chosen', () => {
	const after = '2026-01-01T00:00:00';
	assert.deepEqual(build({ after }), build({ after, dateField: 'createdOrModified' }));
});

test('joins conditions with AND when nothing else is chosen', () => {
	const two = conditions({ field: 'X', operator: 'is_true' }, { field: 'Y', operator: 'is_true' });
	assert.equal(build(two).group_operator, 'AND');
});

test('refuses a date that was added but is empty', () => {
	assert.throws(() => build({ after: '' }), /"After" needs a date/);
	assert.throws(() => build({ after: undefined }), /"After" needs a date/);
	assert.throws(() => build({ after: '2026-01-01', before: '' }), /"Before" needs a date/);
});
