import type { IDataObject } from 'n8n-workflow';
import { tryToParseDateTime } from 'n8n-workflow';

// Zoho accepts no more conditions than this in one job.
const MAX_CONDITIONS = 25;

// Zoho's way to write "no value".
const EMPTY = '${EMPTY}';

// Which fields each choice of Date Field looks at.
const DATE_FIELDS = {
	created: ['Created_Time'],
	modified: ['Modified_Time'],
	createdOrModified: ['Created_Time', 'Modified_Time'],
};

export interface Condition {
	field: string;
	operator: string;
	value?: string;
}

/** The Filters menu of the node. It only contains what the user added. */
export interface Filters {
	dateField?: keyof typeof DATE_FIELDS;
	after?: unknown;
	before?: unknown;
	conditions?: { values?: Condition[] };
	combine?: string;
}

/** Turns the filters of the form into Zoho's criteria. Returns undefined without filters. */
export function buildCriteria(filters: Filters, timezone: string): IDataObject | undefined {
	const { dateField, after, before } = filters;
	const conditions = filters.conditions?.values ?? [];

	// Added but empty, for example by an expression. Ignoring it would export too much.
	if ('after' in filters && !after) throw new Error('The filter "After" needs a date');
	if ('before' in filters && !before) throw new Error('The filter "Before" needs a date');
	if (dateField && !after && !before) {
		throw new Error('The filter "Date Field" needs a date in After, Before or both');
	}

	const dateFields = after || before ? DATE_FIELDS[dateField ?? 'createdOrModified'] : [];

	// For every date field: after AND before. Between the date fields: OR.
	const dateRanges = dateFields.map((field) => {
		const range: IDataObject[] = [];
		if (after) range.push(rule(field, 'greater_equal', toZohoTime(after, timezone)));
		if (before) range.push(rule(field, 'less_than', toZohoTime(before, timezone)));
		return group(range, 'AND');
	});

	const datesPerField = (after ? 1 : 0) + (before ? 1 : 0);
	const total = dateFields.length * datesPerField + conditions.length;
	if (total > MAX_CONDITIONS) {
		throw new Error(`Zoho accepts at most ${MAX_CONDITIONS} conditions, but there are ${total}`);
	}

	const parts: IDataObject[] = [];
	if (dateRanges.length > 0) parts.push(group(dateRanges, 'OR'));
	if (conditions.length > 0) {
		parts.push(group(conditions.map(toRule), filters.combine ?? 'AND'));
	}
	return parts.length > 0 ? group(parts, 'AND') : undefined;
}

/** One condition in Zoho's format. */
function rule(field: string, comparator: string, value: string | boolean): IDataObject {
	return { field: { api_name: field }, comparator, value };
}

/** Joins rules with AND or OR. A single rule needs no group around it. */
function group(rules: IDataObject[], operator: string): IDataObject {
	return rules.length === 1 ? rules[0] : { group: rules, group_operator: operator };
}

/** Translates one row of the Conditions list. */
function toRule({ field, operator, value }: Condition): IDataObject {
	if (!field) throw new Error('Every condition needs a field');

	// These four have no value in the form.
	if (operator === 'is_empty') return rule(field, 'equal', EMPTY);
	if (operator === 'is_not_empty') return rule(field, 'not_equal', EMPTY);
	if (operator === 'is_true') return rule(field, 'equal', true);
	if (operator === 'is_false') return rule(field, 'equal', false);

	// An expression can turn out empty. Do not guess what was meant.
	const text = String(value ?? '').trim();
	if (text === '') {
		throw new Error(`The condition on "${field}" needs a value. To find empty fields, use "Is Empty".`);
	}
	return rule(field, operator, text);
}

/** Zoho wants a time zone offset and no milliseconds, e.g. 2026-01-31T09:00:00+01:00 */
function toZohoTime(value: unknown, timezone: string): string {
	return tryToParseDateTime(value, timezone).toFormat("yyyy-MM-dd'T'HH:mm:ssZZ");
}
