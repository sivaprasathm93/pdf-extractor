# 📚 Teach Me — PDF Extractor (Simple English Guide)

This document explains how the PDF Extractor works, step by step, in plain English. No jargon — just clear explanations with code examples.

---

## 🎯 What Does This App Do?

**In one sentence:** You pick a bank statement PDF, and your own browser reads it, pulls out all your transactions, and lets you download them as an Excel file. The PDF is not uploaded.

```
Bank Statement PDF  →  App reads it  →  Table of transactions  →  Excel download
```

---

## 🏗️ How Is the Project Organized?

The app has **two parts**. The first one does nearly all the work:

```mermaid
graph LR
    A[🖥️ Frontend<br/>Reads the PDF and shows the table<br/>React + TypeScript] -->|"someone clicked Extract"| B[⚙️ Backend<br/>Counts clicks, and has a spare PDF reader<br/>Python + Flask]
```

### Frontend (the website you see)
- Built with **React** (a library for building UIs)
- Written in **TypeScript** (JavaScript with type safety)
- Uses **Material UI** for pretty buttons, tables, etc.
- Uses **pdf.js** to open PDFs and **Tesseract** to read scanned pages

### Backend (the helper)
- Built with **Python** and **Flask** (a simple web server)
- Keeps the counters in the footer
- Has an older PDF reader (**PyMuPDF** + **openpyxl**) that is used only when
  someone presses "Upload it to the server reader"

---

## 📂 Project Files Explained

```
pdf-extractor/
│
├── src/                          ← Frontend code (TypeScript)
│   ├── main.tsx                  ← Starting point: loads the App
│   ├── App.tsx                   ← Brain: manages state, starts reading and export
│   ├── statement.ts              ← What we know about a statement + corrections
│   ├── engine/                   ← Turns words on a page into a table
│   ├── read/                     ← Gets the words out of the PDF (or a scan)
│   ├── export/                   ← Writes the Excel and CSV files
│   ├── App.css                   ← Visual styles (colors, layout)
│   ├── theme.ts                  ← Theme colors for light/dark mode
│   ├── types.ts                  ← Type definitions (what shape data has)
│   ├── index.css                 ← Global fonts and reset
│   └── components/               ← Reusable UI pieces
│       ├── AppHeader.tsx         ← Top bar with title + dark mode toggle
│       ├── AppFooter.tsx         ← Credits, stack logos + visit counters
│       ├── ActionBar.tsx         ← Import, Preview, Extract, Export buttons
│       ├── PdfPreview.tsx        ← Shows the PDF in the browser
│       ├── TransactionTable.tsx  ← The data table with all transactions
│       ├── EditableCell.tsx      ← A value you can click and correct
│       ├── ColumnPanel.tsx       ← "Something read wrongly?" options
│       ├── EmptyState.tsx        ← "No PDF loaded" message
│       └── PasswordDialog.tsx    ← Pop-up asking for PDF password
│
├── backend/                      ← Backend code (Python)
│   ├── app.py                    ← Flask server + PDF parsing logic
│   ├── analytics.py              ← Counts visits/extracts/exports in a SQLite file
│   ├── test_api.py               ← Tests that hit the real API endpoints
│   └── requirements.txt          ← Python packages needed
│
├── tests/                        ← Tests + made-up bank statements
│
├── index.html                    ← The one HTML file that loads everything
├── package.json                  ← Node.js dependencies + run commands
├── tsconfig.json                 ← TypeScript settings
└── vite.config.ts                ← Build tool settings
```

---

## 🔄 How Data Flows Through the App

### Step-by-step: From PDF to Excel

```mermaid
sequenceDiagram
    actor User
    participant Browser as 🖥️ Frontend (React)
    participant Engine as 🔎 Engine (same browser)

    Note over User,Engine: Step 1: Pick a file
    User->>Browser: Clicks "Import PDF"
    Browser->>Browser: Keeps the file in memory

    Note over User,Engine: Step 2: Extract
    User->>Browser: Clicks "Extract Data"
    Browser->>Browser: pdf.js lists every word and where it sits
    Browser->>Engine: Hands over the words
    Engine->>Engine: Finds the header, columns and rows
    Engine->>Engine: Checks every row against the balance
    Engine->>Browser: Returns the table
    Browser->>User: Shows it, with doubtful rows in red

    Note over User,Engine: Step 3: Export
    User->>Browser: Clicks "Export Excel"
    Browser->>Browser: Writes the .xlsx file
    Browser->>User: Downloads Excel file
```

### How the Engine Finds the Table

A PDF has no real table inside. It only says "draw this word at this spot". So
the engine does what your eyes do:

1. **Lines** — words at the same height belong to one line (`tokens.ts`)
2. **Header** — find the line whose words mean Date, Description, Amount... (`headers.ts`)
3. **Columns** — look for the empty vertical gaps between columns (`layout.ts`)
4. **Rows** — a date starts a new row; text without a date continues one (`parse.ts`)
5. **Proof** — `old balance + money in - money out` must equal the new balance (`reconcile.ts`)

Step 5 is why the app can say "All 44 rows add up". Credit cards print no balance
on each row, so there the sums are compared with the printed totals.

---

## 🧩 Frontend Explained (TypeScript / React)

### What is a Component?

A **component** is a reusable piece of UI. Think of it like a LEGO brick — you build the whole app by snapping components together.

```
App.tsx (brain)
├── AppHeader      ← "PDF Extractor" title bar
├── ActionBar      ← All the buttons
├── PdfPreview     ← Shows the PDF
├── ColumnPanel    ← Fix how columns were read
├── TransactionTable ← Shows the data
├── EmptyState     ← "No PDF loaded" message
└── PasswordDialog ← Password pop-up
```

### How Components Talk to Each Other

Components talk using **props** (short for "properties"). The parent (`App.tsx`) passes data DOWN to children:

```typescript
// App.tsx passes data to ActionBar
<ActionBar
    file={file}              // The selected file
    extracting={extracting}  // Is extraction in progress?
    onExtract={handleExtract} // Function to call when button is clicked
/>
```

```typescript
// ActionBar receives and uses the data
interface ActionBarProps {
    file: File | null           // Can be a File or nothing
    extracting: boolean         // true or false
    onExtract: () => void       // A function with no return value
}

function ActionBar({ file, extracting, onExtract }: ActionBarProps) {
    return (
        <Button onClick={onExtract} disabled={!file || extracting}>
            {extracting ? 'Extracting...' : 'Extract Data'}
        </Button>
    )
}
```

### What is State?

**State** is data that can change over time. When state changes, React automatically re-renders the screen.

```typescript
// Declare state with useState
const [file, setFile] = useState<File | null>(null)
//     ^^^^  ^^^^^^^                          ^^^^
//     |     |                                |
//     |     Function to update it            Initial value (nothing)
//     The current value

// Later, when user picks a file:
setFile(selectedFile)  // React re-renders to show the file name
```

### What are Types?

Types tell TypeScript what **shape** your data has. This prevents bugs:

```typescript
// engine/types.ts — part of what a Transaction looks like
interface Transaction {
    date: string | null     // "2026-01-01", or null if it could not be read
    description: string     // "IMPS-600114982784-Name..."
    debit: number | null    // Money going out
    credit: number | null   // Money coming in
    balance: number | null  // Account balance after
}

// Now TypeScript will WARN you if you try:
transaction.dat  // ❌ Error: 'dat' doesn't exist, did you mean 'date'?
transaction.date // ✅ Works fine
```

### How API Calls Work

The frontend talks to the backend using **axios** (a library for HTTP requests).
Normally it sends only the name of what was clicked:

```typescript
axios.post(`${API_URL}/track`, { event: 'extract_click' })
```

The PDF is sent in one place only, `handleUseServer()` in `App.tsx`, which runs
when someone presses "Upload it to the server reader".

---

## 🐍 Backend Explained (Python / Flask)

Everything in this part about PDFs describes the **server reader**, the spare one.

### What is Flask?

Flask is a simple Python web server. It listens for HTTP requests and responds:

```python
from flask import Flask, request, jsonify

app = Flask(__name__)

# When someone sends a POST request to /api/upload:
@app.route('/api/upload', methods=['POST'])
def upload():
    file = request.files['file']        # Get the uploaded file
    password = request.form.get('password', '')  # Get password if sent

    # ... process the PDF ...

    return jsonify({
        'success': True,
        'data': transactions,           # List of transaction dicts
        'count': len(transactions)
    })
```

### How PDF Parsing Works

PyMuPDF (called `fitz` in code) reads the PDF and finds tables:

```python
import fitz  # PyMuPDF

# Step 1: Open the PDF
doc = fitz.open(stream=pdf_bytes, filetype="pdf")

# Step 2: Loop through pages
for page_num in range(len(doc)):
    page = doc[page_num]

    # Step 3: Find tables on this page
    tabs = page.find_tables()

    for tab in tabs:
        # Step 4: Extract rows
        for row in tab.extract():
            # row = ['01/01/2026', 'IMPS-600114...', '', '5,000.00', '', '45,000.00']
            #        ^^^^^^^^^^^^   ^^^^^^^^^^^^^^^^      ^^^^^^^^^       ^^^^^^^^^^
            #        date           details               debit           balance
```

### The HDFC Problem (and how we solve it)

**Normal banks** put each transaction in its own row. Easy to parse.

**HDFC Bank** is different — they cram ALL transactions into ONE row, separated by newlines (`\n`):

```
Normal Bank (Kotak):                    HDFC Bank:
┌──────────┬──────────┬────────┐        ┌──────────┬──────────────────┬────────┐
│ Date     │ Details  │ Amount │        │ Date     │ Narration        │ Amount │
├──────────┼──────────┼────────┤        ├──────────┼──────────────────┼────────┤
│ 01/01    │ IMPS...  │ 5,000  │        │ 01/01    │ IMPS-600114...   │ 5,000  │
├──────────┼──────────┼────────┤        │ 03/01    │ ...Ref 600114    │ 3,000  │
│ 03/01    │ UPI...   │ 3,000  │        │          │ UPI-MOHANDASS... │ 1,000  │
├──────────┼──────────┼────────┤        │          │ ...Ref 600335    │        │
│ 04/01    │ POS...   │ 1,000  │        │          │ POS 435584...    │        │
└──────────┴──────────┴────────┘        │          │ ...Ref 600428    │        │
3 rows = 3 transactions                └──────────┴──────────────────┴────────┘
                                        1 row = 3 transactions! 😱
```

### How We Split HDFC Narrations

We look for **end markers** — patterns that signal the end of one transaction's description:

```python
def group_narration_lines(lines, num_groups):
    """
    Given: ['IMPS-600114...', 'Value Dt 01/01/2026 Ref 600114',
            'UPI-MOHANDASS...', 'Ref', '600335454148', ...]
    Returns: ['IMPS-600114... Value Dt 01/01/2026 Ref 600114',
              'UPI-MOHANDASS... Ref 600335454148', ...]
    """
    # Pattern 1: "Ref 600114982784" on the same line
    #   → This line is the END of a narration
    ref_same_line = re.compile(r'Ref\s+\d+')

    # Pattern 2: Line ends with "Ref", next line is just digits
    #   → The NEXT line is the end
    ref_end_of_line = re.compile(r'Ref\s*$')
    standalone_digits = re.compile(r'^\d{6,}$')

    # Pattern 3: "Value Dt 06/01/2026" without Ref
    #   → Some transactions (like ACH debits) don't have a Ref number
    value_dt_pattern = re.compile(r'Value\s+Dt\s+\d{2}/\d{2}/\d{4}')
```

### How One Parser Handles Many Banks

There is **no list of banks** in the code. Instead the parser reads the header
row of the table and decides what each column means from its wording:

```python
# app.py — map_columns()
for i, h in enumerate(headers):
    h_upper = str(h).upper().strip()
    if "DATE" in h_upper:                           col_map["date"] = i
    elif "NARRATION" in h_upper or "DESCRIPTION" ...  col_map["details"] = i
    elif "DEBIT" in h_upper or "WITHDRAWAL" in h_upper: col_map["debit"] = i
    ...
```

So "Withdrawals" (HDFC), "Debit" (Kotak) and "Withdrawal Amount" (ICICI) all
land in the same field, and a bank nobody has tested often just works. The
trade-off: when a bank invents new wording, the fix is one more keyword in
`map_columns()` rather than a new class.

Only one thing is genuinely bank-specific — HDFC's merged rows, handled above by
`split_multiline_row()` and `group_narration_lines()`. `app.py` picks that path
automatically when it sees newlines inside a date cell, so it doesn't need to
know which bank it's looking at.

### How Password-Protected PDFs Are Handled

Many bank statements are locked with a password. Normally pdf.js unlocks them in
your browser, and the password goes nowhere:

```mermaid
sequenceDiagram
    actor User
    participant FE as 🖥️ Frontend

    User->>FE: Picks a locked PDF, clicks Extract
    FE->>FE: pdf.js says "password needed"
    FE->>User: Shows the password pop-up
    User->>FE: Types the password
    FE->>FE: Opens the PDF in memory and reads it
```

The server reader handles locked files too. There, the important part is that an unlocked document can be **saved as an
unlocked copy** — PyMuPDF drops the encryption automatically on save:

```python
doc = fitz.open(filepath)
if doc.is_encrypted:
    doc.authenticate(password)   # Unlocks it in memory
doc.save(preview_path)           # Writes a copy with NO password
```

That copy is what `/api/preview/<id>` serves. The app's own preview does not need
it: it draws the pages with pdf.js from the file in memory.

### Why Every Upload Gets a Random ID

Bank statements are private, so files must never be shared between users.
Each upload is saved under a random 32-character name:

```python
file_id = uuid.uuid4().hex             # e.g. "183888f2a1c04e..."
filepath = upload_path(file_id)        # <temp>/183888f2a1c04e....pdf
```

This matters for two reasons:

1. **No clobbering.** If everything were saved as `statement.pdf`, two people
   uploading at once would overwrite each other's file — and could be shown
   someone else's transactions.
2. **No guessing.** The preview URL is `/api/preview/<id>`. Since the id is random,
   nobody can browse to someone else's statement. The backend also checks the id
   looks like exactly 32 hex characters, which blocks tricks like
   `/api/preview/../../etc/passwd`.

Old files are deleted after 30 minutes, so nothing lingers on the server.

### How the Visit Counters Work

The numbers in the footer come from a tiny SQLite database (`analytics.py`):

```python
# The frontend posts an event name when something happens
axios.post(`${API_URL}/track`, { event: 'extract_click' })

# The backend appends one row per event...
INSERT INTO events (event_type, timestamp, ip_address, user_agent) VALUES (...)

# ...and answers with the new totals, so the footer updates from the same
# request instead of making a second one:
# → { "success": true, "stats": { "page_visit": 42, "extract_click": 17, ... } }
```

Only four event names are accepted (`page_visit`, `extract_click`,
`export_click`, `preview_click`) so nobody can stuff arbitrary rows into the
database. The raw event list — which includes IP addresses — sits behind
`/api/analytics/events` and needs a secret token, so it isn't public.

Two honest caveats: `/api/track` needs no token, so the counters are decoration
rather than real measurement; and the database is one local file, so a host that
wipes the filesystem on deploy (like Render's free tier) resets them to zero.

---

## 🎨 Styling Explained

The app uses **two layers** of styling:

### 1. Material UI Theme (`theme.ts`)
Sets the overall look — colors, fonts, border radius. The palette follows
Google's own colors, and every value has a light and a dark counterpart:

```typescript
// Light mode
primary: { main: '#1a73e8' }                        // Google Blue
success: { main: '#34a853' }                        // Green
background: { default: '#f8f9fa', paper: '#ffffff' }

// Dark mode
primary: { main: '#8ab4f8' }                        // Lighter blue
background: { default: '#202124', paper: '#292a2d' }
```

Components read those colors two ways: through the theme (`bgcolor:
'background.default'`) or, where a Google-specific shade is needed, through the
`isDark` flag that `App.tsx` passes down (`isDark ? '#8ab4f8' : '#1a73e8'`).

### 2. CSS Classes (`App.css`)
Only what the theme and `sx` props can't express — a handful of classes, each
used by exactly one component:

```css
/* The white/dark top bar, which has to beat MUI's own AppBar background */
.google-appbar {
    background: #ffffff !important;
    border-bottom: 1px solid #e8eaed !important;
}

/* Fade-in animation when results appear */
@keyframes fadeInUp {
    from { opacity: 0; transform: translateY(12px); }
    to   { opacity: 1; transform: translateY(0); }
}

.fade-in { animation: fadeInUp 0.25s ease-out; }
```

If you add a class here, use it — unused CSS is invisible rot, and this file was
two-thirds dead styles until it got cleaned out.

---

## 🔑 Key Concepts Summary

| Concept | What it means | Where it's used |
|---------|--------------|-----------------|
| **Component** | A reusable piece of UI (like a LEGO brick) | `AppHeader.tsx`, `ActionBar.tsx`, etc. |
| **Props** | Data passed from parent → child component | `<ActionBar file={file} />` |
| **State** | Data that changes over time (triggers re-render) | `useState<File | null>(null)` |
| **Interface** | Defines the shape of data (prevents bugs) | `Transaction`, `ActionBarProps` |
| **Flask Route** | A URL path the server responds to | `@app.route('/api/upload')` |
| **Regex** | Pattern matching for text (finds "Ref 12345") | `re.compile(r'Ref\s+\d+')` |
| **FormData** | Way to send files over HTTP | `formData.append('file', file)` |
| **Theme** | Color scheme + fonts for the whole app | `theme.ts` → light/dark mode |

---

## 🚀 How to Run

```bash
# Terminal 1: Start the frontend (the website, port 5173)
npm run dev

# Terminal 2, optional: Start the backend (counters + server reader, port 5000)
npm run backend

# Open http://localhost:5173 in your browser
```

Without the backend everything works except the footer counters and the
"Upload it to the server reader" button.

To check the backend is alive, open http://localhost:5000/health — it should
reply `{"status": "ok"}`.

### Other useful commands

```bash
npm test            # Run the backend tests — do this after changing app.py
npm run test:engine # Read all made-up statements — do this after changing src/engine
npm run typecheck   # Ask TypeScript to check the frontend for mistakes
npm run build       # Build the production version into dist/
```

---

## ❓ Common Questions

**Q: Why TypeScript instead of JavaScript?**
TypeScript catches bugs before you run the code. If you mistype `transaction.dat` instead of `transaction.date`, TypeScript tells you immediately.

**Q: Why separate components?**
Smaller files are easier to understand, test, and modify. Each file does ONE thing well.

**Q: Why Flask and not Node.js for the backend?**
PyMuPDF (the PDF parser) is a Python library. Python is great for data processing tasks like this.

**Q: Why does HDFC need special handling?**
Most banks put each transaction in its own table row. HDFC merges everything into one row with newline separators, which requires custom splitting logic.

**Q: What's `!important` in CSS?**
Material UI adds inline styles which normally override CSS. `!important` tells the browser: "This CSS rule wins, no matter what."

**Q: Where are the Python dependencies listed?**
Just once, in `backend/requirements.txt`. Render installs it from the project root
(`pip install -r backend/requirements.txt`, set in `render.yaml`), so there's no
second copy to keep in sync.

**Q: Where is my PDF stored?**
Nowhere: it stays in your browser's memory until you close the tab. Only if you
press "Upload it to the server reader" does a copy go to the server. That one is kept in a temporary folder created when the server starts, under a random filename, and
deleted at the first upload after 30 minutes. It's never committed, never moved into the project
directory, and never shared between users.

**Q: Can I run the tests without installing pytest?**
Yes — `npm test` runs `backend/test_api.py`, which is a plain Python script using
Flask's built-in test client. It creates its own password-protected PDF, so you
don't need to supply a real bank statement.

**Q: My bank isn't in the supported list. What do I do?**
Try it: the engine does not need to know the bank. If the table is wrong, open
"Something read wrongly?", set the columns, or save a layout report. For the
server reader, start the backend with `ENABLE_DEBUG_ENDPOINT=1`, send the PDF to
`POST /api/debug`, and look at what PyMuPDF extracted. If each transaction is its
own row, you probably just need to add your bank's column header wording to
`map_columns()` in `app.py`. The README has a step-by-step "Adding Support for a
New Bank" section.

**Q: Why is `/api/debug` switched off unless I set a variable?**
It returns the statement's raw text straight back to the caller. That's exactly
the data the rest of the app is careful with, so it stays closed unless you
deliberately open it on your own machine.
