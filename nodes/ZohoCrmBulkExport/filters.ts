import type { IDataObject } from 'n8n-workflow';
import { tryToParseDateTime } from 'n8n-workflow';

// Zoho accepts no more conditions than this in one job.
const MAX_CONDITIONS = 25;

// Zoho's way to write "no value".
const EMPTY = '${EMPTY}';

// Which fields each choice of the Date Filter looks at.
const DATE_FIELDS: Record<string, string[]> = {
	none: [],
	created: ['Created_Time'],
	modified: ['Modified_Time'],
	createdOrModified: ['Created_Time', 'Modified_Time'],
};

export interface Condition {
	field: string;
	operator: string;
	value?: string;
}

export interface Filters {
	dateFilter: string;
	after?: unknown;
	before?: unknown;
	conditions: Condition[];
	combine: string;
}

/** Turns the filters of the form into Zoho's criteria. Returns undefined without filters. */
export function buildCriteria(filters: Filters, timezone: string): IDataObject | undefined {
	const dateFields = DATE_FIELDS[filters.dateFilter] ?? [];
	if (dateFields.length > 0 && !filters.after && !filters.before) {
		throw new Error('The Date Filter needs a date in After, Before or both');
	}

	// For every date field: after AND before. Between the date fields: OR.
	const dateRanges = dateFields.map((field) => {
		const range: IDataObject[] = [];
		if (filters.after) {
			range.push(rule(field, 'greater_equal', toZohoTime(filters.after, timezone)));
		}
		if (filters.before) {
			range.push(rule(field, 'less_than', toZohoTime(filters.before, timezone)));
		}
		return group(range, 'AND');
	});

	const datesPerField = (filters.after ? 1 : 0) + (filters.before ? 1 : 0);
	const total = dateFields.length * datesPerField + filters.conditions.length;
	if (total > MAX_CONDITIONS) {
		throw new Error(`Zoho accepts at most ${MAX_CONDITIONS} conditions, but there are ${total}`);
	}

	const parts: IDataObject[] = [];
	if (dateRanges.length > 0) parts.push(group(dateRanges, 'OR'));
	if (filters.conditions.length > 0) {
		parts.push(group(filters.conditions.map(toRule), filters.combine));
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
