# n8n-nodes-zoho-crm-bulk-export

An [n8n](https://n8n.io) community node that exports Zoho CRM contacts with the [Bulk Read API](https://www.zoho.com/crm/developer/docs/api/v8/bulk-read/overview.html).

n8n's built-in Zoho CRM node reads records in pages of 200. This node starts one bulk read job for up to 200,000 records, waits until it is ready, downloads and unzips the CSV, and returns one n8n item per record.

![Demo workflow](demo/screenshot.png)

## How it works

1. `POST /crm/bulk/v8/read` creates the export job.
2. `GET /crm/bulk/v8/read/{id}` is polled until the job is `COMPLETED`.
3. The zip file is downloaded and unzipped in memory.
4. The CSV is parsed into rows. Empty cells become `null`; all other values stay strings, so long record IDs and leading zeros survive.

## Installation

In a self-hosted n8n, open **Settings > Community nodes > Install** and enter `n8n-nodes-zoho-crm-bulk-export`. This works once the package is published to npm. Until then, use the development setup below.

## Credentials

1. Open the Zoho API console for your region, for example <https://api-console.zoho.eu>, and add a **Server-based Application**.
2. In n8n, create a **Zoho CRM Bulk Export OAuth2 API** credential and copy its **OAuth Redirect URL** into the Zoho application.
3. Copy the client ID and secret from Zoho into n8n, choose your data center, and click **Connect my account**.

The credential asks for two scopes only: `ZohoCRM.bulk.read` and `ZohoCRM.modules.contacts.READ`.

## Parameters

| Parameter | Description |
| --- | --- |
| Module | The module to export. Currently Contacts. |
| Operation | Export. |
| Fields | Comma-separated API names, such as `Last_Name,Email`. |
| Max Wait (Seconds) | Fail if the job takes longer than this. Default 600. |
| Poll Interval (Seconds) | Pause between status checks. Default 5. |

The node runs once per input item, so each item starts its own export job.

## Demo workflow

Import [`demo/zoho-contacts-bulk-export.json`](demo/zoho-contacts-bulk-export.json) into n8n and select your credential. It exports contacts, keeps those with an email address and returns a name and email list.

Under `npm run dev`, n8n gives local nodes the prefix `CUSTOM`. Before importing, change the node type in the file to `CUSTOM.zohoCrmBulkExport`.

## Limitations

- Contacts only.
- The first 200,000 records per run. The node shows a warning if there are more.
- The export is held in memory, so very large exports need enough RAM.

## Development

Requires Node.js 24 or later, and Docker or Podman for `npm run dev`.

```bash
npm install
npm run dev    # starts n8n on http://localhost:5678 with this node loaded
npm test       # builds, then runs the unit tests
npm run lint
```

## License

[MIT](LICENSE)
