# PDF Extractor

PDF Extractor is a web application that converts bank and credit card statements from
PDF to Excel or CSV. Statements are processed entirely within the browser and are not
uploaded. Each extracted row is verified against the running balance or the totals
printed on the statement, so that the reliability of the result is visible to the user.

**Live application:** <https://pdf-extractor-two-blue.vercel.app/>

![The statement displayed beside the extracted table. One balance does not reconcile; the application shows the calculation, highlights the printed line and proposes a correction.](docs/check.png)

*All screenshots show fictitious statements.*

## Table of Contents

1. [Features](#features)
2. [Usage](#usage)
3. [Supported Statements](#supported-statements)
4. [Architecture](#architecture)
5. [Project Structure](#project-structure)
6. [Installation](#installation)
7. [Testing](#testing)
8. [Configuration](#configuration)
9. [Deployment](#deployment)
10. [Usage Statistics](#usage-statistics)
11. [API Reference](#api-reference)
12. [Security and Privacy](#security-and-privacy)
13. [Known Limitations](#known-limitations)
14. [Adding Support for a Bank](#adding-support-for-a-bank)
15. [Troubleshooting](#troubleshooting)
16. [Author and Contributions](#author-and-contributions)
17. [License](#license)

## Features

| Feature | Description |
|---------|-------------|
| Local processing | Reading, verification and export take place on the user's device. |
| Layout independence | Tables are located by the position of the text rather than by bank-specific templates. |
| Verification | Every row is compared with the running balance or with the totals printed on a card statement. |
| Verified corrections | A correction is proposed only if it reduces the number of rows in doubt. |
| Protected files | Password-protected statements are supported. The password is not stored. |
| Scanned statements | Pages without a text layer are read by optical character recognition (OCR) in the browser. |
| Manual editing | Values and column assignments can be changed, and every change can be undone. |
| Export | Dates and amounts are written to `.xlsx` as typed values. Export to `.csv` is also available. |
| Responsive interface | The interface adapts to mobile devices and provides light and dark themes. |

## Usage

1. **Select a statement.** Choose a PDF or drop it onto the page. Processing begins
   immediately. A protected file prompts for its password.
2. **Review the result.** The heading states whether the rows reconcile, for example
   "All 46 rows add up". Where a row is in doubt, the application presents the
   calculation and allows the user to accept the proposed value, retain the printed
   value or enter another.
3. **Export the table.** Select **Download Excel** or **CSV**.

If columns have been identified incorrectly, select **Columns are wrong?** and specify
the content of each column.

| Column assignment | Mobile view |
|-------------------|-------------|
| <img src="docs/columns.png" width="560" alt="The column assignment screen, with a selection above the first rows of each printed column"> | <img src="docs/phone.png" width="220" alt="A row in doubt, as presented on a mobile device"> |

## Supported Statements

The browser engine contains no bank-specific code. It identifies the header row by the
meaning of its headings, determines the extent of each column, joins wrapped lines and
verifies the result arithmetically.

| Statement | Browser engine | Server reader (optional) |
|-----------|----------------|--------------------------|
| HDFC Bank account | Tested with simulated statements | Verified with a genuine statement |
| Kotak Mahindra Bank account | Tested with simulated statements | Verified with a genuine statement |
| HDFC Bank credit card (current and earlier layouts) | Tested with simulated statements | Not supported |
| Scanned statements | Tested with simulated scans | Not supported |
| Other banks | Expected to work where each row has a date and an amount | Expected to work where each transaction occupies one table row |

> **Note:** The browser engine has not yet been verified with genuine statements. Users
> should review the verification result before relying on exported data.

## Architecture

The application consists of a React front end, which performs all processing, and an
optional Flask service, which records usage events and provides an alternative reader.

### Processing

Each statement is processed entirely on the user's device.

```mermaid
flowchart LR
    subgraph device["Browser (user's device)"]
        pdf([PDF<br/>statement]) --> read["<b>Read</b><br/>pdf.js, or OCR<br/>for scanned pages"]
        read --> extract["<b>Extract</b><br/>header, columns<br/>and rows"]
        extract --> verify["<b>Verify</b><br/>balances and<br/>printed totals"]
        verify <-->|Rows in doubt| review["<b>Review</b><br/>proposed<br/>corrections"]
        verify --> export([Excel or<br/>CSV file])
    end

    classDef ends fill:#1b4f9c,stroke:#1b4f9c,color:#ffffff
    class pdf,export ends
    style device fill:none,stroke:#1b4f9c,stroke-width:2px
```

### Communication with the Server

Dotted arrows show the only data that the application sends to the server. A
password-protected PDF is sent with the password entered for it. Rows returned by the
alternative reader pass through the same verification.

```mermaid
flowchart LR
    subgraph device["Browser (user's device)"]
        page["<b>Application</b><br/>React"]
    end
    subgraph server["Server (optional)"]
        reader["<b>Alternative reader</b><br/>Flask, PyMuPDF"]
        events["<b>Usage events</b><br/>Flask"] --> db[("PostgreSQL")]
    end
    page -.->|PDF, only at the user's request| reader
    page -.->|Event names only| events

    style device fill:none,stroke:#1b4f9c,stroke-width:2px
    style server fill:none,stroke:#7a8794,stroke-dasharray:6 4
```

### Technology

| Layer | Technology |
|-------|------------|
| Front end | React 19, TypeScript, Vite, Material UI |
| PDF processing | pdf.js and Tesseract.js in the browser; PyMuPDF on the server |
| Excel export | Custom writer based on fflate in the browser; openpyxl on the server |
| Back end | Python 3.12, Flask |
| Event storage | PostgreSQL, or SQLite for local development |

### Server Reader

`backend/app.py` contains the original reader, based on PyMuPDF. It is used only when a
user selects **Upload PDF**, which is offered on the column assignment screen and when no
table has been found.

PyMuPDF returns all HDFC Bank transactions on a page as a single table row, with a
variable number of narration lines for each transaction. The function
`group_narration_lines()` restores the individual narrations by detecting the end of
each block, in the following order of priority:

1. `Ref <digits>` within a line, for example `01/01/2026 Ref 600114982784`
2. A line ending in `Ref`, followed by a line that contains only digits
3. `Value Dt DD/MM/YYYY` without `Ref`, as printed for some ACH and ECS debits

If these markers are too infrequent, the lines are distributed evenly. In that case,
narration text may be assigned to the wrong transaction.

## Project Structure

```
pdf-extractor/
├── backend/
│   ├── app.py               Flask API and server reader
│   ├── analytics.py         Event storage (PostgreSQL or SQLite)
│   ├── test_api.py          API tests
│   └── requirements.txt     Python dependencies
├── src/
│   ├── App.tsx              Application state, reading and export
│   ├── statement.ts         Statement state: interpretation, correction, summary
│   ├── checks.ts            Conversion of doubts into questions with corrections
│   ├── components/          User interface components
│   ├── engine/              Table extraction, independent of browser and React
│   ├── read/                Integration of pdf.js and Tesseract
│   ├── export/              Excel and CSV writers
│   ├── theme.ts             Light and dark themes
│   └── types.ts             Shared type definitions
├── tests/                   Engine tests, browser tests and simulated statements
├── scripts/copy-assets.mjs  Copies the pdf.js and OCR files to public/vendor
├── docs/                    Images used in this document
├── vite.config.ts           Build configuration and Content Security Policy
├── render.yaml              Back-end deployment configuration
└── vercel.json              Front-end deployment configuration
```

## Installation

### Prerequisites

- [Node.js](https://nodejs.org/) 22.13 or later
- [Python](https://www.python.org/downloads/) 3.12, required only for the back end

### Setup

```bash
git clone https://github.com/sivaprasathm93/pdf-extractor.git
cd pdf-extractor
npm install

# Optional: back end
pip install -r backend/requirements.txt
```

### Running the Application

The front end operates independently. The back end is required only for usage counters
and the server reader, and runs as a separate process.

```bash
npm run dev       # front end, http://localhost:5173
npm run backend   # back end, http://localhost:5000
```

### Available Commands

| Purpose | Command |
|---------|---------|
| Start the front end | `npm run dev` |
| Start the back end | `npm run backend` |
| Create a production build | `npm run build` |
| Preview the production build | `npm run preview` |
| Check types | `npm run typecheck` |
| Run the API tests | `npm test` |
| Run the engine tests | `npm run test:engine` |
| Run the browser tests | `npm run test:browser` |
| Regenerate the simulated statements | `npm run fixtures` |

The commands `backend`, `test` and `fixtures` use the Python launcher for Windows (`py`).
On other systems, run the corresponding script directly, for example
`python3.12 backend/app.py`.

## Testing

| Suite | Scope |
|-------|-------|
| API tests | 32 checks covering password handling, preview isolation, upload validation, export, access control and event storage |
| Engine tests | 89 tests, including 600 randomly generated layouts and the correction of a single misread digit in every row of five statements |
| Browser tests | 14 scenarios performed on the production build in Microsoft Edge or Google Chrome |

The browser tests require a current build:

```bash
npm run build && npm run test:browser
```

Additional options:

- **Further random layouts:** set `FIRST_SEED`, for example
  `FIRST_SEED=1000 npm run test:engine`.
- **API tests on PostgreSQL:** set `TEST_DATABASE_URL` to the address of an **empty**
  database. By default, the tests use a temporary SQLite file.

All statements in `tests/fixtures` are generated by `tests/make_fixtures.py`, which
requires PyMuPDF and Pillow. Genuine statements must never be added to the repository.

## Configuration

### Front End

| Variable | Description | Default |
|----------|-------------|---------|
| `VITE_API_URL` | Address of the API, including `/api`. It is read at build time, because it forms part of the Content Security Policy. | `http://localhost:5000/api` |

### Back End

| Variable | Description | If not set |
|----------|-------------|------------|
| `ALLOWED_ORIGINS` | Comma-separated list of origins permitted to call the API | All origins are permitted |
| `ANALYTICS_TOKEN` | Access key for the usage statistics and the event list | Both are disabled |
| `DATABASE_URL` | PostgreSQL connection string for event storage | Events are stored in a local SQLite file |
| `ENABLE_DEBUG_ENDPOINT` | Enables `POST /api/debug` when set to `1`, `true` or `yes`. It must not be enabled in production, as it returns statement contents. | The endpoint returns 404 |

## Deployment

| Component | Platform | Configuration |
|-----------|----------|---------------|
| Front end | Vercel | `vercel.json` |
| Back end | Render | `render.yaml` |

1. In Vercel, set `VITE_API_URL` to the address of the deployed API, for example
   `https://<service>.onrender.com/api`.
2. In Render, set `ALLOWED_ORIGINS` to the address of the front end.
3. In Render, set `ANALYTICS_TOKEN` and `DATABASE_URL` to enable
   [usage statistics](#usage-statistics).

Services on Render's free plan are suspended after a period of inactivity, which delays
the next request. `GET /health` is available for uptime monitoring.

## Usage Statistics

The owner can view usage statistics by appending `#stats` to the address of the
application and entering the value of `ANALYTICS_TOKEN`. The page presents visitors,
visits, statements read and files saved for the last 7, 30 or 90 days, together with the
outcome of each reading.

Events consist solely of a name from a fixed list (`EVENT_TYPES` in
`backend/analytics.py`). They do not contain file names, bank names, amounts or row
counts. This principle must be observed when new events are introduced.

Without `DATABASE_URL`, events are lost whenever the file system of the host is reset,
which occurs on every restart of a free Render service. A hosted PostgreSQL database is
therefore recommended. As of December 2026, free databases on Render expire after 30
days, whereas the free plan of [Neon](https://neon.com/pricing) has no time limit.

## API Reference

| Method | Endpoint | Description | Access |
|--------|----------|-------------|--------|
| `POST` | `/api/upload` | Extracts transactions from an uploaded PDF | Public |
| `POST` | `/api/preview-upload` | Accepts a PDF for preview only | Public |
| `GET` | `/api/preview/<id>` | Returns an uploaded PDF | Holder of the identifier |
| `POST` | `/api/export` | Converts transactions to an Excel file | Public |
| `POST` | `/api/track` | Records an event and returns the public totals | Public |
| `GET` | `/api/analytics` | Returns the public totals | Public |
| `GET` | `/api/analytics/summary?days=30` | Returns all counts by day | `ANALYTICS_TOKEN` |
| `GET` | `/api/analytics/events` | Returns recent events, including IP addresses | `ANALYTICS_TOKEN` |
| `POST` | `/api/debug` | Returns the raw tables and text of a PDF | `ENABLE_DEBUG_ENDPOINT` |
| `GET` | `/health` | Reports the status of the service | Public |

Restricted analytics endpoints require the header `Authorization: Bearer <token>`.

Successful uploads return `{"success": true, …}`. A protected PDF returns HTTP 200 with
`{"password_required": true, "error": "…"}`, because a password request is part of the
normal procedure. Failures return `{"error": "…"}` with a 4xx or 5xx status.

## Security and Privacy

### Processing in the Browser

- Reading, OCR, preview and export are performed on the user's device. All required
  components, including fonts and the OCR language model, are served by the application.
- A Content Security Policy restricts the connections of the production build to the
  application itself and the configured API.
- Usage events contain a name only. The API stores the IP address and browser
  identification of the visitor with each event until they are deleted by the owner.

### Files Submitted to the Server Reader

The following provisions apply only to files that a user explicitly uploads:

- Each upload is stored under a random 32-character identifier, which prevents access to
  or replacement of files belonging to other users. Any holder of the identifier can
  retrieve the file until it is deleted.
- Files older than 30 minutes are deleted when the next upload is received.
- Passwords are used to open the document and are not stored. For protected files, a
  decrypted copy is retained for the preview and is subject to the same deletion rule.
- Uploads are limited to 50 MB.

### Requirements for Production

- `ALLOWED_ORIGINS` should be set.
- `ENABLE_DEBUG_ENDPOINT` must not be set.
- `backend/analytics.db` contains IP addresses and must not be committed. It is excluded
  by `.gitignore`.

## Known Limitations

- `POST /api/track` does not require authentication. Usage figures can therefore be
  inflated and should be regarded as indicative.
- Uploaded files are stored on the local file system of the server. Operating more than
  one instance would require shared storage.

## Adding Support for a Bank

### Browser Engine

1. Open the statement and select **Columns are wrong?**. If reassigning a column resolves
   the problem, add the wording of the heading to `HEADINGS` in `src/engine/headers.ts`.
2. Otherwise, select **Save report**. The report describes the position of the text, with
   names and numbers concealed.
3. Reproduce the layout as a simulated statement in `tests/make_fixtures.py`, add it to
   `tests/statements.test.ts` and adapt the engine until the tests pass.

### Server Reader

1. Start the back end with `ENABLE_DEBUG_ENDPOINT=1` and submit the file to
   `POST /api/debug` to examine the data returned by PyMuPDF.
2. If each transaction occupies one row, add any missing heading to `map_columns()`.
3. If transactions are merged into one row, add the narration markers of the bank to
   `group_narration_lines()`.
4. If the date format is not recognised, add it beside `DATE_PATTERN` and
   `DATE_PATTERN_ALT` and include it in `match_date()`.
5. Run `npm test` and update [Supported Statements](#supported-statements).

## Troubleshooting

| Symptom | Resolution |
|---------|------------|
| No transactions are found | Select **Read as pictures**, or **Set the columns** if a table was detected. |
| "The server did not answer" is displayed | Confirm that the back end is running, that it has been updated to the latest version and that `VITE_API_URL` is correct. |
| The browser console reports CORS errors | Add the address of the front end to `ALLOWED_ORIGINS`. |
| A new API address has no effect | Set `VITE_API_URL` and create a new build. |
| The footer does not display usage counters | The back end is unavailable. All other functions remain operational. |
| Usage counters return to zero | Set `DATABASE_URL`. |
| `POST /api/debug` returns 404 | The endpoint is disabled by default. See [Configuration](#configuration). |
| Narrations are merged or displaced in the server reader | Add the narration markers of the bank to `group_narration_lines()`. |
| "File is too large" is displayed | Uploads are limited by `MAX_UPLOAD_MB` in `backend/app.py`. |
| The type check reports missing React types | Run `npm install`. |

## Author and Contributions

PDF Extractor is developed and maintained by
[sivaprasathm93](https://github.com/sivaprasathm93).

Questions and defects may be reported through
[GitHub Issues](https://github.com/sivaprasathm93/pdf-extractor/issues). Statements
contain confidential information and must not be attached to an issue. The layout report
created by **Save report** should be provided instead.

## License

This project is licensed under the MIT License.
