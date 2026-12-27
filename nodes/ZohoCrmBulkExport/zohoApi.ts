import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
} from 'n8n-workflow';
import { NodeOperationError, sleep } from 'n8n-workflow';

const CREDENTIAL_NAME = 'zohoCrmBulkExportOAuth2Api';
const JOBS_PATH = '/crm/bulk/v8/read';

export interface JobResult {
	count: number;
	download_url: string;
	more_records: boolean;
	next_page_token?: string;
}

interface Job {
	state: string;
	result?: JobResult;
}

/** One place for every call to Zoho: adds the regional base URL and the OAuth2 token. */
export async function zohoRequest(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	path: string,
	options: Partial<IHttpRequestOptions> = {},
) {
	const credentials = await this.getCredentials(CREDENTIAL_NAME);
	const tokenData = credentials.oauthTokenData as IDataObject | undefined;

	// Zoho returns the right API host together with the token, e.g. https://www.zohoapis.eu
	if (!tokenData?.api_domain) {
		throw new NodeOperationError(
			this.getNode(),
			'The Zoho credential is not connected. Open it and click "Connect my account".',
		);
	}

	return await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL_NAME, {
		method: 'GET',
		url: `${tokenData.api_domain}${path}`,
		json: true,
		...options,
	});
}

/** Step 1: ask Zoho to prepare the export. Returns the job ID. */
export async function createJob(
	this: IExecuteFunctions,
	moduleName: string,
	fields: string[],
	criteria?: IDataObject,
	pageToken?: string,
): Promise<string> {
	const query: IDataObject = { module: { api_name: moduleName } };
	// Without a fields key, Zoho exports every field of the module.
	if (fields.length > 0) query.fields = fields;
	if (criteria) query.criteria = criteria;
	// Continue where the previous job stopped.
	if (pageToken) query.page_token = pageToken;

	const response = await zohoRequest.call(this, JOBS_PATH, {
		method: 'POST',
		body: { query, file_type: 'csv' },
	});

	// Zoho can report an error inside a successful HTTP response, so check the body too.
	const job = response?.data?.[0];
	if (job?.status !== 'success') {
		throw new NodeOperationError(
			this.getNode(),
			`Zoho did not accept the export job: ${job?.message ?? 'unexpected response'}`,
			{ description: JSON.stringify(response) },
		);
	}
	return job.details.id;
}

/** Step 2: check the job again and again until it is done, has failed, or takes too long. */
export async function waitForJob(
	this: IExecuteFunctions,
	jobId: string,
	maxWaitSeconds: number,
	pollIntervalSeconds: number,
): Promise<JobResult> {
	const deadline = Date.now() + maxWaitSeconds * 1000;

	while (Date.now() < deadline) {
		const response = await zohoRequest.call(this, `${JOBS_PATH}/${jobId}`);
		const job = response.data[0] as Job;

		if (job.state === 'COMPLETED' && job.result) return job.result;
		// Zoho's docs show FAILURE; FAILED is accepted too, to be safe.
		if (job.state === 'FAILURE' || job.state === 'FAILED') {
			throw new NodeOperationError(this.getNode(), `Zoho export job ${jobId} failed`, {
				description: JSON.stringify(job),
			});
		}

		// Still ADDED, QUEUED or IN PROGRESS.
		await sleep(pollIntervalSeconds * 1000);
		// Stop polling when the user has pressed Stop in the editor.
		this.getExecutionCancelSignal()?.throwIfAborted();
	}

	throw new NodeOperationError(
		this.getNode(),
		`Zoho export job ${jobId} was not ready after ${maxWaitSeconds} seconds`,
		{ description: 'Increase "Max Wait (Seconds)" under Options.' },
	);
}

/** Step 3: download the zip file as raw bytes. */
export async function downloadResult(
	this: IExecuteFunctions,
	downloadPath: string,
): Promise<Buffer> {
	const data = await zohoRequest.call(this, downloadPath, {
		json: false,
		// Without this the bytes are decoded as text, which corrupts a zip.
		encoding: 'arraybuffer',
	});
	return Buffer.from(data as ArrayBuffer);
}
