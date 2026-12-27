# n8n-nodes-zoho-crm-bulk-export

An [n8n](https://n8n.io) community node that exports Zoho CRM records with the [Bulk Read API](https://www.zoho.com/crm/developer/docs/api/v8/bulk-read/overview.html).

n8n's built-in Zoho CRM node reads records in pages of 200. This node starts a bulk read job for up to 200,000 records, waits until it is ready, downloads and unzips the CSV, and returns one n8n item per record or a CSV file. If there are more records, it runs the next job by itself.

It works with every module the Bulk Read API supports, such as Leads, Contacts, Accounts, Deals, Calls, Tasks, Meetings and custom modules.

![Demo workflow](demo/screenshot.png)

## How it works

1. `POST /crm/bulk/v8/read` creates the export job.
2. `GET /crm/bulk/v8/read/{id}` is polled until the job is `COMPLETED`.
3. The zip file is downloaded and unzipped in memory.
4. The CSV is parsed into rows. Empty cells become `null`; all other values stay strings, so long record IDs and leading zeros survive.
5. While Zoho reports more records, the next job continues with the page token of the last one.

## Installation

In a self-hosted n8n, open **Settings > Community nodes > Install** and enter `n8n-nodes-zoho-crm-bulk-export`.

Until this node is verified by n8n, the owner of the n8n instance must set the environment variable `N8N_UNVERIFIED_PACKAGES_ENABLED=true` and restart n8n. Without it, recent n8n versions do not show the **Install** button.

## Credentials

1. Open the Zoho API console for your region, for example <https://api-console.zoho.eu>, and add a **Server-based Application**.
2. In n8n, create a **Zoho CRM Bulk Export OAuth2 API** credential and copy its **OAuth Redirect URL** into the Zoho application.
3. Copy the client ID and secret from Zoho into n8n, choose your data center, and click **Connect my account**.

The credential asks for read-only access:

| Scope | Used for |
| --- | --- |
| `ZohoCRM.bulk.read` | Running bulk read jobs |
| `ZohoCRM.modules.READ` | Reading the records |
| `ZohoCRM.settings.modules.READ` | Filling the module list |
| `ZohoCRM.settings.fields.READ` | Filling the field lists |

## Parameters

| Parameter | Description |
| --- | --- |
| Module | The module to export, loaded from your Zoho account. |
| Operation | Export. |
| Fields | The fields to export, up to 200. Leave empty for all fields. Use an expression for related fields, such as `{{ ["Last_Name", "Account_Name.Account_Name"] }}`. |
| Filters: After, Before, Date Field | Only records created or modified in a period. After is included, Before is not. |
| Filters: Conditions | Only records that match, for example `Lead_Status` equals `Contacted`. Zoho does not accept every operator for every type of field. |
| Filters: Combine Conditions | Whether all conditions must match (the default), or any of them. |
| Output | One item per record, or one CSV file per 200,000 records. |
| Return All, Limit | For rows: return everything, or stop at a number of records. |
| Max Wait (Seconds) | Fail if one job takes longer than this. Default 600. |
| Poll Interval (Seconds) | Pause between status checks. Default 5. |

To export only recent changes, add the filter After and set it to `{{ $now.minus({ days: 2 }) }}`.

The node runs once per input item, so each item starts its own export job.

## Demo workflow

Import [`demo/zoho-contacts-bulk-export.json`](demo/zoho-contacts-bulk-export.json) into n8n and select your credential. It exports contacts, keeps those with an email address and returns a name and email list.

Under `npm run dev`, n8n gives local nodes the prefix `CUSTOM`. Before importing, change the node type in the file to `CUSTOM.zohoCrmBulkExport`.

## Limitations

- Notes, Attachments and Emails are not supported by the Bulk Read API.
- Custom modules should work according to Zoho's documentation, but are untested.
- Exports of more than 200,000 records are tested against simulated Zoho responses only.
- Limit saves n8n items, not Zoho work: Zoho still prepares a full job.
- Zoho cannot sort the records, and its documentation does not say how deleted records are handled. Do not rely on this node to detect deletions.
- Exports are held in memory. For very large exports, choose CSV File.
- Each job costs 50 Zoho API credits.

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
