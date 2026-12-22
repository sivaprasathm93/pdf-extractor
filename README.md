# 📄 PDF Extractor

Turns bank and card statement PDFs into Excel tables, inside your browser. The
PDF is not uploaded, and every row is checked against the statement's own
balance or totals, so you can see what to trust.

![A statement beside its table. One balance does not add up: the app shows the sum, marks the printed line and suggests the right figure.](docs/check.png)

<sub>All pictures show made-up statements.</sub>

## How to use it

1. **Choose or drop a PDF.** Reading starts at once. A locked file asks for its password.
2. **Read the headline.** "All 46 rows add up" means you are done. Otherwise the app
   asks about one doubtful row at a time: accept its suggestion, keep the row as
   printed, or type the right value into the table. Every change has **Undo**.
3. **Download Excel or CSV.** Dates and amounts are real dates and numbers.

If the table looks wrong, press **Columns are wrong?** and say what each column holds.

| Columns screen | On a phone |
|----------------|------------|
| <img src="docs/columns.png" width="560" alt="Each printed column with a choice above its first rows"> | <img src="docs/phone.png" width="220" alt="The question about a doubtful row on a phone"> |

## Features

- **🔒 Private** — Reading, checking and exporting happen on your device
- **📊 Any layout** — Finds the table by position, so it does not depend on one bank's layout
- **✅ Balance check** — Compares every row with the running balance, or with a card's printed totals
- **🔍 Tested suggestions** — Offers a correction only if it leaves fewer rows in doubt
- **🧾 Missing amounts** — Works out a card amount that could not be read from the printed totals
- **🖨️ Scans** — Reads pages without text with OCR, also in the browser
- **👁️ Statement beside the table** — Marks the printed line of the row you look at
- **📱 Phones and dark mode** — Shows each row as an entry of two lines on small screens

## Contents

[Supported banks](#supported-banks) · [Architecture](#architecture) ·
[Project structure](#project-structure) · [Getting started](#getting-started) ·
[Usage numbers](#usage-numbers) ·
[Security and privacy](#security--privacy) · [Deployment](#deployment) ·
[Adding a bank](#adding-support-for-a-new-bank) · [Troubleshooting](#troubleshooting) ·
[Author](#author)

## Supported Banks

There is no per-bank code. The reader in `src/engine` works from the position of
every word on the page: it finds the header row by the meaning of its headings,
works out where the columns run, joins wrapped lines, and then proves the result
with the balance.

| Statement | Read in the browser | Read by the server |
|-----------|---------------------|--------------------|
| **HDFC Bank account** | 🧪 Tested on made-up lookalikes | ✅ Verified on a real statement |
| **Kotak Mahindra account** | 🧪 Tested on made-up lookalikes | ✅ Verified on a real statement |
| **HDFC credit card** (current and older layout) | 🧪 Tested on made-up lookalikes | ❌ Not supported |
| **Scanned statements** | 🧪 Tested on made-up scans | ❌ Not supported |
| **Other banks** | 🔧 Should work if rows have a date and an amount | 🔧 Should work with one row per transaction |

The table says how far to trust a result: "All 46 rows add up" means that
each balance follows from the one before it, and "All 44 rows match the printed
totals" that a card's rows come to what it prints as spent and paid.

### The server reader

`backend/app.py` still holds the original PyMuPDF reader. It is used only when
someone opens "Columns are wrong?" and presses **Upload PDF** (a PDF without any
table offers the same button). The app never uploads a statement by itself.

**Its HDFC case.** PyMuPDF sees every HDFC transaction of a page as one table
row, with `\n` inside each cell. Date and amount cells hold one line per
transaction, but the narration cell holds two to four — so the narration has to
be regrouped. `group_narration_lines()` in `app.py` does that by looking for the
end of each narration block, in priority order:

1. `Ref <digits>` on the line (`01/01/2026 Ref 600114982784`)
2. a line ending in `Ref` followed by a standalone digit line
3. `Value Dt DD/MM/YYYY` with no `Ref` at all (some ACH/ECS debits)

If none of those appear often enough, it falls back to distributing the lines
evenly, which is the usual cause of narration text landing on the wrong row.

## Architecture

```mermaid
graph TD
    A[📄 PDF File] --> B[pdf.js worker in the browser]
    B --> C{Page has text?}
    C -->|Yes| D[Words with positions]
    C -->|No| E[Tesseract OCR in the browser] --> D
    D --> F[src/engine: header, columns, rows]
    F --> G[Balance check]
    G --> H[📊 Editable table]
    G -->|Doubt| Q[One question, with a tested correction]
    Q --> G
    H -->|Export| I[📤 .xlsx or .csv made in the browser]
    H -.->|Only if the user presses the upload button| J[Flask reader, PyMuPDF]
    J -.-> G
```

## Application Flow

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Browser (React + engine)
    participant BE as Backend (Flask)

    U->>FE: Choose or drop a PDF
    FE->>BE: POST /api/track (event name only)
    alt Password Protected
        FE->>U: Ask for the password
        U->>FE: Enter password (stays in the browser)
    end
    FE->>FE: Read the pages, build the table, check balances
    FE->>U: Table, and one question for each doubt
    U->>FE: Accept, keep or correct
    FE->>FE: Check the balances again
    U->>FE: Click "Download Excel"
    FE->>FE: Write the .xlsx
    FE->>U: Download file
```

## Project Structure

```
pdf-extractor/
├── backend/
│   ├── app.py              # Flask API server & parsing logic
│   ├── analytics.py        # Event counters, in Postgres or SQLite
│   ├── test_api.py         # API smoke tests (no pytest needed)
│   └── requirements.txt    # Python dependencies
├── src/
│   ├── components/
│   │   ├── AppHeader.tsx    # Name, open file & dark mode toggle
│   │   ├── AppFooter.tsx    # GitHub links & usage counters
│   │   ├── StartScreen.tsx  # Choose or drop a PDF
│   │   ├── LockedScreen.tsx # Asks for the password
│   │   ├── ReadingScreen.tsx # Progress, with Stop
│   │   ├── MessageCard.tsx  # The card these three screens share
│   │   ├── ResultHead.tsx   # How far to trust the table, and the sum behind it
│   │   ├── Downloads.tsx    # Excel and CSV buttons
│   │   ├── StatementPane.tsx # The pages, with the line in question marked
│   │   ├── StatementLine.tsx # That one line, cut out for small screens
│   │   ├── CheckCard.tsx    # One doubt: the sum and the suggested answer
│   │   ├── Notice.tsx       # One sentence above the table
│   │   ├── ChangeNotice.tsx # What the last change did, with Undo
│   │   ├── TransactionTable.tsx # Editable table, or a list of entries when narrow
│   │   ├── EditableCell.tsx # A value that can be corrected in place
│   │   ├── ColumnsScreen.tsx # What each printed column holds
│   │   ├── StatsScreen.tsx  # Usage numbers for the owner, at #stats
│   │   └── OtherWays.tsx    # Read as pictures, layout report, server reader
│   ├── engine/             # Reads tables from positioned words (no browser or React code)
│   ├── read/               # pdf.js and Tesseract, both started from this site's own files
│   ├── export/             # .xlsx and .csv writers
│   ├── statement.ts        # Statement state: interpret, correct, check, summarise
│   ├── checks.ts           # Turns a doubt into a question with a tested correction
│   ├── App.tsx             # State, reading, export & layout
│   ├── theme.ts            # MUI theme configuration (light/dark)
│   ├── types.ts            # Shared TypeScript interfaces
│   ├── main.tsx            # React entry point
│   └── index.css           # Fonts, reset & progress bar
├── docs/                   # Pictures for this file
├── tests/                  # Engine tests, browser test and made-up statements
├── scripts/copy-assets.mjs # Copies pdf.js and OCR files into public/vendor
├── index.html              # HTML entry point
├── package.json            # Dependencies, npm scripts & Nx targets
├── tsconfig.json           # TypeScript configuration
├── vite.config.ts          # Vite build configuration
├── render.yaml             # Backend deployment config (Render)
├── vercel.json             # Frontend deployment config (Vercel)
├── TEACH_ME.md             # Plain English guide to learn the project
├── PENDING_TASKS.md        # Upcoming features & tasks
└── README.md               # This file
```

## Getting Started

### Prerequisites

- **Node.js** (v22.13+) — [Download](https://nodejs.org/)
- **Python 3.12**, only for the backend — [Download](https://www.python.org/downloads/)

### Installation

1. **Get the code and install the frontend dependencies:**
   ```bash
   git clone https://github.com/sivaprasathm93/pdf-extractor.git
   cd pdf-extractor
   npm install
   ```

2. **Optional: install backend dependencies:**
   ```bash
   pip install -r backend/requirements.txt
   ```

### Running

The frontend works alone. The backend adds the footer counters and the server
reader, and runs as a separate process in a second terminal.
Every task is available both as an npm script and an Nx target:

| Task | npm | Nx |
|------|-----|-----|
| Frontend dev server (port 5173) | `npm run dev` | `npx nx dev` |
| Backend API server (port 5000) | `npm run backend` | `npx nx backend` |
| Production build | `npm run build` | `npx nx build` |
| Preview production build | `npm run preview` | `npx nx preview` |
| TypeScript type check | `npm run typecheck` | `npx nx typecheck` |
| Backend API tests | `npm test` | `npx nx test` |
| Engine tests | `npm run test:engine` | `npx nx test:engine` |
| Browser test (needs Edge or Chrome, and a build) | `npm run test:browser` | `npx nx test:browser` |
| Redraw the test statements | `npm run fixtures` | |

```bash
# Terminal 1 — backend
npm run backend

# Terminal 2 — frontend
npm run dev
```

Open **http://localhost:5173** in your browser. The frontend calls
`http://localhost:5000/api` by default; override with `VITE_API_URL`.

### Testing

```bash
npm test            # backend API smoke tests (32 checks, no pytest required)
npm run test:engine # reads the made-up statements and 600 random table layouts, and
                    # damages one figure at a time to see if the right correction is offered
npm run build && npm run test:browser # clicks through the built app in Edge or Chrome
npm run typecheck   # frontend type safety
```

`tests/make_fixtures.py` draws every statement in `tests/fixtures`; none is a real
one, and real statements must never be added. It needs PyMuPDF and Pillow. To try layouts nobody has tuned for:
`FIRST_SEED=1000 npm run test:engine`.

`backend/test_api.py` builds a password-protected PDF in memory and exercises the
real endpoints through Flask's test client — password handling, preview isolation,
path-traversal rejection, upload validation and the 413 limit, Excel export, the
text-fallback parser, debug-endpoint gating, and analytics auth. It writes to a
throwaway analytics DB, so running it does not disturb the real counters. Run it
after any change to `app.py`. To run it on Postgres, set `TEST_DATABASE_URL` to an
**empty** database and install the requirements first.

### API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/upload` | Upload PDF & extract transactions; also returns a `preview_url` when a preview is available |
| `POST` | `/api/export` | Export transactions to Excel |
| `POST` | `/api/preview-upload` | Upload PDF (decrypting if needed) for preview only |
| `GET`  | `/api/preview/<id>` | Serve one upload's PDF for preview |
| `POST` | `/api/debug` | Raw PDF table/text dump; **404 unless `ENABLE_DEBUG_ENDPOINT` is set** |
| `GET`  | `/health` | Keep-alive health check |
| `POST` | `/api/track` | Record an analytics event; responds with the updated totals |
| `GET`  | `/api/analytics` | The footer's totals |
| `GET`  | `/api/analytics/summary?days=30` | Every count per day (requires `ANALYTICS_TOKEN` bearer auth) |
| `GET`  | `/api/analytics/events` | Recent events (requires `ANALYTICS_TOKEN` bearer auth) |

Both upload routes answer a locked PDF with **HTTP 200** and
`{"password_required": true, "error": "…"}` — needing a password is a step in the
flow, not a failed request. A success carries `{"success": true, …}`; anything
else carries `{"error": "…"}` with a 4xx/5xx status.

### Environment Variables (backend)

| Variable | Purpose |
|----------|---------|
| `ALLOWED_ORIGINS` | Comma-separated CORS allowlist for the API. Unset = allow all (dev only — set this in production). |
| `ANALYTICS_TOKEN` | Key for the usage page, `/api/analytics/summary` and `/api/analytics/events`. Unset = all three closed. |
| `DATABASE_URL` | Postgres address that keeps the counters. Unset = a local SQLite file, lost when the host wipes its disk. |
| `ENABLE_DEBUG_ENDPOINT` | Set to `1`/`true` to enable `POST /api/debug`. Unset = endpoint returns 404. Leave off in production: it returns raw statement contents. |

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Build System | Nx |
| Frontend | React 19, TypeScript, Vite, Material UI |
| Backend | Python 3.12, Flask |
| PDF Parsing | pdf.js and Tesseract.js in the browser; PyMuPDF (fitz) on the server |
| Excel Export | Own writer with fflate in the browser; openpyxl on the server |
| HTTP Client | Axios |

## Usage Numbers

Open the app with `#stats` at the end of its address and enter your `ANALYTICS_TOKEN`.
The page shows visitors, visits, statements read and files saved per day, and how
readings ended: rows that added up, rows in doubt, no table found, or a file that could
not be read.

The app sends event names from a fixed list (`EVENT_TYPES` in `backend/analytics.py`)
and nothing else: no file name, bank, amount or number of rows. Keep it that way when
adding an event.

**To set it up** on the server (Render → your service → Environment):

1. Set `ANALYTICS_TOKEN` to a long random text. It is the key to the page.
2. Create a Postgres database and set `DATABASE_URL` to its connection string. Without it
   the numbers are lost whenever a free Render server restarts or sleeps. Render's own free
   Postgres expires after 30 days; [Neon](https://neon.com/pricing)'s free plan
   has no end date (checked December 2026).

## Security & Privacy

Bank statements are sensitive, so the data handling rules are deliberately strict:

- **Statements stay on the device.** Reading, OCR, preview and export run in the
  browser. pdf.js, the OCR engine and its language model are served from this site.
- **The browser enforces it.** The built page carries a Content-Security-Policy
  (`vite.config.ts`) that lets it connect only to itself and the API in
  `VITE_API_URL`. The workers that hold the statement are under the same policy.
- **What does go out:** the counters send an event name such as `extract_click` or
  `read_ok`, and the API stores the visitor's IP address and browser name with it, until
  you delete them. Nothing else: the fonts come with the app.
- **Uploading is a separate, labelled button.** The points below on uploads,
  previews and decryption apply only to files sent with it, or by other API clients.
- **Uploads are isolated per request.** Each upload gets a random 32-character
  hex id and is stored as `<id>.pdf` in a process-local temp directory. Two users
  uploading at the same time can never see or overwrite each other's file.
- **Previews are addressed by that id.** `GET /api/preview/<id>` only accepts ids
  matching `^[0-9a-f]{32}$`, so path traversal is rejected before touching disk.
  The id is unguessable, but it is a bearer capability — anyone holding the URL can
  fetch that PDF until it expires.
- **Files expire.** Uploads older than 30 minutes (`UPLOAD_TTL_SECONDS` in
  `app.py`) are deleted on the next upload. Nothing is persisted long-term.
- **Decryption is in-memory-only in effect.** For password-protected PDFs the
  password is used to authenticate the document and a decrypted copy is written
  only so the browser can render the preview; the password itself is never stored.
- **Set `ALLOWED_ORIGINS` in production.** Left unset, CORS allows every origin —
  fine for local development, wrong for a deployed API.
- **`/api/analytics/events` and `/summary` are closed by default.** The first returns
  visitor IP addresses, so both require a bearer token and are disabled entirely
  unless `ANALYTICS_TOKEN` is set.
- **`/api/debug` is closed by default.** It echoes raw statement text, which is
  exactly the data the rest of the app is careful with. It only answers when
  `ENABLE_DEBUG_ENDPOINT` is set — use it locally, never in production.
- **`backend/analytics.db` is git-ignored.** It holds visitor IPs and is runtime
  data — never commit it.
- **Uploads are capped at 50 MB** (`MAX_UPLOAD_MB` in `app.py`); anything larger
  is rejected with a JSON 413 before the file is read.

Known limitations, stated plainly:

- `POST /api/track` is unauthenticated, so anyone can inflate the counters. Treat them
  as a rough guide.
- Without `DATABASE_URL` the counters live in a local SQLite file, which is wiped by any
  host with an ephemeral filesystem. Render's free tier does that on every deploy,
  restart and sleep.

## Deployment

| Piece | Host | Config |
|-------|------|--------|
| Frontend | Vercel | `vercel.json` (builds with Vite, serves `dist/`) |
| Backend | Render | `render.yaml` (gunicorn, 2 workers) |

Set these in the respective dashboards:

- **Vercel** — `VITE_API_URL`, pointing at the deployed Render API (e.g.
  `https://pdf-extractor-api.onrender.com/api`).
- **Render** — `ALLOWED_ORIGINS` set to your Vercel URL, and `ANALYTICS_TOKEN` and
  `DATABASE_URL` for the [usage numbers](#usage-numbers).

Note that Render's free tier spins the service down when idle, so the first
request after a pause is slow. `GET /health` exists for uptime pingers to keep it warm.

Uploads are written to a shared directory in the machine's temp space
(`<temp>/pdf-extractor-uploads`) rather than a per-process one, because gunicorn
runs multiple workers and a preview request may land on a different worker than
the upload did. This makes uploads **instance-local**: scaling the backend to more
than one instance would require moving previews to shared storage.

There is one list of Python dependencies, `backend/requirements.txt`; Render
installs it from the repo root (see `buildCommand` in `render.yaml`).

## Adding Support for a New Bank

**In the browser reader**, start with "Columns are wrong?" in the app. If
reassigning a column fixes the table, add the bank's wording to `HEADINGS` in
`src/engine/headers.ts`. If not, press **Save report**: it writes the
position of every word with names and numbers hidden. Draw a made-up statement with
that layout in `tests/make_fixtures.py`, add it to `tests/statements.test.ts`, and
fix the engine until it passes.

**In the server reader:**

1. **Inspect the PDF structure first.** Start the backend with
   `ENABLE_DEBUG_ENDPOINT=1` and `POST /api/debug` with the file — the response
   is the raw table rows and text lines PyMuPDF sees, which tells you whether the
   bank uses one row per transaction or merges them.
2. **If it's one row per transaction**, it may already work: parsing keys off
   header keywords (`DATE`, `NARRATION`/`DESCRIPTION`, `DEBIT`/`WITHDRAWAL`,
   `CREDIT`/`DEPOSIT`, `BALANCE`) in `map_columns()`. Add any missing synonym there.
3. **If transactions are merged into one row** (the HDFC case), the narration
   needs splitting. Add the bank's end-of-narration markers to
   `group_narration_lines()` in `app.py`.
4. **If the dates are in a new format**, add the pattern alongside
   `DATE_PATTERN` / `DATE_PATTERN_ALT` and include it in `match_date()`.
5. **Verify** against a real statement, add the bank to the table above, and run
   `npm test`.

## Troubleshooting

| Symptom | Cause / Fix |
|---------|-------------|
| "the server did not answer" after pressing the upload button | Backend isn't up, or `VITE_API_URL` points somewhere else. Start it with `npm run backend` and check `http://localhost:5000/health`. |
| CORS errors in the browser console | `ALLOWED_ORIGINS` doesn't include your frontend's origin. Unset it for local dev. |
| Extraction finds no rows | Press **Read as pictures**, or **Set the columns** if a table was found. |
| The **server reader** returns 0 transactions | The bank's layout isn't recognized. Run the backend with `ENABLE_DEBUG_ENDPOINT=1` and `POST /api/debug` with the PDF to see what PyMuPDF actually extracted, then see "Adding Support for a New Bank". |
| `POST /api/debug` returns 404 | It's disabled by design. Set `ENABLE_DEBUG_ENDPOINT=1` and restart the backend. |
| Details look merged or shifted in the server reader | Narration grouping fell back to even distribution — the bank's end-of-narration marker isn't handled in `group_narration_lines()`. |
| The build cannot connect to a new API address | The security policy is written at build time. Set `VITE_API_URL` before building. |
| `tsc` reports missing React types | Run `npm install` — `@types/react` and `@types/react-dom` are dev dependencies. |
| "File is too large. The limit is 50 MB." | Uploads are capped by `MAX_UPLOAD_MB` in `app.py`. |
| The footer shows no counters | The backend is not running or cannot be reached. Everything else still works. |
| Footer counters reset to zero | The counters are in a local file and the host wiped it. Set `DATABASE_URL`. |
| `#stats` says the server did not answer | The server is down, runs an older version, or `ALLOWED_ORIGINS` does not include the app's address. |

## Author

Made by [sivaprasathm93](https://github.com/sivaprasathm93). Questions and bug reports are
welcome as [issues](https://github.com/sivaprasathm93/pdf-extractor/issues). Never attach a
real statement: **Save report** in the app writes a file with names and numbers hidden.

## License

MIT
