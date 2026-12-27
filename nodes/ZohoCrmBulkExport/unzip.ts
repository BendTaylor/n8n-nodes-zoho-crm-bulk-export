/**
 * A minimal zip reader for one job: get the CSV out of Zoho's download.
 * n8n does not allow runtime dependencies in verified community nodes, so there
 * is no zip library here. Offsets come from the public zip format specification.
 *
 * A zip file looks like this:
 *   [header + data of file 1] [header + data of file 2] ... [directory] [end record]
 */

// Every zip structure starts with a 4-byte signature.
const END_RECORD = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;

const END_RECORD_SIZE = 22;

export async function extractCsv(zip: Buffer): Promise<string> {
	// 1. The end record is at the end of the file, so search backwards for it.
	let end = zip.length - END_RECORD_SIZE;
	while (end >= 0 && zip.readUInt32LE(end) !== END_RECORD) end--;
	if (end < 0) throw new Error('The download from Zoho is not a valid zip file');

	// 2. The end record says how many files there are and where the directory starts.
	const fileCount = zip.readUInt16LE(end + 10);
	let entry = zip.readUInt32LE(end + 16);

	// 3. Walk through the directory until we find a CSV file.
	for (let n = 0; n < fileCount; n++) {
		if (zip.readUInt32LE(entry) !== DIRECTORY_ENTRY) break;

		const method = zip.readUInt16LE(entry + 10);
		const compressedSize = zip.readUInt32LE(entry + 20);
		const originalSize = zip.readUInt32LE(entry + 24);
		const nameLength = zip.readUInt16LE(entry + 28);
		const extraLength = zip.readUInt16LE(entry + 30);
		const commentLength = zip.readUInt16LE(entry + 32);
		const headerStart = zip.readUInt32LE(entry + 42);
		const name = zip.toString('utf8', entry + 46, entry + 46 + nameLength);

		if (name.toLowerCase().endsWith('.csv')) {
			// 4. The data comes after the file's own header: 30 bytes + name + extra field.
			const dataStart =
				headerStart +
				30 +
				zip.readUInt16LE(headerStart + 26) +
				zip.readUInt16LE(headerStart + 28);
			const data = zip.subarray(dataStart, dataStart + compressedSize);

			const content = await decompress(data, method);
			if (content.length !== originalSize) {
				throw new Error(`"${name}" in the zip file is incomplete`);
			}
			return content.toString('utf8');
		}

		// Directory entries have variable length: 46 bytes + three variable parts.
		entry += 46 + nameLength + extraLength + commentLength;
	}

	throw new Error('The zip file from Zoho contains no CSV file');
}

async function decompress(data: Buffer, method: number): Promise<Buffer> {
	if (method === 0) return data; // stored without compression
	if (method !== 8) throw new Error(`Unsupported zip compression method ${method}`);

	// 8 = deflate. DecompressionStream is built into Node.js, no import needed.
	const stream = new Blob([new Uint8Array(data)])
		.stream()
		.pipeThrough(new DecompressionStream('deflate-raw'));
	return Buffer.from(await new Response(stream).arrayBuffer());
}
