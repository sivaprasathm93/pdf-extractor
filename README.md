# 📄 PDF Extractor

A web application to extract transaction data from bank statement PDFs and export to Excel.

## Features

- **📥 Import PDF** — Upload bank statement PDFs (supports password-protected files)
- **👁️ Preview PDF** — View the uploaded PDF inline before extracting
- **📊 Extract Data** — Parse transactions into structured table format
- **📤 Export to Excel** — Download extracted data as `.xlsx` file
- **🌙 Dark Mode** — Toggle between light and dark themes

## Supported Banks

There is no per-bank code. The parser reads the table's **header row** and maps
any column whose heading contains a known keyword (`DATE`, `NARRATION` /
`DESCRIPTION` / `PARTICULARS`, `DEBIT` / `WITHDRAWAL`, `CREDIT` / `DEPOSIT`,
`BALANCE`) onto a field — so most statements that use one row per transaction
work without changes. The only format-specific logic is splitting HDFC's merged
rows.

| Bank | Table format | Status |
|------|-------------|--------|
| **HDFC Bank** | All transactions merged into one row, newline-separated | ✅ Verified |
| **Kotak Mahindra** | One row per transaction, `DD Mon, YYYY` dates | ✅ Verified |
| **SBI** | One row per transaction (`Txn Date`, `Description`, `Ref No./Cheque No.`) | 🔧 Should work; unverified |
| **ICICI** | One row per transaction (`Transaction Remarks`, `Withdrawal/Deposit Amount`) | 🔧 Should work; unverified |

**The HDFC case.** HDFC puts every transaction of a page into a single table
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
    A[📄 PDF File] --> B[Frontend - React + Vite + Nx]
    B -->|Upload + Password| C[Backend - Flask API]
    C --> D[PyMuPDF - find_tables per page]
    D --> E{Header row found?}
    E -->|Yes| F{Date cell has newlines?}
    E -->|No| G[Text-based fallback parser]
    F -->|Yes - HDFC merged row| H[Split row + group narration lines]
    F -->|No - one row per txn| I[Standard row parser]
    H --> J[Deduplicate]
    I --> J
    G --> J
    J --> K[JSON Response]
    K --> B
    B --> L[📊 DataTable Display]
    L -->|Export| M[📤 Excel Download]
```

## Application Flow

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Frontend (React)
    participant BE as Backend (Flask)
    participant PDF as PyMuPDF

    U->>FE: Import PDF
    FE->>FE: Show file info

    U->>FE: Click "Extract Data"
    FE->>BE: POST /api/upload (file + password)
    BE->>PDF: Open & parse PDF
    PDF->>BE: Raw tables + text

    alt Password Protected
        BE->>FE: { password_required: true }
        FE->>U: Show password dialog
        U->>FE: Enter password
        FE->>BE: POST /api/upload (file + password)
    end

    BE->>BE: Map header keywords to columns
    BE->>BE: Parse transactions
    BE->>FE: { success: true, data: [...] }
    FE->>U: Display DataTable

    U->>FE: Click "Export to Excel"
    FE->>BE: POST /api/export
    BE->>FE: .xlsx file blob
    FE->>U: Download file
```

## Project Structure

```
pdf-extractor/
├── backend/
│   ├── app.py              # Flask API server & parsing logic
│   ├── analytics.py        # SQLite event counters
│   ├── test_api.py         # API smoke tests (no pytest needed)
│   └── requirements.txt    # Python dependencies
├── src/
│   ├── components/
│   │   ├── AppHeader.tsx    # Top bar with title & dark mode toggle
│   │   ├── AppFooter.tsx    # Credits, stack logos & usage counters
│   │   ├── ActionBar.tsx    # Import, Preview, Extract, Export buttons
│   │   ├── PdfPreview.tsx   # Inline PDF viewer
│   │   ├── TransactionTable.tsx # Paginated data table
│   │   ├── EmptyState.tsx   # "No PDF loaded" placeholder
│   │   └── PasswordDialog.tsx   # Password popup for protected PDFs
│   ├── App.tsx             # State, API calls & layout
│   ├── App.css             # The few styles the theme can't express
│   ├── theme.ts            # MUI theme configuration (light/dark)
│   ├── types.ts            # Shared TypeScript interfaces
│   ├── main.tsx            # React entry point
│   └── index.css           # Global reset & font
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

- **Node.js** (v18+) — [Download](https://nodejs.org/)
- **Python 3.12** — [Download](https://www.python.org/downloads/)

### Installation

1. **Install frontend dependencies:**
   ```bash
   npm install
   ```

2. **Install backend dependencies:**
   ```bash
   pip install -r backend/requirements.txt
   ```

### Running

You need **two terminals** — the frontend and backend run as separate processes.
Every task is available both as an npm script and an Nx target:

| Task | npm | Nx |
|------|-----|-----|
| Frontend dev server (port 5173) | `npm run dev` | `npx nx dev` |
| Backend API server (port 5000) | `npm run backend` | `npx nx backend` |
| Production build | `npm run build` | `npx nx build` |
| Preview production build | `npm run preview` | `npx nx preview` |
| TypeScript type check | `npm run typecheck` | `npx nx typecheck` |
| Backend API tests | `npm test` | `npx nx test` |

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
npm test            # backend API smoke tests (24 checks, no pytest required)
npm run typecheck   # frontend type safety
```

`backend/test_api.py` builds a password-protected PDF in memory and exercises the
real endpoints through Flask's test client — password handling, preview isolation,
path-traversal rejection, upload validation and the 413 limit, Excel export, the
text-fallback parser, debug-endpoint gating, and analytics auth. It writes to a
throwaway analytics DB, so running it does not disturb the real counters. Run it
after any change to `app.py`.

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
| `GET`  | `/api/analytics` | Aggregate analytics counts |
| `GET`  | `/api/analytics/events` | Recent events (requires `ANALYTICS_TOKEN` bearer auth) |

Both upload routes answer a locked PDF with **HTTP 200** and
`{"password_required": true, "error": "…"}` — needing a password is a step in the
flow, not a failed request. A success carries `{"success": true, …}`; anything
else carries `{"error": "…"}` with a 4xx/5xx status.

### Environment Variables (backend)

| Variable | Purpose |
|----------|---------|
| `ALLOWED_ORIGINS` | Comma-separated CORS allowlist for the API. Unset = allow all (dev only — set this in production). |
| `ANALYTICS_TOKEN` | Bearer token for `/api/analytics/events`. Unset = endpoint disabled. |
| `ENABLE_DEBUG_ENDPOINT` | Set to `1`/`true` to enable `POST /api/debug`. Unset = endpoint returns 404. Leave off in production: it returns raw statement contents. |


## Tech Stack

| Layer | Technology |
|-------|-----------|
| Build System | Nx |
| Frontend | React 19, TypeScript, Vite, Material UI |
| Backend | Python 3.12, Flask |
| PDF Parsing | PyMuPDF (fitz) |
| Excel Export | openpyxl |
| HTTP Client | Axios |

## Security & Privacy

Bank statements are sensitive, so the data handling rules are deliberately strict:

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
- **`/api/analytics/events` is closed by default.** It returns visitor IP
  addresses, so it requires a bearer token and is disabled entirely unless
  `ANALYTICS_TOKEN` is set.
- **`/api/debug` is closed by default.** It echoes raw statement text, which is
  exactly the data the rest of the app is careful with. It only answers when
  `ENABLE_DEBUG_ENDPOINT` is set — use it locally, never in production.
- **`backend/analytics.db` is git-ignored.** It holds visitor IPs and is runtime
  data — never commit it.
- **Uploads are capped at 50 MB** (`MAX_UPLOAD_MB` in `app.py`); anything larger
  is rejected with a JSON 413 before the file is read.

Known limitations, stated plainly:

- `POST /api/track` is unauthenticated, so the footer counters can be inflated by
  anyone. They are decoration, not measurement.
- Analytics live in a local SQLite file, so the counters are per-instance and are
  wiped by any host with an ephemeral filesystem — including Render's free tier,
  which resets them on every deploy.

## Deployment

| Piece | Host | Config |
|-------|------|--------|
| Frontend | Vercel | `vercel.json` (builds with Vite, serves `dist/`) |
| Backend | Render | `render.yaml` (gunicorn, 2 workers) |

Set these in the respective dashboards:

- **Vercel** — `VITE_API_URL`, pointing at the deployed Render API (e.g.
  `https://pdf-extractor-api.onrender.com/api`).
- **Render** — `ALLOWED_ORIGINS` set to your Vercel URL, and `ANALYTICS_TOKEN`
  if you want to read the events endpoint.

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
| "Server error. Is the backend running?" | Backend isn't up, or `VITE_API_URL` points somewhere else. Start it with `npm run backend` and check `http://localhost:5000/health`. |
| CORS errors in the browser console | `ALLOWED_ORIGINS` doesn't include your frontend's origin. Unset it for local dev. |
| Extraction returns 0 transactions | The bank's layout isn't recognized. Run the backend with `ENABLE_DEBUG_ENDPOINT=1` and `POST /api/debug` with the PDF to see what PyMuPDF actually extracted, then see "Adding Support for a New Bank". |
| `POST /api/debug` returns 404 | It's disabled by design. Set `ENABLE_DEBUG_ENDPOINT=1` and restart the backend. |
| Transaction details look merged or shifted | Narration grouping fell back to even distribution — the bank's end-of-narration marker isn't handled in `group_narration_lines()`. |
| Preview is blank for a protected PDF | The password authenticated but the decrypted copy wasn't written. Check the backend log; `npm test` covers this path. |
| Preview 404s after a while | Expected — uploads expire after 30 minutes. Re-upload. |
| `tsc` reports missing React types | Run `npm install` — `@types/react` and `@types/react-dom` are dev dependencies. |
| "File is too large. The limit is 50 MB." | Uploads are capped by `MAX_UPLOAD_MB` in `app.py`. |
| Footer counters reset to zero | The analytics DB is a local file and the host wiped it (normal on Render's free tier after a deploy). |

## License

MIT
