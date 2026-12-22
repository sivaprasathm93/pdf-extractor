import os
import io
import re
import hmac
import time
import uuid
import tempfile
from flask import Flask, request, jsonify, send_file, abort
from flask_cors import CORS
import fitz  # PyMuPDF
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, Border, Side, PatternFill
from analytics import EVENT_TYPES, track_event, get_stats, get_summary, get_recent_events

app = Flask(__name__)
# Restrict CORS via ALLOWED_ORIGINS (comma-separated). Unset = allow all (dev).
_origins = os.environ.get("ALLOWED_ORIGINS", "").strip()
CORS(app, origins=[o.strip() for o in _origins.split(",")] if _origins else "*")
MAX_UPLOAD_MB = 50
app.config['MAX_CONTENT_LENGTH'] = MAX_UPLOAD_MB * 1024 * 1024

# /api/debug returns raw PDF text, so it stays off unless explicitly enabled.
DEBUG_ENDPOINT_ENABLED = os.environ.get("ENABLE_DEBUG_ENDPOINT", "").lower() in ("1", "true", "yes")

# A fixed path, not mkdtemp(): under gunicorn each worker imports this module
# separately, and per-worker temp dirs would make /api/preview/<id> miss whenever
# the GET lands on a different worker than the upload. Per-upload UUID names keep
# a shared directory safe.
UPLOAD_FOLDER = os.path.join(tempfile.gettempdir(), "pdf-extractor-uploads")
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

# Uploaded/decrypted PDFs are kept only long enough to serve the preview.
UPLOAD_TTL_SECONDS = 30 * 60

FILE_ID_PATTERN = re.compile(r'[0-9a-f]{32}')


def new_file_id():
    """Random per-upload id so concurrent users never share or overwrite files."""
    return uuid.uuid4().hex


def upload_path(file_id, suffix=""):
    return os.path.join(UPLOAD_FOLDER, f"{file_id}{suffix}.pdf")


def cleanup_old_uploads():
    """Delete uploaded PDFs older than the TTL."""
    cutoff = time.time() - UPLOAD_TTL_SECONDS
    try:
        for name in os.listdir(UPLOAD_FOLDER):
            path = os.path.join(UPLOAD_FOLDER, name)
            if os.path.isfile(path) and os.path.getmtime(path) < cutoff:
                os.remove(path)
    except OSError:
        pass


class PasswordRequiredError(Exception):
    """Raised when a PDF requires a password to open."""
    pass


class UploadError(Exception):
    """A client-side problem with an upload; carries the message to return."""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def save_upload():
    """Validate and store the request's uploaded PDF.

    Returns (file_id, filepath, filename, password). Raises UploadError for a
    missing or non-PDF upload so every upload route rejects the same way.
    """
    file = request.files.get("file")
    if file is None:
        raise UploadError("No file provided")

    filename = file.filename or ""
    if not filename.lower().endswith(".pdf"):
        raise UploadError("Only PDF files are allowed")

    cleanup_old_uploads()
    file_id = new_file_id()
    filepath = upload_path(file_id)
    file.save(filepath)

    password = request.form.get("password", "").strip() or None
    return file_id, filepath, filename, password


def save_decrypted_copy(filepath, file_id, password):
    """Write a password-free copy of an encrypted PDF so a browser can render it.

    Browsers cannot display a PDF they have no password for, so the preview is
    served from this copy. Returns True if one was written. Raises
    PasswordRequiredError if the file is locked and no password was given, and
    ValueError if the password is wrong.
    """
    doc = fitz.open(filepath)
    try:
        if not doc.is_encrypted:
            return False
        if not password:
            raise PasswordRequiredError("PDF is password-protected")
        if not doc.authenticate(password):
            raise ValueError("Incorrect PDF password")
        doc.save(upload_path(file_id, "_preview"))
        return True
    finally:
        doc.close()


# Kotak date format: "01 Jan, 2026"
DATE_PATTERN = re.compile(
    r'(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec),?\s*\d{4})',
    re.IGNORECASE
)
# DD-MM-YYYY and DD/MM/YYYY
DATE_PATTERN_ALT = re.compile(r'(\d{2}[-/]\d{2}[-/]\d{2,4})')


def parse_bank_statement(pdf_path, password=None):
    """Extract transaction table data from a bank statement PDF using PyMuPDF."""
    all_transactions = []
    doc = fitz.open(pdf_path)
    try:
        # Handle password-protected PDFs
        if doc.is_encrypted:
            if not password:
                raise PasswordRequiredError("PDF is password-protected")
            if not doc.authenticate(password):
                raise ValueError("Incorrect PDF password")

        for page in doc:
            all_transactions.extend(extract_from_page(page))
    finally:
        doc.close()

    return deduplicate(all_transactions)


def extract_from_page(page):
    """Parse one page, preferring real table structure over raw text."""
    txns = []

    # Try table extraction first (PyMuPDF's built-in table finder). Pages with
    # no ruling lines or odd layouts can make it raise; the text fallback covers
    # those, so failures here are not worth reporting.
    try:
        tabs = page.find_tables()
        for table in (tabs.tables if tabs else []):
            rows = table.extract()
            header_idx = find_header_row(rows)
            if header_idx < 0:
                continue
            col_map = map_columns(rows[header_idx])
            for row in rows[header_idx + 1:]:
                # Handle multi-line cells (HDFC format: all txns in one row)
                split_txns = split_multiline_row(row, col_map)
                if split_txns:
                    txns.extend(split_txns)
                else:
                    txn = parse_table_row(row, col_map)
                    if txn:
                        txns.append(txn)
    except Exception:
        pass

    if txns:
        return txns

    text = page.get_text("text")
    return extract_from_text(text) if text else []


def deduplicate(transactions):
    """Drop repeated rows — statements often restate a transaction across pages.

    Date plus the start of the narration plus the running balance is enough to
    identify a row: two genuinely distinct transactions cannot share a balance.
    """
    seen = set()
    unique = []
    for txn in transactions:
        key = (txn["date"], txn["details"][:30], txn["balance"])
        if key not in seen:
            seen.add(key)
            unique.append(txn)
    return unique


def split_multiline_row(row, col_map):
    """
    Handle table rows where ALL transactions are merged into one row
    with newline characters inside cells (common in HDFC statements).
    
    Dates/amounts have 1 line per transaction, but narration has multiple
    lines per transaction (typically 3 for HDFC).
    """
    date_idx = col_map.get("date")
    if date_idx is None or date_idx >= len(row):
        return None

    date_cell = str(row[date_idx]) if row[date_idx] else ""
    if "\n" not in date_cell:
        return None

    # Split date column and find valid dates
    date_lines = [d.strip() for d in date_cell.split("\n") if d.strip()]
    valid_dates = [d for d in date_lines if is_date(d)]
    if len(valid_dates) <= 1:
        return None

    num_txns = len(valid_dates)

    # Split amount columns — should have same count as dates
    def split_amount_col(key):
        idx = col_map.get(key)
        if idx is None or idx >= len(row):
            return [""] * num_txns
        cell_val = str(row[idx]) if row[idx] else ""
        lines = [l.strip() for l in cell_val.split("\n") if l.strip()]
        # Pad to match transaction count
        while len(lines) < num_txns:
            lines.append("")
        return lines[:num_txns]

    debit_lines = split_amount_col("debit")
    credit_lines = split_amount_col("credit")
    balance_lines = split_amount_col("balance")
    cheque_lines = split_amount_col("cheque")

    # Split narration — may have MORE lines than dates
    details_idx = col_map.get("details")
    if details_idx is not None and details_idx < len(row):
        details_cell = str(row[details_idx]) if row[details_idx] else ""
        details_all_lines = [l.strip() for l in details_cell.split("\n") if l.strip()]
    else:
        details_all_lines = [""] * num_txns

    # Group narration lines into N transactions
    narration_groups = group_narration_lines(details_all_lines, num_txns)

    transactions = []
    for i in range(num_txns):
        date_val = valid_dates[i]
        details_val = narration_groups[i] if i < len(narration_groups) else ""

        debit_val = clean_amount(debit_lines[i])
        credit_val = clean_amount(credit_lines[i])
        balance_val = clean_amount(balance_lines[i])
        cheque_val = cheque_lines[i] if i < len(cheque_lines) else ""

        if is_summary_row(details_val):
            continue

        transactions.append({
            "date": date_val.strip(),
            "details": details_val.strip(),
            "cheque": cheque_val.strip(),
            "debit": debit_val,
            "credit": credit_val,
            "balance": balance_val,
        })

    return transactions if transactions else None


def group_narration_lines(lines, num_groups):
    """
    Group narration lines into the correct number of transactions.
    
    HDFC narration end markers (in priority order):
      1. Line containing 'Ref <digits>' (e.g., '01/01/2026 Ref 600114982784')
      2. Standalone digits line after line ending with 'Ref'
         (e.g., 'hekam Value Dt 03/01/2026 Ref' + '600335454148')
      3. Line containing 'Value Dt DD/MM/YYYY' without Ref
         (e.g., 'Value Dt 06/01/2026')
    """
    if not lines:
        return [""] * num_groups

    if len(lines) == num_groups:
        return lines[:]

    if len(lines) < num_groups:
        result = lines[:]
        while len(result) < num_groups:
            result.append("")
        return result

    # --- More lines than groups: need to group them ---

    # Mark each line as "end of narration" or not
    ref_same_line = re.compile(r'Ref\s+\d+', re.IGNORECASE)
    ref_end_of_line = re.compile(r'Ref\s*$', re.IGNORECASE)
    standalone_digits = re.compile(r'^\d{6,}$')
    value_dt_pattern = re.compile(r'Value\s+Dt\s+\d{2}/\d{2}/\d{4}', re.IGNORECASE)

    end_indices = []
    skip_next = False
    for i, line in enumerate(lines):
        if skip_next:
            skip_next = False
            continue

        stripped = line.strip()

        # Case 1: 'Ref 600114982784' on same line
        if ref_same_line.search(stripped):
            end_indices.append(i)
            continue

        # Case 2: line ends with 'Ref', next line is standalone digits
        if ref_end_of_line.search(stripped) and i + 1 < len(lines):
            next_stripped = lines[i + 1].strip()
            if standalone_digits.match(next_stripped):
                end_indices.append(i + 1)
                skip_next = True
                continue

        # Case 3: 'Value Dt DD/MM/YYYY' without Ref (end of narration)
        # Only match if this line contains Value Dt AND does NOT contain 'Ref'
        if value_dt_pattern.search(stripped) and 'ref' not in stripped.lower():
            end_indices.append(i)
            continue

    if len(end_indices) >= num_groups:
        end_indices = end_indices[:num_groups]
        groups = []
        start = 0
        for end_idx in end_indices:
            group_text = " ".join(lines[start:end_idx + 1])
            groups.append(group_text)
            start = end_idx + 1
        while len(groups) < num_groups:
            groups.append("")
        return groups

    # Fallback: even distribution
    lines_per_group = len(lines) / num_groups
    groups = []
    for i in range(num_groups):
        start = int(round(i * lines_per_group))
        end = int(round((i + 1) * lines_per_group))
        group_text = " ".join(lines[start:end])
        groups.append(group_text)
    return groups


def find_header_row(rows):
    """Find the header row index in a table."""
    for i, row in enumerate(rows):
        if not row:
            continue
        row_text = " ".join(str(cell) if cell else "" for cell in row).upper()
        if "DATE" in row_text and ("DEBIT" in row_text or "CREDIT" in row_text or
                                    "BALANCE" in row_text or "WITHDRAWAL" in row_text or
                                    "DEPOSIT" in row_text):
            return i
    return -1


def map_columns(headers):
    """Map header names to column indices."""
    col_map = {}
    for i, h in enumerate(headers):
        if not h:
            continue
        h_upper = str(h).upper().strip()
        if "DATE" in h_upper and "date" not in col_map:
            col_map["date"] = i
        elif any(kw in h_upper for kw in ["TRANSACTION", "NARRATION", "DESCRIPTION", "DETAIL", "PARTICULAR"]):
            col_map["details"] = i
        elif "CHEQUE" in h_upper or "CHQ" in h_upper or "REF" in h_upper:
            col_map["cheque"] = i
        elif "DEBIT" in h_upper or "WITHDRAWAL" in h_upper or h_upper == "DR":
            col_map["debit"] = i
        elif "CREDIT" in h_upper or "DEPOSIT" in h_upper or h_upper == "CR":
            col_map["credit"] = i
        elif "BALANCE" in h_upper or "BAL" in h_upper:
            col_map["balance"] = i
    return col_map


def parse_table_row(row, col_map):
    """Parse a single table row into a transaction dict."""
    date_val = get_col_value(row, col_map.get("date"))
    # Handle cells with newlines — take the first line that looks like a date
    if "\n" in date_val:
        for part in date_val.split("\n"):
            if is_date(part.strip()):
                date_val = part.strip()
                break

    if not date_val or not is_date(date_val):
        return None

    details = get_col_value(row, col_map.get("details"))
    if is_summary_row(details):
        return None

    debit = clean_amount(get_col_value(row, col_map.get("debit")))
    credit = clean_amount(get_col_value(row, col_map.get("credit")))

    return {
        "date": date_val.strip(),
        "details": details.replace("\n", " ").strip(),
        "cheque": get_col_value(row, col_map.get("cheque")).replace("\n", " ").strip(),
        "debit": debit,
        "credit": credit,
        "balance": clean_amount(get_col_value(row, col_map.get("balance"))),
    }


def extract_from_text(text):
    """Fallback text-based extraction for pages without clear table structure."""
    if not has_statement_keywords(text):
        return []

    lines = text.split("\n")
    transactions = []
    i = 0
    while i < len(lines):
        stripped = lines[i].strip()
        match = match_date(stripped)
        if not match:
            i += 1
            continue

        date_val = match.group(1)
        block, i = read_text_block(lines, i, stripped[match.end():])
        txn = block_to_transaction(date_val, block)
        if txn:
            transactions.append(txn)

    return transactions


def has_statement_keywords(text):
    """Cheap guard: only parse text that actually looks like a statement table."""
    upper = text.upper()
    return "DATE" in upper and any(
        kw in upper for kw in ("DEBIT", "CREDIT", "WITHDRAWAL", "DEPOSIT")
    )


def read_text_block(lines, start, rest_of_date_line):
    """Collect one transaction's lines, starting at the line holding its date.

    `rest_of_date_line` is whatever followed the date on line `start`. Returns
    ({details, cheque, nums}, index_of_next_unread_line); the block runs until
    the next date line or a page-furniture marker.
    """
    details_parts = []
    cheque = ""
    nums = []

    # Remainder of the date line: numbers are amounts, everything else narration.
    for part in rest_of_date_line.split():
        (nums if looks_like_amount(part) else details_parts).append(part)

    i = start + 1
    while i < len(lines):
        line = lines[i].strip()
        if not line:
            i += 1
            continue
        if match_date(line):
            break
        if line.startswith(("UPI-", "IMPS-")) or re.fullmatch(r'\d{12,}', line):
            cheque = line
        elif looks_like_amount(line):
            nums.append(line)
        elif is_page_furniture(line):
            break
        else:
            details_parts.append(line)
        i += 1

    return {"details": " ".join(details_parts), "cheque": cheque, "nums": nums}, i


def block_to_transaction(date_val, block):
    """Turn a collected text block into a transaction dict, or None to skip it.

    Amount columns are positional in this layout: the last number on a row is
    the running balance and the one before it is the transaction amount, whose
    sign (or absence of one) decides debit vs credit.
    """
    details, nums = block["details"], block["nums"]

    if is_summary_row(details) or is_noise_row(details):
        return None
    if not details and not nums:
        return None
    # A narration that is itself a dangling date fragment, not a transaction.
    if details.startswith("-") and DATE_PATTERN.search(details):
        return None

    balance = clean_amount(nums[-1]) if nums else ""
    debit = credit = ""
    if len(nums) >= 2:
        amount = nums[-2].strip()
        if amount.startswith("+"):
            credit = clean_amount(amount)
        else:
            debit = clean_amount(amount)

    if not (details or debit or credit):
        return None

    return {
        "date": date_val,
        "details": details,
        "cheque": block["cheque"],
        "debit": debit,
        "credit": credit,
        "balance": balance,
    }


def match_date(line):
    """Match a leading date in either supported format, or None."""
    return DATE_PATTERN.match(line) or DATE_PATTERN_ALT.match(line)


def looks_like_amount(text):
    """True if the text is a number once separators and a leading sign are gone."""
    try:
        float(text.replace(",", "").replace("+", "").replace("-", "").strip())
        return True
    except ValueError:
        return False


def is_summary_row(details):
    """Opening/closing balance rows are totals, not transactions."""
    upper = details.upper()
    return "OPENING BALANCE" in upper or "CLOSING BALANCE" in upper


def is_noise_row(details):
    """Branch/marketing lines that sit inside the transaction area."""
    upper = details.upper()
    return "HOME BRANCH" in upper or "SPENDZ" in upper


def is_page_furniture(line):
    """Page footers and section headings that end a transaction block."""
    return bool(re.match(r'Page \d+ of \d+', line)) or line in ("SUMMARY", "AP-Auto", "AP-Aut")


def clean_amount(val):
    """Strip a leading sign from an amount; debit/credit is tracked by column."""
    if not val:
        return ""
    val = val.strip()
    if val[:1] in ("+", "-"):
        val = val[1:]
    return val


def parse_float(val):
    """Convert a string amount to a float for Excel.

    Empty becomes None (a blank cell); anything unparseable is passed through
    unchanged so an odd value lands in the sheet as text rather than vanishing.
    """
    if not val or not val.strip():
        return None
    try:
        return float(val.strip().replace(",", ""))
    except (ValueError, TypeError):
        return val


def get_col_value(row, idx):
    """Safely get a column value from a row."""
    if idx is None or idx >= len(row):
        return ""
    val = row[idx]
    return str(val) if val else ""


def is_date(text):
    """Check if text starts with a date in any supported format."""
    return match_date(str(text).strip()) is not None


# ─── API Routes ──────────────────────────────────────────────────────────────


def preview_url_for(file_id):
    return f"{request.host_url}api/preview/{file_id}"


def password_prompt(message):
    """The response shape the frontend watches for to open its password dialog.

    Deliberately 200, not 4xx: needing a password is an expected step in the
    flow, not a failed request.
    """
    return jsonify({"password_required": True, "error": message}), 200


@app.errorhandler(UploadError)
def handle_upload_error(err):
    return jsonify({"error": str(err)}), err.status


@app.errorhandler(413)
def handle_too_large(_err):
    """Flask aborts oversized uploads before the route runs; answer in JSON so
    the frontend can show the real reason instead of a generic server error."""
    return jsonify({"error": f"File is too large. The limit is {MAX_UPLOAD_MB} MB."}), 413


@app.route("/health", methods=["GET"])
def health():
    """Keep-alive health check endpoint."""
    return jsonify({"status": "ok"}), 200


@app.route("/api/debug", methods=["POST"])
def debug_pdf():
    """Show the raw tables and text PyMuPDF sees, for diagnosing a new bank.

    Returns PDF contents verbatim, so it is disabled unless
    ENABLE_DEBUG_ENDPOINT is set.
    """
    if not DEBUG_ENDPOINT_ENABLED:
        return jsonify({"error": "Debug endpoint is disabled"}), 404

    file_id, filepath, _filename, password = save_upload()
    try:
        doc = fitz.open(filepath)
        try:
            if doc.is_encrypted and not doc.authenticate(password or ""):
                return password_prompt("Provide the PDF password to debug this file.")

            pages = []
            for page_num, page in enumerate(doc, 1):
                page_data = {"page": page_num, "tables": [], "text_lines": []}
                try:
                    tabs = page.find_tables()
                    for t_idx, table in enumerate(tabs.tables if tabs else []):
                        rows = table.extract()
                        page_data["tables"].append({
                            "table_index": t_idx,
                            "row_count": len(rows),
                            "rows": [[str(cell) if cell else "" for cell in row] for row in rows[:30]],
                        })
                except Exception as e:
                    page_data["table_error"] = str(e)

                text = page.get_text("text")
                if text:
                    page_data["text_lines"] = text.split("\n")[:80]
                pages.append(page_data)

            return jsonify({"pages": pages})
        finally:
            doc.close()
    finally:
        # Debug output is returned inline, so nothing needs to stay on disk.
        for path in (filepath, upload_path(file_id, "_preview")):
            if os.path.exists(path):
                os.remove(path)


@app.route("/api/upload", methods=["POST"])
def upload_pdf():
    """Upload a PDF and extract transaction data."""
    file_id, filepath, filename, password = save_upload()

    try:
        transactions = parse_bank_statement(filepath, password=password)
    except PasswordRequiredError:
        return password_prompt("This PDF is password-protected. Please provide the password.")
    except ValueError as e:
        return password_prompt(str(e))
    except Exception as e:
        return jsonify({"error": f"Failed to parse PDF: {str(e)}"}), 500

    response = {
        "success": True,
        "data": transactions,
        "count": len(transactions),
        "filename": filename,
    }

    # Parsing succeeded, so any password is correct — write the unlocked copy the
    # preview pane needs. A plain PDF needs no copy and previews as uploaded, so
    # normally the caller gets a preview URL without a second upload. If the copy
    # can't be written, omit the URL: /api/preview would serve the still-encrypted
    # original, which renders as a blank pane. Omitting it makes the frontend fall
    # back to /api/preview-upload, which can report the real problem.
    try:
        save_decrypted_copy(filepath, file_id, password)
        response["preview_url"] = preview_url_for(file_id)
    except Exception:
        pass

    return jsonify(response)


@app.route("/api/preview-upload", methods=["POST"])
def preview_upload():
    """Upload a PDF for preview only, decrypting it if needed."""
    file_id, filepath, _filename, password = save_upload()

    try:
        save_decrypted_copy(filepath, file_id, password)
    except PasswordRequiredError:
        return password_prompt("This PDF is password-protected. Please enter the password.")
    except ValueError:
        return password_prompt("Incorrect password. Please try again.")
    except Exception as e:
        return jsonify({"error": f"Failed to open PDF: {str(e)}"}), 500

    return jsonify({"success": True, "preview_url": preview_url_for(file_id)})


@app.route("/api/preview/<file_id>", methods=["GET"])
def preview_pdf(file_id):
    """Serve one upload's PDF (decrypted copy if it exists) for preview."""
    if not FILE_ID_PATTERN.fullmatch(file_id):
        abort(404)

    decrypted_path = upload_path(file_id, "_preview")
    original_path = upload_path(file_id)

    filepath = decrypted_path if os.path.exists(decrypted_path) else original_path
    if not os.path.exists(filepath):
        return jsonify({"error": "No PDF available"}), 404

    return send_file(filepath, mimetype="application/pdf")


@app.route("/api/export", methods=["POST"])
def export_excel():
    """Export transaction data to Excel."""
    data = request.json
    if not data or "transactions" not in data:
        return jsonify({"error": "No data provided"}), 400

    transactions = data["transactions"]

    wb = Workbook()
    ws = wb.active
    ws.title = "Bank Statement"

    # Header styling
    header_font = Font(name="Calibri", bold=True, size=11, color="FFFFFF")
    header_fill = PatternFill(start_color="1976D2", end_color="1976D2", fill_type="solid")
    header_alignment = Alignment(horizontal="center", vertical="center")
    thin_border = Border(
        left=Side(style="thin"),
        right=Side(style="thin"),
        top=Side(style="thin"),
        bottom=Side(style="thin"),
    )

    # Write headers
    headers = ["Date", "Transaction Details", "Cheque/Ref No.", "Debit", "Credit", "Balance"]
    for col, header in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=header)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = header_alignment
        cell.border = thin_border

    # Write data
    data_font = Font(name="Calibri", size=10)
    number_format = '#,##0.00'
    for row_idx, txn in enumerate(transactions, 2):
        values = [
            txn.get("date", ""),
            txn.get("details", ""),
            txn.get("cheque", ""),
            parse_float(txn.get("debit", "")),
            parse_float(txn.get("credit", "")),
            parse_float(txn.get("balance", "")),
        ]
        for col, val in enumerate(values, 1):
            cell = ws.cell(row=row_idx, column=col, value=val)
            cell.font = data_font
            cell.border = thin_border
            if col >= 4:
                cell.alignment = Alignment(horizontal="right")
                if val is not None and isinstance(val, (int, float)):
                    cell.number_format = number_format

    # Column widths
    col_widths = [16, 50, 20, 15, 15, 15]
    for i, width in enumerate(col_widths, 1):
        ws.column_dimensions[chr(64 + i)].width = width

    ws.freeze_panes = "A2"

    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)

    return send_file(
        buffer,
        as_attachment=True,
        download_name="bank_statement.xlsx",
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


# ─── Analytics Routes ─────────────────────────────────────────────────────────


@app.route("/api/track", methods=["POST"])
def track():
    """Record an analytics event and return the updated totals.

    Returning the stats here saves the frontend a follow-up GET /api/analytics
    after every tracked click.
    """
    data = request.json
    if not data or "event" not in data:
        return jsonify({"error": "Missing event field"}), 400

    # EVENT_TYPES is analytics.py's own list, so the names accepted here and the
    # names get_stats() zero-fills can never drift apart.
    event_type = data["event"]
    if event_type not in EVENT_TYPES:
        return jsonify({"error": f"Unknown event type: {event_type}"}), 400

    # The proxies on the way add their own addresses, which differ from one request to
    # the next. The visitor's comes first.
    ip = request.headers.get("X-Forwarded-For", request.remote_addr or "").split(",")[0].strip()
    ua = request.headers.get("User-Agent", "")
    track_event(event_type, ip_address=ip, user_agent=ua)

    return jsonify({"success": True, "stats": get_stats()}), 200


@app.route("/api/analytics", methods=["GET"])
def analytics():
    """Get aggregate analytics stats."""
    return jsonify(get_stats())


def is_owner():
    """True when the request carries ANALYTICS_TOKEN as a Bearer token.

    Never true when the variable is unset, so the owner's endpoints start closed.
    """
    token = os.environ.get("ANALYTICS_TOKEN", "")
    auth = request.headers.get("Authorization", "")
    # Compared as bytes, because compare_digest() refuses text that is not ASCII.
    return bool(token) and hmac.compare_digest(auth.encode(), f"Bearer {token}".encode())


@app.route("/api/analytics/summary", methods=["GET"])
def analytics_summary():
    """Get the counts per day for the last ?days= days (owner only)."""
    if not is_owner():
        return jsonify({"error": "Unauthorized"}), 403
    return jsonify(get_summary(min(max(request.args.get("days", 30, type=int), 1), 365)))


@app.route("/api/analytics/events", methods=["GET"])
def analytics_events():
    """Get recent analytics events (contains visitor IPs — owner only)."""
    if not is_owner():
        return jsonify({"error": "Unauthorized"}), 403

    limit = request.args.get("limit", 50, type=int)
    return jsonify(get_recent_events(limit))


if __name__ == "__main__":
    app.run(debug=True, port=5000)
