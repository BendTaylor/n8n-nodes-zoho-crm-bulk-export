import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { csvToObjects } from './csv';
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
		description: 'Export up to 200,000 Zoho CRM records with one bulk read job',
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
						description: 'How long to wait for Zoho to finish the job before failing',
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

				const jobId = await createJob.call(this, moduleName, fields);
				const result = await waitForJob.call(
					this,
					jobId,
					options.maxWait ?? 600,
					options.pollInterval ?? 5,
				);
				const zip = await downloadResult.call(this, result.download_url);
				const csv = await extractCsv(zip);

				// A loop, not push(...rows): spreading 200,000 arguments overflows the stack.
				for (const row of csvToObjects(csv)) {
					returnData.push({ json: row, pairedItem: { item: i } });
				}

				// Never cut data off silently.
				if (result.more_records) {
					this.addExecutionHints({
						message: `${moduleName} has more than 200,000 records. Only the first 200,000 were exported.`,
						type: 'warning',
						location: 'outputPane',
					});
				}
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
