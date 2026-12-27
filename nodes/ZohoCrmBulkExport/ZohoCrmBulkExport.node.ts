import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { csvToObjects } from './csv';
import type { Filters } from './filters';
import { buildCriteria } from './filters';
import { getFields, getModules } from './loadOptions';
import { extractCsv } from './unzip';
import { createJob, downloadResult, waitForJob } from './zohoApi';

// Above this number Zoho ignores the selection and exports every field.
const MAX_FIELDS = 200;

export class ZohoCrmBulkExport implements INodeType {
	// Everything the editor needs to draw the node. No code runs from here.
	description: INodeTypeDescription = {
		displayName: 'Zoho CRM Bulk Export',
		name: 'zohoCrmBulkExport',
		icon: { light: 'file:zohoCrmBulkExport.svg', dark: 'file:zohoCrmBulkExport.dark.svg' },
		group: ['input'],
		version: [1],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["module"]}}',
		description: 'Export large numbers of Zoho CRM records with the Bulk Read API',
		defaults: { name: 'Zoho CRM Bulk Export' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'zohoCrmBulkExportOAuth2Api', required: true }],
		properties: [
			{
				displayName: 'Module Name or ID',
				name: 'module',
				type: 'options',
				required: true,
				typeOptions: { loadOptionsMethod: 'getModules' },
				default: 'Contacts',
				description:
					'The Zoho CRM module to export. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [{ name: 'Export', value: 'export', action: 'Export records in bulk' }],
				default: 'export',
			},
			{
				displayName: 'Field Names or IDs',
				name: 'fields',
				type: 'multiOptions',
				// Load the list again when another module is chosen.
				typeOptions: { loadOptionsMethod: 'getFields', loadOptionsDependsOn: ['module'] },
				default: [],
				description:
					'The fields to export. Leave empty to export all fields. Zoho always adds the record ID. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				description: 'Export only some of the records. Without filters, all records are exported.',
				options: [
					{
						displayName: 'After',
						name: 'after',
						type: 'dateTime',
						default: '',
						description:
							'Start of the period, including this moment. Uses the time zone of the workflow.',
					},
					{
						displayName: 'Before',
						name: 'before',
						type: 'dateTime',
						default: '',
						description:
							'End of the period, excluding this moment. Uses the time zone of the workflow.',
					},
					{
						displayName: 'Combine Conditions',
						name: 'combine',
						type: 'options',
						options: [
							{ name: 'All Must Match (AND)', value: 'AND' },
							{ name: 'Any Can Match (OR)', value: 'OR' },
						],
						default: 'AND',
						description: 'How to combine the conditions with each other',
					},
					{
						displayName: 'Conditions',
						name: 'conditions',
						type: 'fixedCollection',
						typeOptions: { multipleValues: true },
						placeholder: 'Add Condition',
						default: {},
						description: 'Export only records that match. Dates and conditions must both match.',
						options: [
							{
								displayName: 'Condition',
								name: 'values',
								values: [
									{
										displayName: 'Field Name or ID',
										name: 'field',
										type: 'options',
										typeOptions: { loadOptionsMethod: 'getFields', loadOptionsDependsOn: ['module'] },
										default: '',
										description:
											'The field to check. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
									},
									{
										displayName: 'Operator',
										name: 'operator',
										type: 'options',
										options: [
											{ name: 'Contains', value: 'contains' },
											{ name: 'Does Not Contain', value: 'not_contains' },
											{ name: 'Ends With', value: 'ends_with' },
											{ name: 'Equals', value: 'equal' },
											{ name: 'Greater Than', value: 'greater_than' },
											{ name: 'Greater Than or Equal', value: 'greater_equal' },
											{ name: 'Is Empty', value: 'is_empty' },
											{ name: 'Is False', value: 'is_false' },
											{ name: 'Is Not Empty', value: 'is_not_empty' },
											{ name: 'Is Not One Of', value: 'not_in' },
											{ name: 'Is One Of', value: 'in' },
											{ name: 'Is True', value: 'is_true' },
											{ name: 'Less Than', value: 'less_than' },
											{ name: 'Less Than or Equal', value: 'less_equal' },
											{ name: 'Not Equal', value: 'not_equal' },
											{ name: 'Starts With', value: 'starts_with' },
										],
										default: 'equal',
										description: 'Not every operator works on every type of field',
									},
									{
										displayName: 'Value',
										name: 'value',
										type: 'string',
										default: '',
										displayOptions: {
											hide: { operator: ['is_empty', 'is_false', 'is_not_empty', 'is_true'] },
										},
										description:
											'For "Is One Of" and "Is Not One Of", separate up to 20 values with commas. Write dates like 2026-01-31T09:00:00+01:00.',
									},
								],
							},
						],
					},
					{
						displayName: 'Date Field',
						name: 'dateField',
						type: 'options',
						options: [
							{ name: 'Created', value: 'created' },
							{ name: 'Created or Modified', value: 'createdOrModified' },
							{ name: 'Modified', value: 'modified' },
						],
						default: 'createdOrModified',
						description:
							'Which date After and Before look at. If you do not add this, it is Created or Modified.',
					},
				],
			},
			{
				displayName: 'Output',
				name: 'output',
				type: 'options',
				required: true,
				options: [
					{
						name: 'CSV File',
						value: 'file',
						description: 'One file per 200,000 records. Uses less memory for large exports.',
					},
					{ name: 'Rows', value: 'rows', description: 'One item per record' },
				],
				default: 'rows',
				description: 'What the node returns',
			},
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: true,
				displayOptions: { show: { output: ['rows'] } },
				description: 'Whether to return all results or only up to a given limit',
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 50,
				displayOptions: { show: { output: ['rows'], returnAll: [false] } },
				description: 'Max number of results to return',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				options: [
					{
						displayName: 'Max Wait (Seconds)',
						name: 'maxWait',
						type: 'number',
						typeOptions: { minValue: 1 },
						default: 600,
						description: 'How long to wait for Zoho to finish one job (up to 200,000 records) before failing',
					},
					{
						displayName: 'Poll Interval (Seconds)',
						name: 'pollInterval',
						type: 'number',
						typeOptions: { minValue: 1 },
						default: 5,
						description: 'How long to pause between two status checks',
					},
				],
			},
		],
	};

	// Functions the editor calls to fill the lists above.
	methods = { loadOptions: { getModules, getFields } };

	// Runs once per execution and receives all input items together.
	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const moduleName = this.getNodeParameter('module', i) as string;
				const fields = this.getNodeParameter('fields', i) as string[];
				if (fields.length > MAX_FIELDS) {
					throw new NodeOperationError(
						this.getNode(),
						`Select at most ${MAX_FIELDS} fields, or none to export all fields`,
					);
				}
				const options = this.getNodeParameter('options', i) as {
					maxWait?: number;
					pollInterval?: number;
				};

				const filters = this.getNodeParameter('filters', i, {}) as Filters;
				const criteria = buildCriteria(filters, this.getTimezone());

				const asFile = this.getNodeParameter('output', i) === 'file';
				const returnAll = asFile || (this.getNodeParameter('returnAll', i) as boolean);
				const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i) as number);

				// One job returns at most 200,000 records, so repeat until Zoho has no more.
				let pageToken: string | undefined;
				let rowCount = 0;
				let part = 0;
				do {
					const jobId = await createJob.call(this, moduleName, fields, criteria, pageToken);
					const result = await waitForJob.call(
						this,
						jobId,
						options.maxWait ?? 600,
						options.pollInterval ?? 5,
					);
					if (result.count === 0) break; // nothing matched, so there is nothing to download

					const zip = await downloadResult.call(this, result.download_url);
					const csv = await extractCsv(zip);

					part++;

					if (asFile) {
						const fileName = `${moduleName}-${part}.csv`;
						returnData.push({
							json: { module: moduleName, part, records: result.count, fileName },
							binary: { data: await this.helpers.prepareBinaryData(csv, fileName, 'text/csv') },
							pairedItem: { item: i },
						});
					} else {
						// A loop, not push(...rows): spreading 200,000 arguments overflows the stack.
						for (const row of csvToObjects(csv.toString('utf8'))) {
							if (rowCount === limit) break;
							returnData.push({ json: row, pairedItem: { item: i } });
							rowCount++;
						}
					}

					if (rowCount >= limit || !result.more_records) break;

					// Never cut data off silently.
					if (!result.next_page_token) {
						throw new NodeOperationError(
							this.getNode(),
							'Zoho has more records, but did not say how to continue. The export is incomplete.',
						);
					}
					pageToken = result.next_page_token;
				} while (pageToken);
			} catch (error) {
				// "On Error: Continue" in the node settings: pass the error on as data.
				if (this.continueOnFail()) {
					returnData.push({ json: { error: error.message }, pairedItem: { item: i } });
					continue;
				}
				// HTTP errors arrive as NodeApiError: keep the status code and Zoho's response.
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				// Everything else: our own checks, a broken zip, a timeout.
				throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
			}
		}

		// Outer array = outputs, inner array = items. This node has one output.
		return [returnData];
	}
}
