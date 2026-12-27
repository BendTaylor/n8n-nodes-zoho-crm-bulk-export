/**
 * Splits CSV text into rows of cells.
 * split('\n') and split(',') are not enough: a quoted cell may contain commas,
 * line breaks and doubled quotes. So read one character at a time and remember
 * whether we are inside quotes.
 */
export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let inQuotes = false;

	for (let i = 0; i < text.length; i++) {
		const char = text[i];

		if (inQuotes) {
			if (char === '"' && text[i + 1] === '"') {
				cell += '"'; // "" inside quotes means one literal quote
				i++; // skip the second one
			} else if (char === '"') {
				inQuotes = false;
			} else {
				cell += char; // commas and line breaks are normal text here
			}
		} else if (char === '"') {
			inQuotes = true;
		} else if (char === ',') {
			row.push(cell);
			cell = '';
		} else if (char === '\n') {
			row.push(cell);
			rows.push(row);
			row = [];
			cell = '';
		} else if (char !== '\r') {
			cell += char; // \r is dropped, so Windows line endings work too
		}
	}

	// The last row may not end with a line break.
	if (cell !== '' || row.length > 0) {
		row.push(cell);
		rows.push(row);
	}
	return rows;
}

/** Turns CSV text into one clean object per record, with the header row as keys. */
export function csvToObjects(text: string): Array<Record<string, string | null>> {
	// Some exports start with an invisible byte order mark; it would end up in the first key.
	const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
	if (!header) return [];

	return rows
		.filter((row) => row.some((cell) => cell !== '')) // drop blank lines
		.map((row) => {
			const record: Record<string, string | null> = {};
			header.forEach((key, column) => {
				// Empty becomes null. Everything else stays a string on purpose: Zoho IDs are
				// too long for a JavaScript number, and phone numbers would lose leading zeros.
				record[key] = row[column] || null;
			});
			return record;
		});
}
